// Server-side proxy — Supabase backend. Public contract unchanged: /api/jsonbin
// Phase D: helpers live in lib/jsonbinMappers.js, lib/jsonbinDb.js, lib/jsonbinAuthz.js
//
// Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_ANON_KEY)
// Optimistic locking via integer `version` in settings.

import {
  redisConfigured,
  cacheGet,
  cacheSet,
  invalidateHotCaches,
  acquireScopeLocks,
  releaseScopeLocks,
} from "../lib/redis.js";
import { rateLimit, clientIp } from "../lib/rateLimit.js";
import {
  authorizeWrite,
  isStaff,
  sanitizePublicAccountsMerge,
  badRequestPayload,
  notFoundPayload,
} from "../lib/jsonbinAuthz.js";
import {
  requestId,
  applySecurityHeaders,
  applyCors,
  applyRateLimitHeaders,
  guardBodySize,
  normalizeActorCode,
} from "../lib/jsonbinHttp.js";
import { auditPrivileged } from "../lib/apiAudit.js";
import {
  sessionFromRequest,
  sessionMatchesAccount,
  sameOriginOk,
} from "../lib/session.js";
import {
  sanitizeAccount,
  sanitizeAccounts,
  sanitizeAccountForClient,
  sanitizeAccountsForClient,
  publicIdOf,
} from "../lib/accountSanitize.js";
import { mergeLearningProgress, mergeAccountProgressRow } from "../lib/progressMerge.js";
import { logFailure } from "../lib/logFailure.js";
import {
  pickBanner,
  pickExamConfig,
  pickAcademicUnits,
  pickUnitStructure,
  logFromRow,
  logToRow,
  pruneLogsLast24h,
  mapEntriesLight,
  mapAccountsLight,
  resolveEntriesForSave
} from "../lib/jsonbinMappers.js";
import {
  sbHeaders,
  sbFetch,
  loadVersionOnly,
  loadOneAccount,
  loadAccountsDataOnly,
  bumpVersion,
  upsertAccountRow,
  upsertAccountsBatch,
  loadRecord,
  clearTable,
  patchEntryByWordId,
  bulkUpsertEntriesPartial,
  saveFullRecord,
  loadEntryOwners,
  buildConflictPayload,
  loadEntryTombstones,
  saveEntryTombstones
} from "../lib/jsonbinDb.js";
import { saveEntrySnapshot, loadEntrySnapshots } from "../lib/entrySnapshots.js";
import { addTombstones, isTombstoned, partitionTombstoned } from "../lib/entryTombstones.js";

/**
 * Resolve the account a privileged single-account write targets.
 *
 * The browser only ever holds a `publicId` (an HMAC of the account code), so
 * that is the supported identifier. A server-side caller that already holds
 * the real code can still pass `code` directly.
 */
async function resolveCodeList(ids) {
  const rows = await loadAccountsDataOnly();
  const byPublicId = new Map();
  for (const a of Array.isArray(rows) ? rows : []) {
    const pid = a ? publicIdOf(a) : "";
    if (pid && a && a.code) byPublicId.set(pid, String(a.code));
  }
  return (ids || [])
    .map((id) => byPublicId.get(String(id)) || String(id))
    .filter(Boolean);
}

async function resolveTargetCode(body) {
  const direct = String((body && body.code) || "").trim();
  if (direct) {
    // The browser does not hold the account code (it is the write credential).
    // It holds the publicId and sends that in `code`, which used to be returned
    // as-is: every accountPatch then looked up a row that does not exist and
    // answered 404, so studied/favourites/XP writes silently never landed.
    const directRow = await loadOneAccount(direct);
    if (directRow) return direct;
    const rows = await loadAccountsDataOnly();
    const byPublicId = (Array.isArray(rows) ? rows : []).find(
      (a) => a && publicIdOf(a) === direct
    );
    if (byPublicId) return String(byPublicId.code || "");
    return direct;
  }
  const wanted = String((body && body.publicId) || "").trim();
  if (!wanted) return "";
  const rows = await loadAccountsDataOnly();
  const hit = (Array.isArray(rows) ? rows : []).find(
    (a) => a && publicIdOf(a) === wanted
  );
  return hit ? String(hit.code || "") : "";
}


/**
 * Ids of the words that still exist. Progress keeps the ids of deleted words
 * forever (nothing prunes them), and every screen that counts the raw list
 * (study badges, achievements, the study coach) then disagrees with the screens
 * that count real entries. Cached briefly: this runs on each progress save.
 */
let _liveEntryIds = { at: 0, ids: null };
async function loadLiveEntryIds() {
  const now = Date.now();
  if (_liveEntryIds.ids && now - _liveEntryIds.at < 60 * 1000) return _liveEntryIds.ids;
  const rows = await sbFetch("GET", "entries?select=data->>id");
  const ids = new Set((rows || []).map((r) => String(r && r.id)).filter(Boolean));
  _liveEntryIds = { at: now, ids };
  return ids;
}


/**
 * Does this row belong to the caller?
 *
 * `addedBy` is written by the browser, and the browser only ever holds the
 * account's publicId - never the code. The session carries the code. So a row
 * is the caller's when `addedBy` matches either form. Comparing only the code
 * refused every delete a real user made of their own word.
 */
function rowBelongsTo(addedBy, actorCode) {
  const owner = String(addedBy || "");
  if (!owner) return false;
  const actor = String(actorCode || "");
  if (!actor) return false;
  if (owner === actor) return true;
  try {
    return owner === publicIdOf({ code: actor });
  } catch (_) {
    return false;
  }
}

/**
 * A row of the book that ships with the app. Nobody owns it: it is not a
 * person's word, so removing it can never lose anyone's data and any signed-in
 * caller may remove it. An older build wrote these rows into the shared entries
 * table, and until they can be deleted they come back on every load and make
 * the whole-dictionary read heavier for everyone.
 */
function isBookRow(addedBy) {
  return String(addedBy || "") === "book";
}

export default async function handler(req, res) {
  const rid = requestId(req);
  applyCors(req, res);
  applySecurityHeaders(res, rid);

  // CORS preflight
  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  if (!sbHeaders()) {
    return res.status(500).json({
      ok: false,
      error: "not_configured",
      message:
        "Server not configured: missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY / SUPABASE_ANON_KEY",
      requestId: rid,
    });
  }

  try {
    if (req.method === "GET") {
      // دعم الطلبات المجزأة حسب الـ scope لتقليل حجم البيانات (عزل الإجراءات)
      // scope اختياري — لو مش موجود يرجع السجل الكامل (للتوافق مع الكود القديم)
      const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
      const scope = (url.searchParams.get("scope") || "full").toLowerCase();
      const code = url.searchParams.get("code") || "";
      const keysParam = url.searchParams.get("keys") || "";

      // Soft rate-limit only the expensive full record (scoped reads stay free).
      if (scope === "full") {
        const ip = clientIp(req);
        const rl = await rateLimit(`read-full:${ip}`, {
          limit: 30,
          windowMs: 60_000,
        });
        applyRateLimitHeaders(res, rl);
        if (!rl.allowed) {
          res.setHeader("Retry-After", "30");
          return res.status(429).json({
            ok: false,
            error: "rate_limited",
            message: "Too many full-record reads. Use scoped endpoints.",
            requestId: rid,
          });
        }
      }

      // Mutable dictionary data must not be cached by intermediaries.
      // The "version" scope is cheap to revalidate briefly (helps soft-sync
      // polling without hammering Supabase on every tab focus).
      if (scope === "version") {
        res.setHeader(
          "Cache-Control",
          "private, max-age=5, stale-while-revalidate=15"
        );
      } else {
        res.setHeader(
          "Cache-Control",
          "private, no-store, no-cache, max-age=0, must-revalidate"
        );
      }

      // ——— نطاقات مجزأة ———
      if (scope === "health") {
        const supabaseOk = !!sbHeaders();
        let redisOk = false;
        try {
          redisOk = redisConfigured();
        } catch (_) {
          redisOk = false;
        }
        return res.status(200).json({
          ok: true,
          service: "jsonbin",
          supabase: supabaseOk,
          redis: redisOk,
          time: new Date().toISOString(),
          requestId: rid,
        });
      }

      if (scope === "version") {
        let version = await cacheGet("tt:version");
        if (version == null) {
          version = await loadVersionOnly();
          await cacheSet("tt:version", version, 8);
        }
        const etag = `W/"v${version}"`;
        res.setHeader("ETag", etag);
        res.setHeader(
          "Cache-Control",
          "private, max-age=5, stale-while-revalidate=15"
        );
        const inm = req.headers["if-none-match"];
        if (inm && String(inm).trim() === etag) {
          return res.status(304).end();
        }
        return res.status(200).json({ version });
      }

      // The signed-in caller's own profile.
      //
      // The client asks for this without sending a code, because the account
      // code is a write credential and never reaches the browser: the session
      // cookie is the identity. Requiring `code` here made the request fall
      // through to the account list below, so the client read `data.account`
      // from a response that had `accounts`, decided nobody was signed in, and
      // dropped a valid session on every refresh. When a code is supplied it
      // still has to be the caller's own, by code or by public id.
      if (scope === "account") {
        // Always fresh from DB — studied/favorites must not be CDN/browser-cached
        res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
        res.setHeader("Pragma", "no-cache");
        const session = sessionFromRequest(req);
        if (!session) {
          return res.status(401).json({ error: "sign_in_required", requestId: rid });
        }
        const wanted = String(code || "");
        if (
          wanted &&
          wanted !== session.sub &&
          wanted !== publicIdOf({ code: session.sub })
        ) {
          return res.status(403).json({ error: "forbidden", requestId: rid });
        }
        const account = await loadOneAccount(session.sub);
        if (!account) {
          return res.status(401).json({ error: "sign_in_required", requestId: rid });
        }
        return res.status(200).json({
          account: sanitizeAccount(account, { includePrivateProgress: true }),
        });
      }

      if (scope === "accounts") {
        // The account list is a directory of every user. It used to be served
        // to anyone who asked: no session, no role check. Staff still get the
        // list; anyone else gets only their own row.
        const session = sessionFromRequest(req);
        if (!session) {
          return res.status(401).json({ error: "sign_in_required", requestId: rid });
        }
        const viewer = await loadOneAccount(session.sub);
        const viewerIsStaff = Boolean(
          viewer && (viewer.role === "admin" || viewer.role === "teacher")
        );
        if (!viewer) {
          return res.status(401).json({ error: "sign_in_required", requestId: rid });
        }
        const fields = (url.searchParams.get("fields") || "full").toLowerCase();
        const light = fields === "light" || fields === "list";
        let accounts = await cacheGet("tt:accounts");
        if (!accounts) {
          accounts = await loadAccountsDataOnly();
          await cacheSet("tt:accounts", accounts, 12);
        }
        // Never return the account code or the password hash. `publicId` is the
        // only account identifier that leaves the server.
        const out = sanitizeAccounts(accounts, { includePrivateProgress: false });
        const ver = await cacheGet("tt:version");
        const etag = `W/"a${light ? "L" : "F"}${ver != null ? ver : accounts.length}"`;
        res.setHeader("ETag", etag);
        const inm = req.headers["if-none-match"];
        if (inm && String(inm).trim() === etag) {
          return res.status(304).end();
        }
        const visible = viewerIsStaff
          ? out
          : out.filter((a) => a && a.publicId === publicIdOf({ code: session.sub }));
        return res.status(200).json({
          accounts: visible,
          fields: light ? "light" : "full",
        });
      }

      // Single full entry (detail / edit) — small payload, full fields
      if (scope === "entry") {
        const entryId = (url.searchParams.get("id") || "").trim();
        if (!entryId) {
          return res.status(400).json({ error: "entry scope requires id" });
        }
        let row = null;
        let indexedLookupFailed = false;
        try {
          const rows = await sbFetch(
            "GET",
            `entries?select=data&data->>id=eq.${encodeURIComponent(entryId)}&limit=1`
          );
          row = rows && rows[0] ? rows[0].data : null;
        } catch (err) {
          row = null;
          indexedLookupFailed = true;
          console.warn(
            `[jsonbin] scope=entry indexed lookup failed for id=${entryId} — falling back to full table scan. ` +
              `Check that entries_id_idx exists (docs/SUPABASE_INDEXES.sql). error=${err && err.message}`
          );
        }
        if (!row) {
          console.warn(
            `[jsonbin] scope=entry full-table fallback for id=${entryId} ` +
              `(reason=${indexedLookupFailed ? "indexed_query_error" : "not_found_via_index"})`
          );
          const all = await sbFetch("GET", "entries?select=data");
          row =
            (all || [])
              .map((r) => r.data)
              .find((e) => e && String(e.id) === entryId) || null;
        }
        return res.status(200).json({ entry: row });
      }

      if (scope === "entries") {
        // A signed-in reader gets the truth: no shared cache, no browser cache.
        // The ten-second public cache is what resurrected deleted words in the
        // list right after a delete, and a wrong list after a save is the most
        // damaging thing this app can show. Anonymous readers still get the
        // short public cache, since they cannot change anything.
        let signedInReader = false;
        try {
          signedInReader = !!sessionFromRequest(req);
        } catch (_) {}
        res.setHeader(
          "Cache-Control",
          signedInReader
            ? "private, no-store, max-age=0, must-revalidate"
            : "public, max-age=10, stale-while-revalidate=30"
        );
        // section: en-ar | ar-ar | academic
        // fields=light → list-sized objects (bandwidth)
        // limit + after → cursor pagination
        const sectionFilter = (url.searchParams.get("section") || "").trim();
        const allowed = new Set(["en-ar", "ar-ar", "academic"]);
        const fields = (url.searchParams.get("fields") || "full").toLowerCase();
        const light = fields === "light" || fields === "list";
        const limitRaw = Number(url.searchParams.get("limit") || 0);
        const limit =
          Number.isFinite(limitRaw) && limitRaw > 0
            ? Math.min(Math.floor(limitRaw), 200)
            : 0;
        const after = (url.searchParams.get("after") || "").trim();

        const finish = (list, extra = {}) => {
          const entries = light ? mapEntriesLight(list) : list;
          return res.status(200).json({
            entries,
            section: sectionFilter || null,
            fields: light ? "light" : "full",
            ...extra,
          });
        };

        let entriesRows;
        if (limit > 0) {
          try {
            let path = `entries?select=data&order=data->>id.asc&limit=${limit}`;
            if (sectionFilter && allowed.has(sectionFilter)) {
              path += `&data->>section=eq.${encodeURIComponent(sectionFilter)}`;
            }
            if (after) {
              path += `&data->>id=gt.${encodeURIComponent(after)}`;
            }
            entriesRows = await sbFetch("GET", path);
          } catch (err) {
            entriesRows = null;
            console.warn(
              `[jsonbin] scope=entries (paginated) indexed query failed — falling back to full table scan. ` +
                `section=${sectionFilter || "all"} error=${err && err.message}`
            );
          }
          if (!entriesRows) {
            const all = await sbFetch("GET", "entries?select=data");
            let list = (all || []).map((r) => r.data).filter(Boolean);
            if (sectionFilter && allowed.has(sectionFilter)) {
              list = list.filter((e) => e && e.section === sectionFilter);
            }
            list.sort((a, b) =>
              String(a.id || "").localeCompare(String(b.id || ""))
            );
            if (after) {
              list = list.filter((e) => String(e.id || "") > after);
            }
            const page = list.slice(0, limit);
            const nextCursor =
              page.length === limit
                ? String(page[page.length - 1].id || "")
                : null;
            return finish(page, { nextCursor, hasMore: !!nextCursor });
          }
          const entries = (entriesRows || []).map((r) => r.data).filter(Boolean);
          const nextCursor =
            entries.length === limit
              ? String(entries[entries.length - 1].id || "")
              : null;
          return finish(entries, { nextCursor, hasMore: !!nextCursor });
        }

        // Unpaginated whole-list request (the default frontend call) — this
        // is the hottest and most expensive path, so it gets a short Redis
        // cache on top of the CDN cache above.
        const entriesCacheKey = `tt:entries:${light ? "L" : "F"}:${
          sectionFilter && allowed.has(sectionFilter) ? sectionFilter : "all"
        }`;
        const cachedEntries = await cacheGet(entriesCacheKey);
        if (cachedEntries) {
          return res.status(200).json({
            entries: cachedEntries,
            section: sectionFilter || null,
            fields: light ? "light" : "full",
          });
        }

        if (sectionFilter && allowed.has(sectionFilter)) {
          try {
            entriesRows = await sbFetch(
              "GET",
              `entries?select=data&data->>section=eq.${encodeURIComponent(sectionFilter)}`
            );
          } catch (err) {
            entriesRows = null;
            console.warn(
              `[jsonbin] scope=entries indexed section query failed — falling back to full table scan. ` +
                `section=${sectionFilter} error=${err && err.message}`
            );
          }
          if (!entriesRows) {
            const all = await sbFetch("GET", "entries?select=data");
            entriesRows = (all || []).filter(
              (r) => r && r.data && r.data.section === sectionFilter
            );
          }
        } else {
          entriesRows = await sbFetch("GET", "entries?select=data");
        }
        const entries = (entriesRows || []).map((r) => r.data).filter(Boolean);
        const outEntries = light ? mapEntriesLight(entries) : entries;
        await cacheSet(entriesCacheKey, outEntries, 15);
        return res.status(200).json({
          entries: outEntries,
          section: sectionFilter || null,
          fields: light ? "light" : "full",
        });
      }

      if (scope === "snapshots") {
        // The dictionary copies kept before a destructive write. Read-only,
        // signed in only, and without the account code of whoever did it.
        if (!sessionFromRequest(req)) {
          return res.status(401).json({ error: "sign_in_required", requestId: rid });
        }
        res.setHeader("Cache-Control", "private, no-store, max-age=0, must-revalidate");
        const list = await loadEntrySnapshots(sbFetch);
        return res.status(200).json({
          snapshots: (list || []).map((s) => ({
            at: s && s.at,
            version: s && s.version,
            reason: s && s.reason,
            count: s && s.count,
            truncated: !!(s && s.truncated),
            entries: (s && s.entries) || [],
          })),
        });
      }

      if (scope === "logs") {
        // Admin-only activity feed — still private (no CDN/public caching),
        // but a short server-side Redis cache avoids re-querying Supabase
        // on every dashboard refresh/poll.
        //
        // "Admin-only" has to be enforced, not just written down: this used to
        // answer anyone, signed in or not, with every account action of the
        // last 24 hours. The session decides who is asking and the stored role
        // decides what they may see.
        const logsSession = sessionFromRequest(req);
        if (!logsSession) {
          return res.status(401).json({ error: "sign_in_required", requestId: rid });
        }
        const logsViewer = await loadOneAccount(logsSession.sub);
        if (!isStaff(logsViewer)) {
          return res.status(403).json({
            ok: false,
            error: "forbidden",
            message: "Admin or teacher account required for the activity log.",
            requestId: rid,
          });
        }
        res.setHeader("Cache-Control", "private, no-store, max-age=0, must-revalidate");
        const cachedLogs = await cacheGet("tt:logs:default");
        if (cachedLogs) {
          return res.status(200).json({ logs: cachedLogs });
        }
        const logsRows = await sbFetch(
          "GET",
          "logs?select=*&order=at.desc&limit=500"
        );
        let logs = pruneLogsLast24h((logsRows || []).map(logFromRow));
        logs.sort((a, b) => (a.at || 0) - (b.at || 0));
        await cacheSet("tt:logs:default", logs, 8);
        return res.status(200).json({ logs });
      }

      if (scope === "settings") {
        // keys=site_banner,exam_config,academic_units,version
        const wanted = keysParam
          ? keysParam.split(",").map((k) => k.trim()).filter(Boolean)
          : ["site_banner", "exam_config", "academic_units", "unit_structure", "version"];
        const isDefaultKeys = !keysParam;
        // Global settings are the same for everyone, but a signed-in reader may
        // have just changed one: for them this must not come from a shared
        // cache, or the screen shows the setting from before the save.
        let settingsSignedIn = false;
        try {
          settingsSignedIn = !!sessionFromRequest(req);
        } catch (_) {}
        res.setHeader(
          "Cache-Control",
          settingsSignedIn
            ? "private, no-store, max-age=0, must-revalidate"
            : "public, max-age=10, stale-while-revalidate=30"
        );
        if (isDefaultKeys) {
          const cachedSettings = await cacheGet("tt:settings:default");
          if (cachedSettings) {
            return res.status(200).json(cachedSettings);
          }
        }
        const settingsRows = await sbFetch("GET", "settings?select=key,value");
        const out = {};
        for (const row of settingsRows || []) {
          if (!wanted.includes(row.key)) continue;
          if (row.key === "version") {
            out.version =
              typeof row.value === "number" ? row.value : Number(row.value) || 0;
          } else if (row.key === "site_banner") {
            out.siteBanner = pickBanner(row.value);
          } else if (row.key === "exam_config") {
            out.examConfig = pickExamConfig(row.value);
          } else if (row.key === "academic_units") {
            out.academicUnits = pickAcademicUnits(row.value);
          } else if (row.key === "unit_structure") {
            out.unitStructure = pickUnitStructure(row.value);
          }
        }
        // fallback للبانر لو مش موجود في settings
        if (wanted.includes("site_banner") && out.siteBanner == null) {
          try {
            const bannerRows = await sbFetch("GET", "site_banner?select=*&limit=1");
            if (bannerRows && bannerRows[0]) out.siteBanner = pickBanner(bannerRows[0]);
          } catch (_) {}
        }
        if (isDefaultKeys) {
          await cacheSet("tt:settings:default", out, 15);
        }
        return res.status(200).json(out);
      }

      if (scope === "bootstrap") {
        // الحد الأدنى اللازم لبدء الجلسة: settings عامة + version فقط
        // (بدون entries ولا accounts ولا logs)
        const sendBootstrap = (payload) => {
          const etag = `W/"b${payload.version || 0}"`;
          res.setHeader("ETag", etag);
          res.setHeader(
            "Cache-Control",
            "private, max-age=10, stale-while-revalidate=20"
          );
          const inm = req.headers["if-none-match"];
          if (inm && String(inm).trim() === etag) {
            return res.status(304).end();
          }
          return res.status(200).json(payload);
        };

        let cached = await cacheGet("tt:bootstrap");
        if (cached && typeof cached === "object") {
          return sendBootstrap(cached);
        }
        const settingsRows = await sbFetch("GET", "settings?select=key,value");
        let version = 0;
        let siteBanner = null;
        let examConfig = null;
        let academicUnits = null;
        let unitStructure = null;
        for (const row of settingsRows || []) {
          if (row.key === "version") {
            version =
              typeof row.value === "number" ? row.value : Number(row.value) || 0;
          }
          if (row.key === "site_banner") siteBanner = pickBanner(row.value);
          if (row.key === "exam_config") examConfig = pickExamConfig(row.value);
          if (row.key === "academic_units")
            academicUnits = pickAcademicUnits(row.value);
          if (row.key === "unit_structure")
            unitStructure = pickUnitStructure(row.value);
        }
        if (!siteBanner) {
          try {
            const bannerRows = await sbFetch("GET", "site_banner?select=*&limit=1");
            if (bannerRows && bannerRows[0]) siteBanner = pickBanner(bannerRows[0]);
          } catch (_) {}
        }
        const payload = {
          version,
          siteBanner,
          examConfig,
          academicUnits,
          unitStructure,
        };
        await cacheSet("tt:bootstrap", payload, 25);
        return sendBootstrap(payload);
      }

      // افتراضي: السجل الكامل (للتوافق العكسي فقط — تجنّبه في المسار العادي)
      const fullSession = sessionFromRequest(req);
      if (!fullSession) {
        return res.status(401).json({ error: "sign_in_required", requestId: rid });
      }
      const fullViewer = await loadOneAccount(fullSession.sub);
      const fullStaff = isStaff(fullViewer);
      res.setHeader("X-Deprecated-Scope", "full");
      res.setHeader(
        "Warning",
        '299 - "scope=full is expensive; use scoped endpoints (entries, accounts, bootstrap, version)"'
      );
      const record = await loadRecord();
      // The legacy full read is the widest response in the app, so it gets the
      // same treatment as every other account payload: no codes, no hashes.
      // And the same audience rule: the whole account directory and the
      // activity log are staff-only, so a signed-in student asking for the
      // legacy shape gets their own row and nothing else — the same answer the
      // scoped endpoints give them.
      const allAccounts = sanitizeAccounts(record.accounts, {
        includePrivateProgress: true,
      });
      const myPublicId = publicIdOf({ code: fullSession.sub });
      return res.status(200).json({
        ...record,
        accounts: fullStaff
          ? allAccounts
          : allAccounts.filter((a) => a && a.publicId === myPublicId),
        logs: fullStaff ? record.logs : [],
      });
    }

    if (req.method === "PUT") {
      // Write rate limit: 60 requests / minute / IP (fail-open if Redis missing).
      const ip = clientIp(req);
      const rl = await rateLimit(`write:${ip}`, { limit: 60, windowMs: 60_000 });
      applyRateLimitHeaders(res, rl);
      if (!rl.allowed) {
        res.setHeader("Retry-After", "60");
        return res.status(429).json({
          ok: false,
          error: "rate_limited",
          message: "Too many write requests. Please wait a moment and try again.",
          requestId: rid,
        });
      }

      let body = req.body;
      if (typeof body === "string") {
        try {
          body = JSON.parse(body);
        } catch (e) {
          body = null;
        }
      }
      if (!body || typeof body !== "object") {
        return res.status(400).json({
          ...badRequestPayload("Invalid body", "invalid_body"),
          requestId: rid,
        });
      }

      const sizeGuard = guardBodySize(body);
      if (!sizeGuard.ok) {
        return res.status(sizeGuard.status).json({
          ...sizeGuard.payload,
          requestId: rid,
        });
      }

      if (typeof body.expectedVersion !== "number" || !Number.isFinite(body.expectedVersion)) {
        return res.status(400).json({
          ...badRequestPayload(
            "Missing expectedVersion — client must send the version it last read.",
            "missing_expected_version"
          ),
          requestId: rid,
        });
      }

      // Cross-site writes are refused even before the session check: the
      // cookie is SameSite=Lax, and this is the second lock.
      const origin = sameOriginOk(req);
      if (!origin.ok) {
        return res.status(403).json({
          ok: false,
          error: "bad_origin",
          reason: origin.reason,
          requestId: rid,
        });
      }

      // Actor identity comes from the signed session cookie, never from the body.
      // There is no anonymous write path: new accounts are created by
      // /api/signup, which does its own validation and rate limiting.
      const session = sessionFromRequest(req);
      if (!session) {
        return res.status(401).json({
          ok: false,
          error: "sign_in_required",
          message: "Sign in again to continue.",
          requestId: rid,
        });
      }
      if (session.pwd === "code") {
        // The sign-in only matched because the password equalled the account
        // code. That session exists to set a real password and nothing else.
        return res.status(403).json({
          ok: false,
          error: "password_setup_required",
          message: "Set a password before continuing.",
          requestId: rid,
        });
      }
      delete body.actor_code;
      body.actorCode = session.sub;
      body.actorPublicId = publicIdOf({ code: session.sub });

      // Account writes address rows by publicId. Resolve it once, before the
      // authorization check, so the ownership test compares real codes.
      if (
        body.scope === "accountPatch" ||
        body.scope === "accountStatus" ||
        body.scope === "accountDelete"
      ) {
        const resolved = await resolveTargetCode(body);
        if (resolved) body.code = resolved;
        delete body.publicId;
      }
      if (Array.isArray(body.approveAccountCodes)) {
        body.approveAccountCodes = await resolveCodeList(body.approveAccountCodes);
      }
      if (Array.isArray(body.removeAccountCodes)) {
        body.removeAccountCodes = await resolveCodeList(body.removeAccountCodes);
      }

      // Ownership / role checks (actor loaded from DB — never trust body.role)
      const writeScope = body.scope || "full";
      const authz = await authorizeWrite(writeScope, body, loadOneAccount);
      if (!authz.ok) {
        return res.status(authz.status).json({
          ...authz.payload,
          requestId: rid,
        });
      }
      // A password reset or a suspension since this token was minted makes it
      // dead, even though the signature still checks out.
      if (!sessionMatchesAccount(session, authz.actor)) {
        return res.status(401).json({
          ok: false,
          error: "session_revoked",
          message: "Sign in again to continue.",
          requestId: rid,
        });
      }

      // Stash for handlers that need actor context
      body.__authz = authz;

      const useLock = redisConfigured();
      let heldLocks = null;
      if (useLock) {
        // Scope-specific lock(s) only — unrelated scopes (e.g. an accounts
        // write and an entries write) no longer queue behind each other.
        // "full"/legacy writes lock every scope since they touch all tables.
        heldLocks = await acquireScopeLocks(body.scope || "full");
        if (!heldLocks) {
          // Busy lock: return minimal payload instead of the whole dictionary.
          const busyPayload = await buildConflictPayload(body.scope || "full", {
            message: "The dictionary is busy — please try again.",
          });
          return res.status(409).json(busyPayload);
        }
      }

      try {
        // ——— Fast partial paths: never load entries/logs unless conflict ———
        const scoped = body.scope;
        if (
          scoped === "accountPatch" ||
          scoped === "accountStatus" ||
          scoped === "accountDelete" ||
          scoped === "entryPatch" ||
          scoped === "entriesBulkPatch" ||
          scoped === "entryDelete" ||
          scoped === "entriesDeleteMany" ||
          scoped === "entriesClaimOrphans" ||
          scoped === "settingsPatch" ||
          scoped === "accounts" ||
          scoped === "logsReplace"
        ) {
          const curVersion = await loadVersionOnly();
          if (curVersion !== body.expectedVersion) {
            const payload = await buildConflictPayload(scoped);
            return res.status(409).json(payload);
          }
          const nextVersion = curVersion + 1;

          // ——— Fast path: change only one account's status (accept / reject / block) ———
          if (scoped === "accountStatus") {
            const code = await resolveTargetCode(body);
            const newStatus = String(body.status || "").trim();
            const allowed = new Set(["active", "blocked", "pending"]);
            if (!code || !allowed.has(newStatus)) {
              return res.status(400).json(
                badRequestPayload(
                  "accountStatus requires publicId (or code) and status (active|blocked|pending)"
                )
              );
            }
            const prev = await loadOneAccount(code);
            if (!prev) {
              return res.status(404).json(notFoundPayload("Account not found"));
            }
            if (prev.status === newStatus) {
              return res.status(200).json({
                ok: true,
                version: curVersion,
                scope: "accountStatus",
                account: sanitizeAccount(prev),
              });
            }
            const merged = { ...prev, status: newStatus };
            if (newStatus === "blocked") {
              // A suspended account loses every live session and device token.
              const epoch = Number(prev.sessionEpoch);
              merged.sessionEpoch = (Number.isFinite(epoch) && epoch > 0 ? epoch : 0) + 1;
              merged.blockedAt = new Date().toISOString();
            }
            await bumpVersion(nextVersion);
            await upsertAccountRow(merged);
            auditPrivileged({
              action: "accountStatus",
              actorCode: (body.__authz && body.__authz.actorCode) || body.actorCode,
              targetCode: code,
              requestId: rid,
              meta: { status: newStatus },
            });
            return res.status(200).json({
              ok: true,
              version: nextVersion,
              scope: "accountStatus",
              account: sanitizeAccount(merged),
            });
          }

          // ——— Fast path: delete one account (reject / remove) ———
          if (scoped === "accountDelete") {
            const code = await resolveTargetCode(body);
            if (!code) {
              return res.status(400).json(
                badRequestPayload("accountDelete requires publicId (or code)")
              );
            }
            const deletedPublicId = publicIdOf({ code });
            // Same rule as the word delete: report what the database removed,
            // not what we asked it to remove. An admin who is told the account
            // is gone must not find it still there after a refresh.
            let removedRows = 0;
            try {
              const rows = await sbFetch(
                "DELETE",
                `accounts?code=eq.${encodeURIComponent(code)}`,
                undefined,
                { Prefer: "return=representation" }
              );
              removedRows = Array.isArray(rows) ? rows.length : 0;
            } catch (e) {
              return res.status(500).json(
                badRequestPayload(
                  "Account delete failed: " + (e && e.message ? e.message : String(e))
                )
              );
            }
            if (removedRows > 0) {
              // A delete that removed no account must not move the shared
              // version: every other device would refetch for nothing.
              await bumpVersion(nextVersion);
            }
            auditPrivileged({
              action: "accountDelete",
              actorCode: (body.__authz && body.__authz.actorCode) || body.actorCode,
              targetCode: code,
              requestId: rid,
            });
            return res.status(200).json({
              ok: removedRows > 0,
              version: removedRows > 0 ? nextVersion : curVersion,
              scope: "accountDelete",
              publicId: deletedPublicId,
              deleted: removedRows,
            });
          }

          if (scoped === "accountPatch") {
            const code = await resolveTargetCode(body);
            const patch =
              body.patch && typeof body.patch === "object" ? body.patch : null;
            if (!code || !patch || !Object.keys(patch).length) {
              return res.status(400).json(
                badRequestPayload(
                  "accountPatch requires publicId (or code) and a non-empty patch object"
                )
              );
            }
            const prev = await loadOneAccount(code);
            if (!prev) {
              return res.status(404).json(notFoundPayload("Account not found"));
            }
            // Prune studied/favorites ids whose word is gone, once per save, so
            // the stored progress cannot outlive the dictionary it describes.
            try {
              const liveIds = await loadLiveEntryIds();
              if (Array.isArray(prev.studied) && prev.studied.length) {
                const kept = prev.studied.filter((id) => liveIds.has(String(id)));
                if (kept.length !== prev.studied.length) prev.studied = kept;
              }
              if (Array.isArray(prev.favorites) && prev.favorites.length) {
                const kept = prev.favorites.filter((id) => liveIds.has(String(id)));
                if (kept.length !== prev.favorites.length) prev.favorites = kept;
              }
            } catch (_) {}
            // Privilege fields must never be elevated via accountPatch from the client.
            // role / isAdmin / status changes go through the admin accounts scope only.
            const {
              code: _c,
              role: _r,
              isAdmin: _ia,
              status: _st,
              ...safePatch
            } = patch;
            if (patch.passwordHash != null) safePatch.passwordHash = patch.passwordHash;
            // Root fix: progress fields merge on server (union), never blind replace
            const merged = mergeLearningProgress(prev, {
              ...safePatch,
              code: prev.code,
              role: prev.role,
              isAdmin: prev.isAdmin,
              status: prev.status,
            });
            merged.code = prev.code;
            merged.role = prev.role;
            merged.isAdmin = prev.isAdmin;
            merged.status = prev.status;
            // Explicit null/empty removes Google binding fields permanently
            for (const k of ["authProvider", "socialId", "email"]) {
              if (
                Object.prototype.hasOwnProperty.call(safePatch, k) &&
                (safePatch[k] === null || safePatch[k] === "")
              ) {
                delete merged[k];
              }
            }
            await bumpVersion(nextVersion);
            await upsertAccountRow(merged);
            return res.status(200).json({
              ok: true,
              version: nextVersion,
              scope: "accountPatch",
              account: sanitizeAccount(merged),
            });
          }

          if (scoped === "entryPatch") {
            const entry = body.entry && typeof body.entry === "object" ? body.entry : null;
            const entryId =
              entry && entry.id != null ? String(entry.id) : String(body.id || "");
            if (!entryId || !entry) {
              return res.status(400).json(
                badRequestPayload("entryPatch requires entry object with id")
              );
            }
            const payload = { ...entry, id: entryId };
            // A deleted word stays deleted. Devices keep their own copy of the
            // shared dictionary, so a device that still holds this word can
            // send it straight back through this path with its old id. That
            // write is valid against the current version, so the version check
            // cannot stop it - the tombstone can.
            const tombstones = await loadEntryTombstones();
            if (isTombstoned(entryId, tombstones)) {
              return res.status(200).json({
                ok: true,
                // Nothing was written, so the version is still the one the
                // caller sent. Answering nextVersion here made the client
                // adopt a version the server never reached, and its next write
                // then failed the version check for no reason.
                version: curVersion,
                scope: "entryPatch",
                id: entryId,
                updated: false,
                skipped: "deleted",
              });
            }
            await bumpVersion(nextVersion);
            // Prefer in-place UPDATE; insert only if the word does not exist yet.
            let patched = false;
            try {
              patched = await patchEntryByWordId(payload);
            } catch (e) {
              // Falling back to an insert here turns a failed edit into a
              // second copy of the word. Keep the reason instead of losing it.
              logFailure("entry-patch:update", e, { entryId, requestId: rid });
              patched = false;
            }
            if (!patched) {
              await sbFetch(
                "POST",
                "entries",
                [{ data: payload }],
                { Prefer: "return=minimal" }
              );
            }
            // Without this, other devices keep getting a cached entries list
            // (Redis, up to 15s) that predates this word's edit — that's how
            // a second meaning/type "only shows on the device that added it".
            await invalidateHotCaches();
            auditPrivileged({
              action: patched ? "word_edit" : "word_add",
              actorCode: (body.__authz && body.__authz.actorCode) || body.actorCode,
              targetCode: entryId,
              requestId: rid,
              meta: { device: String(req.headers["user-agent"] || "").slice(0, 120) },
            });
            return res.status(200).json({
              ok: true,
              version: nextVersion,
              scope: "entryPatch",
              id: entryId,
              updated: patched,
            });
          }

          if (scoped === "entriesBulkPatch") {
            const entries = Array.isArray(body.entries) ? body.entries : null;
            if (!entries || !entries.length) {
              return res.status(400).json(
                badRequestPayload("entriesBulkPatch requires a non-empty entries array")
              );
            }
            // Keep each request bounded — the client is expected to chunk a
            // big import (e.g. 400-500 words) into pages of this size.
            const MAX_BULK = 100;
            if (entries.length > MAX_BULK) {
              return res.status(400).json(
                badRequestPayload(`entriesBulkPatch accepts at most ${MAX_BULK} entries per request`)
              );
            }
            const tombstones = await loadEntryTombstones();
            const { allowed, refused } = partitionTombstoned(entries, tombstones);
            const refusedIds = refused.map((e) => String(e.id));
            if (!allowed.length) {
              return res.status(200).json({
                ok: true,
                // Nothing was written: the caller's version is still current.
                version: curVersion,
                scope: "entriesBulkPatch",
                count: 0,
                patched: 0,
                inserted: 0,
                skipped: refusedIds.slice(0, 200),
              });
            }
            await bumpVersion(nextVersion);
            let result;
            try {
              result = await bulkUpsertEntriesPartial(allowed);
            } catch (e) {
              const payload = await buildConflictPayload("entriesBulkPatch", {
                message: "Bulk save failed: " + (e && e.message ? e.message : String(e)),
              });
              return res.status(500).json(payload);
            }
            await invalidateHotCaches();
            return res.status(200).json({
              ok: true,
              version: nextVersion,
              scope: "entriesBulkPatch",
              count: allowed.length,
              patched: result.patched,
              inserted: result.inserted,
              skipped: refusedIds.slice(0, 200),
            });
          }

          if (scoped === "entryDelete") {
            const entryId = String(body.id || "").trim();
            if (!entryId) {
              return res.status(400).json(
                badRequestPayload("entryDelete requires id")
              );
            }
            {
              // Same ownership rule as the bulk delete, and the same publicId
              // comparison: this branch still compared the raw code, so a user
              // deleting one of their own words was refused with a 403.
              const actor = String(body.actorCode || "");
              const staff = Boolean(body.__authz && body.__authz.staff);
              if (!staff) {
                const { owners } = await loadEntryOwners();
                if (!rowBelongsTo(owners.get(entryId), actor) && !isBookRow(owners.get(entryId))) {
                  return res.status(403).json(
                    badRequestPayload(
                      "This word was added by another account, so it cannot be deleted here."
                    )
                  );
                }
              }
            }
            // Count what the database actually removed. This used to answer
            // { ok: true } after swallowing any error and never looking at the
            // result, so a single-word delete could fail silently and the word
            // would be back on the next load.
            let removed = 0;
            try {
              const rows = await sbFetch(
                "DELETE",
                `entries?or=(data->>id.eq.${encodeURIComponent(entryId)})`,
                undefined,
                { Prefer: "return=representation" }
              );
              removed = Array.isArray(rows) ? rows.length : 0;
            } catch (e) {
              return res.status(500).json(
                badRequestPayload(
                  "Delete failed: " + (e && e.message ? e.message : String(e))
                )
              );
            }
            if (removed > 0) {
              // Only a delete that removed something moves the version. The
              // old order bumped it even when the id was already gone, which
              // made every other device refetch the dictionary for nothing.
              await bumpVersion(nextVersion);
              try {
                await saveEntryTombstones(
                  addTombstones(await loadEntryTombstones(), [entryId])
                );
              } catch (_) {
                // The row is already gone. A tombstone we could not write only
                // leaves the old re-add hole open for this one word; it must
                // not turn a successful delete into an error.
              }
            }
            await invalidateHotCaches();
            return res.status(200).json({
              ok: removed > 0,
              // Nothing removed means nothing written, so the caller's version
              // is still current.
              version: removed > 0 ? nextVersion : Number(body.expectedVersion) || 0,
              scope: "entryDelete",
              id: entryId,
              deleted: removed,
            });
          }

          if (scoped === "entriesClaimOrphans") {
            // Rows written before `addedBy` existed belong to nobody: everyone
            // can see them, and no account may delete them, because a delete
            // only removes rows the caller created. Staff can hand them to the
            // account that is signed in, which is what makes them editable and
            // deletable again. Only rows with no owner are touched.
            const curVersion = await loadVersionOnly();
            if (curVersion !== body.expectedVersion) {
              return res.status(409).json(await buildConflictPayload(scoped));
            }
            const rows = await sbFetch("GET", "entries?select=id,data");
            const orphans = (rows || []).filter((r) => {
              const d = r && r.data;
              const id = d && (d.id != null ? String(d.id) : "");
              if (!id) return false;
              return !String(d.addedBy || "");
            });
            if (!orphans.length) {
              return res.status(200).json({
                ok: true,
                version: curVersion,
                scope: "entriesClaimOrphans",
                claimed: 0,
              });
            }
            const owner = String(body.actorPublicId || body.actorCode || "");
            if (!owner) {
              return res.status(400).json(badRequestPayload("entriesClaimOrphans needs an actor"));
            }
            const nextVersion = Number(curVersion) + 1;
            let claimed = 0;
            const failed = [];
            // One PATCH per row, a few at a time: the only change is the owner
            // field, and each row carries its own data.
            for (let i = 0; i < orphans.length; i += 12) {
              const page = orphans.slice(i, i + 12);
              const results = await Promise.all(
                page.map(async (r) => {
                  try {
                    await sbFetch(
                      "PATCH",
                      `entries?id=eq.${encodeURIComponent(String(r.id))}`,
                      { data: { ...(r.data || {}), addedBy: owner } },
                      { Prefer: "return=minimal" }
                    );
                    return true;
                  } catch (_) {
                    return false;
                  }
                })
              );
              for (let k = 0; k < results.length; k += 1) {
                if (results[k]) claimed += 1;
                else failed.push(String(page[k].data && page[k].data.id));
              }
            }
            if (claimed > 0) await bumpVersion(nextVersion);
            await invalidateHotCaches();
            return res.status(200).json({
              ok: failed.length === 0,
              version: claimed > 0 ? nextVersion : curVersion,
              scope: "entriesClaimOrphans",
              claimed,
              failed: failed.slice(0, 50),
            });
          }

          if (scoped === "entriesDeleteMany") {
            // One request for a bulk delete. Sending them one at a time meant a
            // delete-all of 55 words was 55 sequential round trips (about 45
            // seconds), and a refresh part way through left the rest on the
            // server with nothing queued to finish them.
            const rawIds = Array.isArray(body.ids) ? body.ids : [];
            const ids = rawIds.map((id) => String(id || "").trim()).filter(Boolean);
            if (!ids.length) {
              return res.status(400).json(badRequestPayload("entriesDeleteMany requires ids"));
            }
            // A ceiling far above any real dictionary, so a genuine delete-all
            // always fits. It is not a policy limit: a caller that passes it
            // gets a visible 400 naming the number, never a partial delete.
            const MAX_DELETE = 20000;
            if (ids.length > MAX_DELETE) {
              return res.status(400).json(
                badRequestPayload(`entriesDeleteMany accepts at most ${MAX_DELETE} ids per request`)
              );
            }
            // A delete removes only rows this caller created. The shared
            // dictionary holds everyone's words, so an id list that arrived
            // from a stale or foreign device must not be able to remove
            // another account's words. Rows with no `addedBy` belong to
            // nobody and are refused too.
            const actor = String(body.actorCode || "");
            let totalRows = 0;
            {
              const allRows = await sbFetch("GET", "entries?select=data");
              totalRows = Array.isArray(allRows) ? allRows.length : 0;
              await saveEntrySnapshot(
                sbFetch,
                (allRows || []).map((r) => r && r.data).filter(Boolean),
                { reason: "bulk-delete", actorCode: actor }
              );
            }
            // Staff may delete any word; everyone else only their own. The
            // rule exists so one student cannot remove another's words, and an
            // admin's delete is not that.
            const staff = Boolean(body.__authz && body.__authz.staff);
            const { owners } = staff ? { owners: null } : await loadEntryOwners();
            const mine = [];
            const refusedNotMine = [];
            for (const id of ids) {
              if (staff || rowBelongsTo(owners.get(id), actor) || isBookRow(owners.get(id))) mine.push(id);
              else refusedNotMine.push(id);
            }
            // The server is the last line of defence for the whole dictionary.
            // A device that boots before its words load can compute a delete of
            // every row it sees, and four times today that emptied a populated
            // dictionary. A delete that would remove every row is refused unless
            // the request says a person asked for it: the delete-all
            // confirmation and a word the person deleted both carry that. A
            // person removing their only remaining word is therefore never
            // refused, and a diff this client worked out by itself can never
            // empty the collection.
            const personAsked = body.intent === "user" || body.allowEmpty === true;
            if (totalRows > 0 && mine.length >= totalRows && !personAsked) {
              return res.status(400).json(
                badRequestPayload(
                  "refusing to delete every word: this delete was not asked for by a person"
                )
              );
            }
            if (!mine.length) {
              // Nothing this caller may delete. Bumping the version here made
              // every other device refetch the whole dictionary for a request
              // that changed nothing, so answer without touching it.
              return res.status(200).json({
                ok: false,
                // The version the client sent is still the current one: nothing
                // was written.
                version: Number(body.expectedVersion) || 0,
                scope: "entriesDeleteMany",
                requested: ids.length,
                deleted: 0,
                missing: [],
                refusedNotMine: refusedNotMine.slice(0, 200),
              });
            }
            await bumpVersion(nextVersion);
            let deleted = 0;
            const missing = [];
            // One DELETE with an or= filter, the same form the existence check
            // in jsonbinDb uses. The previous per-row filter (data->>id=eq.x)
            // matched nothing, so every "delete" answered 200 while removing
            // no rows at all - which is exactly why deleted words came back.
            const CHUNK = 100;
            for (let i = 0; i < mine.length; i += CHUNK) {
              const chunk = mine.slice(i, i + CHUNK);
              const orFilter = chunk
                .map((id) => `data->>id.eq.${encodeURIComponent(id)}`)
                .join(",");
              try {
                const rows = await sbFetch(
                  "DELETE",
                  `entries?or=(${orFilter})`,
                  undefined,
                  { Prefer: "return=representation" }
                );
                // Count what actually came back. The old code added the chunk
                // size without looking, so a filter that matched nothing still
                // reported success and the client cleared its queue: the words
                // stayed on the server and came back on the next refresh.
                const removed = Array.isArray(rows) ? rows.length : 0;
                deleted += removed;
                if (removed < chunk.length) {
                  const removedIds = new Set(
                    (rows || []).map((r) => String((r && r.data && r.data.id) || r.id || ""))
                  );
                  for (const id of chunk) {
                    if (!removedIds.has(String(id))) missing.push(String(id));
                  }
                }
              } catch (err) {
                for (const id of chunk) missing.push(String(id));
              }
            }
            // Record every id that really went away, so a device that still
            // holds these words cannot push them back. Ids that were already
            // absent get a tombstone too: that is the state we want to keep.
            const goneIds = mine.filter((id) => !missing.includes(id));
            if (goneIds.length) {
              try {
                await saveEntryTombstones(
                  addTombstones(await loadEntryTombstones(), goneIds)
                );
              } catch (_) {
                // Same reasoning as the single delete: the rows are gone, and
                // failing here would report a failed delete that did happen.
              }
            }
            await invalidateHotCaches();
            // `deleted` is what actually came back from the database, and
            // `missing` names the ids that did not. A 200 with missing ids is
            // deliberate: the client decides whether to retry, and the screen
            // must not report a delete the server did not perform.
            return res.status(200).json({
              ok: missing.length === 0 && refusedNotMine.length === 0,
              version: nextVersion,
              scope: "entriesDeleteMany",
              requested: ids.length,
              deleted,
              missing: missing.slice(0, 200),
              refusedNotMine: refusedNotMine.slice(0, 200),
            });
          }

          if (scoped === "settingsPatch") {
            const key = typeof body.key === "string" ? body.key.trim() : "";
            if (!key || key === "version") {
              return res.status(400).json(
                badRequestPayload("settingsPatch requires a key (not version)")
              );
            }
            let value = body.value;
            if (key === "site_banner" && value != null) value = pickBanner(value);
            if (key === "exam_config" && value != null) value = pickExamConfig(value);
            if (key === "academic_units" && value != null) {
              value = pickAcademicUnits(value);
            }
            if (key === "unit_structure" && value != null) {
              value = pickUnitStructure(value);
            }
            // Clearing a setting is a real action (an admin taking the site
            // banner down, say). The settings table cannot hold a null value,
            // so storing one used to fail the whole request with a 500; the
            // clear is done by removing the row instead.
            if (value === null || value === undefined) {
              await sbFetch("DELETE", `settings?key=eq.${encodeURIComponent(key)}`);
              await sbFetch(
                "POST",
                "settings?on_conflict=key",
                [{ key: "version", value: nextVersion }],
                { Prefer: "resolution=merge-duplicates,return=minimal" }
              );
              await invalidateHotCaches();
              return res.status(200).json({
                ok: true,
                version: nextVersion,
                scope: "settingsPatch",
                key,
                cleared: true,
              });
            }
            await sbFetch(
              "POST",
              "settings?on_conflict=key",
              [
                { key: "version", value: nextVersion },
                { key, value: value === undefined ? null : value },
              ],
              { Prefer: "resolution=merge-duplicates,return=minimal" }
            );
            await invalidateHotCaches();
            return res.status(200).json({
              ok: true,
              version: nextVersion,
              scope: "settingsPatch",
              key,
            });
          }

          if (scoped === "accounts") {
            // Load accounts table only (not entries/logs).
            // Non-staff (signup) path is sanitized — cannot elevate role/status.
            const currentAccounts = await loadAccountsDataOnly();
            const authzInfo = body.__authz || {};
            const statusRank = (s) => {
              if (s === "active" || s === "blocked") return 2;
              if (s === "pending") return 1;
              return 0;
            };
            const mergeAccountRow = (prev, incoming) => {
              if (!prev) return incoming;
              if (!incoming) return prev;
              // Do not let undefined/light-omitted keys wipe profile fields
              const merged = { ...prev };
              for (const k of Object.keys(incoming)) {
                if (incoming[k] !== undefined) merged[k] = incoming[k];
              }
              if (statusRank(prev.status) > statusRank(incoming.status)) {
                merged.status = prev.status;
              }
              const CLEARABLE = ["authProvider", "socialId", "email"];
              for (const k of CLEARABLE) {
                if (
                  Object.prototype.hasOwnProperty.call(incoming, k) &&
                  (incoming[k] === null || incoming[k] === "")
                ) {
                  delete merged[k];
                }
              }
              // Never let bulk accounts PUT shrink learning progress
              return mergeAccountProgressRow(prev, merged);
            };
            // Incoming rows carry publicId, never the real code. Map them back
            // before merging, or a write would create a duplicate row keyed by
            // the opaque id.
            const pidToCode = new Map();
            for (const a of currentAccounts) {
              const pid = a ? publicIdOf(a) : "";
              if (pid && a && a.code) pidToCode.set(pid, String(a.code));
            }
            let nextAccounts = (Array.isArray(body.accounts) ? body.accounts : [])
              .map((a) => {
                if (!a || typeof a !== "object") return null;
                const { publicId: pid, ...rest } = a;
                const code = pid ? pidToCode.get(String(pid)) : "";
                return code ? { ...rest, code } : null;
              })
              .filter(Boolean);
            if (authzInfo.publicAccounts) {
              // A signed-in user may only write their own row, through the
              // field whitelist below.
              nextAccounts = nextAccounts.filter(
                (a) => a.code === authzInfo.actorCode
              );
              nextAccounts = sanitizePublicAccountsMerge(
                nextAccounts,
                currentAccounts,
                authzInfo.actorCode || body.actorCode || ""
              );
            }
            if (currentAccounts.length) {
              const byCode = new Map();
              for (const a of currentAccounts) {
                if (a && a.code) byCode.set(String(a.code), a);
              }
              for (const a of nextAccounts) {
                if (a && a.code) {
                  const key = String(a.code);
                  byCode.set(key, mergeAccountRow(byCode.get(key), a));
                }
              }
              nextAccounts = Array.from(byCode.values());
            }
            const removeCodes = Array.isArray(body.removeAccountCodes)
              ? body.removeAccountCodes.map((c) => String(c)).filter(Boolean)
              : [];
            if (removeCodes.length) {
              const drop = new Set(removeCodes);
              nextAccounts = nextAccounts.filter(
                (a) => a && a.code && !drop.has(String(a.code))
              );
            }
            const approveCodes = Array.isArray(body.approveAccountCodes)
              ? body.approveAccountCodes.map((c) => String(c)).filter(Boolean)
              : [];
            if (approveCodes.length) {
              const forceActive = new Set(approveCodes);
              nextAccounts = nextAccounts.map((a) =>
                a && a.code && forceActive.has(String(a.code)) && a.status !== "blocked"
                  ? { ...a, status: "active" }
                  : a
              );
            }
            await bumpVersion(nextVersion);
            const keepCodes = new Set(
              nextAccounts.map((a) => String((a && a.code) || "")).filter(Boolean)
            );
            let pruned = 0;
            const pruneFailures = [];
            try {
              const existing = await sbFetch("GET", "accounts?select=code");
              const toDelete = (existing || [])
                .map((r) => String((r && r.code) || ""))
                .filter((c) => c && !keepCodes.has(c));
              for (const code of toDelete) {
                try {
                  const rows = await sbFetch(
                    "DELETE",
                    `accounts?code=eq.${encodeURIComponent(code)}`,
                    undefined,
                    { Prefer: "return=representation" }
                  );
                  pruned += Array.isArray(rows) ? rows.length : 0;
                } catch (e) {
                  pruneFailures.push(code);
                }
              }
            } catch (e) {
              pruneFailures.push("lookup");
            }
            // Only rewrite accounts that changed vs current (batched upsert)
            const prevMap = new Map(
              currentAccounts.map((a) => [String(a.code), a])
            );
            const changedAccounts = [];
            for (const a of nextAccounts) {
              const code = String((a && a.code) || "");
              if (!code) continue;
              const prev = prevMap.get(code);
              let changed = !prev;
              if (prev) {
                try {
                  changed = JSON.stringify(prev) !== JSON.stringify(a);
                } catch (_) {
                  changed = true;
                }
              }
              if (changed) changedAccounts.push(a);
            }
            await upsertAccountsBatch(changedAccounts);
            // Say what actually happened to the accounts that should have been
            // removed. Swallowing that made a failed prune look like success.
            return res.status(200).json({
              ok: pruneFailures.length === 0,
              version: nextVersion,
              scope: "accounts",
              pruned,
              pruneFailures: pruneFailures.slice(0, 20),
            });
          }

          if (scoped === "logsReplace") {
            // Replace activity logs only — does not touch entries/accounts/settings.
            const logsToSave = pruneLogsLast24h(
              Array.isArray(body.logs) ? body.logs : []
            );
            await bumpVersion(nextVersion);
            await clearTable("logs");
            let written = 0;
            if (logsToSave.length) {
              const rows = logsToSave.map(logToRow);
              for (let i = 0; i < rows.length; i += 100) {
                // Count the rows the database accepted, not the rows we sent.
                const back = await sbFetch("POST", "logs", rows.slice(i, i + 100), {
                  Prefer: "return=representation",
                });
                written += Array.isArray(back) ? back.length : 0;
              }
            }
            return res.status(200).json({
              ok: written === logsToSave.length,
              version: nextVersion,
              scope: "logsReplace",
              count: written,
              requested: logsToSave.length,
            });
          }
        }

        // ——— Full record path (bulk / legacy) ———
        const current = await loadRecord();
        if (current.version !== body.expectedVersion) {
          return res.status(409).json({
            error: "conflict",
            message: "The dictionary changed since you last loaded it.",
            ...current,
          });
        }

        const nextVersion = current.version + 1;

        let nextBanner;
        if (body.siteBanner !== undefined) {
          nextBanner =
            body.siteBanner === null ? null : pickBanner(body.siteBanner);
        } else {
          nextBanner = current.siteBanner;
        }

        // Exam countdown: only overwrite when the client explicitly sends it.
        // Otherwise keep whatever is already stored so normal saves cannot
        // wipe an admin-set countdown.
        let nextExam;
        if (body.examConfig !== undefined) {
          nextExam =
            body.examConfig === null ? null : pickExamConfig(body.examConfig);
        } else {
          nextExam = current.examConfig || null;
        }

        let nextAcademicUnits;
        if (body.academicUnits !== undefined) {
          nextAcademicUnits =
            body.academicUnits === null
              ? null
              : pickAcademicUnits(body.academicUnits);
        } else {
          nextAcademicUnits = current.academicUnits || null;
        }

        let nextUnitStructure;
        if (body.unitStructure !== undefined) {
          nextUnitStructure =
            body.unitStructure === null ? null : pickUnitStructure(body.unitStructure);
        } else {
          nextUnitStructure = current.unitStructure || null;
        }

        // Accounts are ALWAYS merged by `code` so concurrent signups and
        // stale clients never silently drop a pending (or any other) account.
        // Intentional deletes must send `removeAccountCodes: ["code1", ...]`.
        // The old `mergeAccounts` / full-replace behaviour was the root cause
        // of "one of two signups disappears".
        //
        // Status is never downgraded by a stale client: once an admin has
        // approved (active) or blocked an account, a concurrent save that
        // still carries status:"pending" must NOT resurrect the pending UI.
        const statusRank = (s) => {
          if (s === "active" || s === "blocked") return 2;
          if (s === "pending") return 1;
          return 0;
        };
        const mergeAccountRow = (prev, incoming) => {
          if (!prev) return incoming;
          if (!incoming) return prev;
          const merged = { ...prev, ...incoming };
          if (statusRank(prev.status) > statusRank(incoming.status)) {
            merged.status = prev.status;
          }
          const CLEARABLE = ["authProvider", "socialId", "email"];
          for (const k of CLEARABLE) {
            if (
              Object.prototype.hasOwnProperty.call(incoming, k) &&
              (incoming[k] === null || incoming[k] === "")
            ) {
              delete merged[k];
            }
          }
          return mergeAccountProgressRow(prev, merged);
        };
        // Same rule on the legacy full-record path: incoming rows are keyed by
        // publicId, so map them to real codes before merging.
        const fullPidToCode = new Map();
        for (const a of current.accounts || []) {
          const pid = a ? publicIdOf(a) : "";
          if (pid && a && a.code) fullPidToCode.set(pid, String(a.code));
        }
        let nextAccounts = (Array.isArray(body.accounts) ? body.accounts : [])
          .map((a) => {
            if (!a || typeof a !== "object") return null;
            const { publicId: pid, ...rest } = a;
            const code = pid ? fullPidToCode.get(String(pid)) : "";
            return code ? { ...rest, code } : null;
          })
          .filter(Boolean);
        if (Array.isArray(current.accounts) && current.accounts.length) {
          const byCode = new Map();
          for (const a of current.accounts) {
            if (a && a.code) byCode.set(String(a.code), a);
          }
          for (const a of nextAccounts) {
            if (a && a.code) {
              const key = String(a.code);
              byCode.set(key, mergeAccountRow(byCode.get(key), a));
            }
          }
          nextAccounts = Array.from(byCode.values());
        }

        // Explicit removals (reject / admin-delete). Applied after the merge
        // so a concurrent signup cannot be erased by accident.
        const removeCodes = Array.isArray(body.removeAccountCodes)
          ? body.removeAccountCodes.map((c) => String(c)).filter(Boolean)
          : [];
        if (removeCodes.length) {
          const drop = new Set(removeCodes);
          nextAccounts = nextAccounts.filter((a) => a && a.code && !drop.has(String(a.code)));
        }

        // Explicit approvals — force active so stale pending cannot win.
        const approveCodes = Array.isArray(body.approveAccountCodes)
          ? body.approveAccountCodes.map((c) => String(c)).filter(Boolean)
          : [];
        if (approveCodes.length) {
          const forceActive = new Set(approveCodes);
          nextAccounts = nextAccounts.map((a) =>
            a && a.code && forceActive.has(String(a.code)) && a.status !== "blocked"
              ? { ...a, status: "active" }
              : a
          );
        }

        // Entries: never allow a stale/empty client to wipe the shared dictionary.
        // - omitted body.entries → keep server copy
        // - body.entries: [] with server non-empty → 409 unless confirmWipeEntries
        let nextEntries;
        try {
          nextEntries = resolveEntriesForSave(body.entries, current.entries || [], {
            confirmWipe: body.confirmWipeEntries === true,
          });
        } catch (guardErr) {
          if (guardErr && guardErr.code === "EMPTY_ENTRIES_WIPE_BLOCKED") {
            return res.status(409).json({
              error: "empty_entries_wipe_blocked",
              message:
                guardErr.message ||
                "Refusing to wipe the dictionary with an empty word list.",
              serverCount: guardErr.serverCount || (current.entries || []).length,
              ...current,
            });
          }
          throw guardErr;
        }

        const payload = {
          entries: nextEntries,
          accounts: nextAccounts,
          logs: pruneLogsLast24h(Array.isArray(body.logs) ? body.logs : []),
          siteBanner: nextBanner,
          examConfig: nextExam,
          academicUnits: nextAcademicUnits,
          unitStructure: nextUnitStructure,
          version: nextVersion,
        };

        let entriesSync = null;
        try {
          entriesSync = await saveFullRecord(payload, nextVersion, {
            actorCode: body.actorCode,
            staff: Boolean(body.__authz && body.__authz.staff),
          });
        } catch (saveErr) {
          if (saveErr && saveErr.code === "EMPTY_ENTRIES_WIPE_BLOCKED") {
            return res.status(409).json({
              error: "empty_entries_wipe_blocked",
              message: saveErr.message,
              serverCount: saveErr.serverCount,
              ...current,
            });
          }
          if (saveErr && saveErr.code === "ENTRY_READ_FAILED") {
            // The dictionary could not be read, so nothing was written. Say so
            // and let the client retry; inserting would have duplicated it.
            return res.status(503).json({
              error: "entry_read_failed",
              message: saveErr.message,
              retryable: true,
              version: current.version,
            });
          }
          throw saveErr;
        }
        return res.status(200).json({
          ok: true,
          version: nextVersion,
          // What the word sync did, so a save that kept or failed to remove
          // rows is not reported as clean.
          keptNotMine: entriesSync && entriesSync.keptNotMine ? entriesSync.keptNotMine.length : 0,
          failedDeletes: entriesSync && entriesSync.failedDeletes ? entriesSync.failedDeletes.length : 0,
        });
      } finally {
        if (useLock && heldLocks) await releaseScopeLocks(heldLocks);
      }
    }

    res.setHeader("Allow", "GET, PUT, OPTIONS");
    return res.status(405).json({
      ok: false,
      error: "method_not_allowed",
      message: "Method not allowed",
      requestId: rid,
    });
  } catch (e) {
    console.error("Supabase proxy error:", e);
    return res.status(500).json({
      ok: false,
      error: "proxy_error",
      message: "Proxy error",
      detail: String(e.message || e),
      requestId: rid,
    });
  }
}
