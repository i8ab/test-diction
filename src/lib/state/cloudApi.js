import { noteFetchFailure, noteFetchSuccess } from "./dataStatus";
import { MAX_BULK_DELETE } from "./entryFlushPlan.js";
/* =========================================================================
   SHARED CLOUD STORAGE — via /api/jsonbin (Vercel serverless proxy → Supabase)
   -------------------------------------------------------------------------
   The actual Supabase URL and key live only in Vercel's server-side
   environment variables (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY or
   SUPABASE_ANON_KEY) — see api/jsonbin.js. This file never sees them, so
   nothing secret ships to the browser. Set the env vars in your Vercel
   project settings, then deploy; everyone reads/writes the same data
   through this proxy.
   ========================================================================= */
// Auth is username + password at /api/session, which mints an HttpOnly,
// HMAC-signed session cookie; there is no token in browser storage and no
// account code in the client. Writes go through /api/jsonbin, which derives
// the actor from that cookie itself (api/jsonbin.js sets body.actorCode from
// the verified session), so the browser never sends an identity claim. The
// Supabase key never ships to the browser.


function writeHeaders() {
  return { "Content-Type": "application/json" };
}

/** Throw a clear Error for non-OK write responses (403/429/4xx/5xx). */
async function assertWriteOk(res, fallback = "save failed") {
  if (res.ok) return;
  if (res.status === 409) return; // caller handles conflict
  let data = null;
  try {
    data = await res.json();
  } catch (_) {}
  const msg =
    (data && (data.message || data.error)) ||
    (res.status === 403
      ? "forbidden"
      : res.status === 429
        ? "rate_limited"
        : fallback);
  const err = new Error(msg);
  err.status = res.status;
  err.payload = data;
  // Retry-After is the server telling us when it will listen again; a retry
  // before then only burns another slot in the same window.
  const retryAfter = Number(res.headers && res.headers.get && res.headers.get("Retry-After"));
  if (Number.isFinite(retryAfter) && retryAfter > 0) err.retryAfter = retryAfter;
  throw err;
}

// In-memory short TTL for non-fresh reads in the same tab session.
// Does NOT replace fresh:true (signup/login/conflict paths still hit network).
// Safe: 20s is short; any successful write invalidates immediately.
let _memRecord = null;
let _memAt = 0;
const MEM_TTL_MS = 20 * 1000;

function invalidateRecordCache() {
  _memRecord = null;
  _memAt = 0;
  // إبطال كاش النطاقات المجزأة أيضاً بعد أي كتابة
  try {
    if (typeof _scopedCache !== "undefined" && _scopedCache) _scopedCache.clear();
  } catch (_) {}
  try {
    if (typeof _versionEtag !== "undefined") _versionEtag = null;
  } catch (_) {}
}

/**
 * The server no longer sends the account code. Every account arrives with an
 * opaque `publicId`; the client keeps its existing `code` field name so the
 * whole UI (vault, leaderboard, admin lists) keeps working, but the value is
 * now that opaque id. Nothing in the browser can be turned back into a
 * credential.
 */
export function withLocalAccountId(account) {
  if (!account || typeof account !== "object") return account;
  const id = String(account.publicId || account.code || "");
  if (!id) return account;
  return { ...account, code: id, publicId: id };
}

function normalizeAccountRows(rows) {
  return (Array.isArray(rows) ? rows : []).map(withLocalAccountId);
}

function normalizeRecord(data) {
  return {
    entries: data.entries || [],
    accounts: normalizeAccountRows(data.accounts),
    logs: data.logs || [],
    siteBanner: data.siteBanner || null,
    examConfig: data.examConfig || null,
    academicUnits: data.academicUnits || null,
    unitStructure: data.unitStructure || null,
    version: data.version || 0,
  };
}

// `fresh: true` must bypass BOTH browser cache and Vercel edge cache.
// `cache: "no-store"` alone is not enough — the edge still serves responses
// for up to s-maxage / stale-while-revalidate (30s–120s). That made a second
// signup ~50s later keep reading an old version, hit 409 forever, and look
// like "nothing happened". We bust the CDN with a unique query string and
// ask the API to emit private no-store headers.
/**
 * جلب السجل الكامل — مكلف جداً (باندويث + latency).
 * استخدمه فقط عند الحاجة الفعلية (ترحيل نادر / استرداد).
 * المسار العادي: fetchBootstrap, fetchEntriesOnly, fetchMyAccount, fetchVersionOnly…
 */
export async function fetchRecord({ fresh = false } = {}) {
  if (typeof console !== "undefined" && console.warn) {
    console.warn(
      "[cloudApi] fetchRecord() loads the full dictionary — prefer scoped fetches."
    );
  }
  if (!fresh && _memRecord && Date.now() - _memAt < MEM_TTL_MS) {
    return _memRecord;
  }
  const url = fresh
    ? `/api/jsonbin?fresh=1&_t=${Date.now()}`
    : "/api/jsonbin";
  const res = await fetch(url, fresh
    ? {
        cache: "no-store",
        headers: { "Cache-Control": "no-cache", Pragma: "no-cache" },
      }
    : undefined
  );
  if (!res.ok) throw new Error("fetch failed");
  const data = await res.json();
  const record = normalizeRecord(data);
  _memRecord = record;
  _memAt = Date.now();
  return record;
}

// =====================================================================
// دوال جلب مجزأة — كل دالة تجلب فقط ما تحتاجه الوظيفة الحالية
// (تطبيق قاعدة عزل الإجراءات الصارم + تقليل الباندويث)
// =====================================================================

const NO_STORE = {
  cache: "no-store",
  headers: { "Cache-Control": "no-cache", Pragma: "no-cache" },
};

// كاش قصير المدى لكل نطاق على حدة (يقلل الطلبات المتكررة في نفس التبويب)
const _scopedCache = new Map(); // key → { at, data }
const SCOPED_TTL_MS = {
  /* Bandwidth: longer soft-cache; writes still invalidate via invalidateScopedCaches */
  bootstrap: 60 * 1000,
  account: 45 * 1000,
  accounts: 45 * 1000,
  entries: 90 * 1000,
  logs: 45 * 1000,
  settings: 60 * 1000,
  version: 45 * 1000,
};

function scopedGet(key) {
  const hit = _scopedCache.get(key);
  if (!hit) return null;
  const ttl = SCOPED_TTL_MS[key.split(":")[0]] || 15 * 1000;
  if (Date.now() - hit.at > ttl) {
    _scopedCache.delete(key);
    return null;
  }
  return hit.data;
}

function scopedSet(key, data) {
  _scopedCache.set(key, { at: Date.now(), data });
}

/**
 * Cache entry meaning "the server answered 401 for this browser".
 *
 * It has to be a distinct value, not `null`: `scopedGet` also returns null for
 * a cache miss, so storing null made "confirmed no session" indistinguishable
 * from "nothing cached yet", and the next call returned a plain null instead of
 * reporting the session as stale.
 */
const NO_SESSION = { __noSession: true };

/** In-flight GET dedupe — concurrent identical reads share one network call. */
const _inflight = new Map();
function inflight(key, fn) {
  if (_inflight.has(key)) return _inflight.get(key);
  const p = Promise.resolve()
    .then(fn)
    .finally(() => {
      _inflight.delete(key);
    });
  _inflight.set(key, p);
  return p;
}

/** إبطال كاش النطاقات بعد أي كتابة ناجحة */
// The entries endpoint answers with `public, max-age=10, stale-while-revalidate=30`,
// so a read just after a write can hand back the list from before it. The flag
// below makes the next read bypass that cache; the stored marker makes it
// survive the reload that follows a delete, which is the moment it matters.
const FRESH_AFTER_WRITE_KEY = "twoTongues.readFreshEntriesAt";

function readFreshAfterWrite() {
  try {
    return !!localStorage.getItem(FRESH_AFTER_WRITE_KEY);
  } catch (_) {
    return false;
  }
}

function clearFreshAfterWrite() {
  try {
    localStorage.removeItem(FRESH_AFTER_WRITE_KEY);
  } catch (_) {}
}

let _forceFreshEntries = readFreshAfterWrite();

export function invalidateScopedCaches() {
  _scopedCache.clear();
  invalidateRecordCache();
  // The next entries read must not be served from the HTTP cache either: a
  // write just landed, and the browser can still hold the previous list.
  _forceFreshEntries = true;
  try {
    localStorage.setItem(FRESH_AFTER_WRITE_KEY, String(Date.now()));
  } catch (_) {}
}

/** إعدادات عامة فقط (بانر + امتحانات + وحدات أكاديمية + version) */
/**
 * The boot request, while it is running.
 *
 * The settings and version hooks fire on mount at the same moment as the boot
 * call, so seeding the cache when the boot response arrives is too late for
 * them: they had already asked. Waiting on this promise first is what turns
 * two parallel calls into one.
 */
let _bootstrapInflight = null;

/** Resolve once the running boot request has finished, whatever it answered. */
async function waitForBootstrap() {
  if (!_bootstrapInflight) return;
  try {
    await _bootstrapInflight;
  } catch (_) {
    // A failed boot seeds nothing; the caller falls through to its own fetch.
  }
}

export async function fetchBootstrap({ fresh = false } = {}) {
  if (!fresh) {
    const cached = scopedGet("bootstrap");
    if (cached) return cached;
  }
  const promise = inflight(`bootstrap:${fresh ? 1 : 0}`, async () => {
    const res = await fetch(`/api/jsonbin?scope=bootstrap&_t=${Date.now()}`, NO_STORE);
    if (!res.ok) throw new Error("fetchBootstrap failed");
    const data = await res.json();
    scopedSet("bootstrap", data);
    seedCachesFromBootstrap(data);
    return data;
  });
  _bootstrapInflight = promise;
  try {
    return await promise;
  } finally {
    if (_bootstrapInflight === promise) _bootstrapInflight = null;
  }
}

/**
 * The boot response already carries the version and the three settings keys a
 * load asks for separately, so seed the caches it answers. Before this a
 * signed-in load made four calls to /api/jsonbin (bootstrap, settings,
 * version, account) where bootstrap and settings carried the same facts.
 *
 * It only ever moves a cache forward, and a bootstrap that failed seeds
 * nothing, so a client that gets no answer keeps the old call path exactly as
 * it was. The server routes are untouched: scope=version and scope=settings
 * still answer a client that asks for them, which an old bundle in an open tab
 * will keep doing.
 */
const BOOT_SETTINGS_FIELDS = {
  site_banner: "siteBanner",
  exam_config: "examConfig",
  academic_units: "academicUnits",
  unit_structure: "unitStructure",
};

/**
 * Answer a settings read from the boot response, or null when the boot
 * response does not carry every key that was asked for (then the caller asks
 * the settings route, which knows about keys the boot payload does not).
 */
async function settingsFromBoot(keys) {
  const wanted = String(keys || "")
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);
  if (!wanted.length) return null;
  let boot = null;
  try {
    boot = await fetchBootstrap();
  } catch (_) {
    return null;
  }
  if (!boot || typeof boot !== "object") return null;
  const out = {};
  for (const key of wanted) {
    if (key === "version") {
      if (typeof boot.version !== "number") return null;
      out.version = boot.version;
      continue;
    }
    const field = BOOT_SETTINGS_FIELDS[key];
    if (!field) return null;
    // A key the boot payload carries with a null value means the server has no
    // value for it; the settings route would answer the same nothing, so this
    // is an answer, not a reason to ask again.
    out[field] = boot[field] == null ? null : boot[field];
  }
  scopedSet(`settings:${keys}`, out);
  return out;
}

function seedCachesFromBootstrap(data) {
  if (!data || typeof data !== "object") return;
  const version = Number(data.version) || 0;
  const cachedVersion = scopedGet("version");
  const hasNewer =
    cachedVersion !== null &&
    cachedVersion !== undefined &&
    Number(cachedVersion) > version;
  if (!hasNewer) scopedSet("version", version);
  if (hasNewer) return;
  const seeded = [
    ["unit_structure", "unitStructure", data.unitStructure],
    ["exam_config", "examConfig", data.examConfig],
    ["academic_units", "academicUnits", data.academicUnits],
  ];
  for (const [key, field, value] of seeded) {
    if (value == null) continue;
    scopedSet(`settings:${key},version`, { version, [field]: value });
  }
}

/**
 * The signed-in account, resolved from the session cookie.
 *
 * The code argument is kept for call-site compatibility but is never sent:
 * asking the server for an arbitrary `code` was exactly the cross-account read
 * this endpoint now refuses.
 */
/**
 * The server answered 401 for this browser: there is no session behind it.
 *
 * This is deliberately an error rather than `null`, because "no account came
 * back" and "the server says you are not signed in" used to be the same value,
 * and the boot path then filled the gap from the offline cache and presented a
 * signed-in shell with no session behind it. Callers that only want a profile
 * can keep `.catch(() => null)`; the boot path inspects this one.
 */
export class NoSessionError extends Error {
  constructor() {
    super("no_session");
    this.name = "NoSessionError";
    this.code = "no_session";
    this.status = 401;
  }
}

export async function fetchMyAccount(code, { fresh = false } = {}) {
  const cacheKey = "account:self";
  if (!fresh) {
    const cached = scopedGet(cacheKey);
    // A cached 401 is still a 401: report it as stale, do not hand back null.
    if (cached === NO_SESSION) throw new NoSessionError();
    if (cached !== null && cached !== undefined) return cached;
  }
  let res;
  try {
    res = await fetch(`/api/jsonbin?scope=account&_t=${Date.now()}`, NO_STORE);
  } catch (e) {
    // Recorded at the fetch, not by each caller: a failed read is exactly what
    // "showing your saved copy" means, and not every caller was reporting it.
    noteFetchFailure("account");
    throw e;
  }
  if (res.status === 401) {
    scopedSet(cacheKey, NO_SESSION);
    throw new NoSessionError();
  }
  if (!res.ok) {
    noteFetchFailure("account");
    throw new Error("fetchMyAccount failed");
  }
  const data = await res.json();
  const account = withLocalAccountId(data.account || null);
  scopedSet(cacheKey, account);
  noteFetchSuccess("account");
  return account;
}

/**
 * قائمة الحسابات — للأدمن/المعلم.
 * @param {{ fresh?: boolean, fields?: 'light'|'full' }} opts
 *   default light = بدون passwordHash/progress (أسرع + آمن أكثر للقائمة)
 *   fields: "full" مطلوب لتسجيل الدخول / الترحيل
 */
export async function fetchAccountsOnly({ fresh = false, fields = "light" } = {}) {
  const light = fields !== "full";
  const cacheKey = light ? "accounts-light" : "accounts";
  if (!fresh) {
    const cached = scopedGet(cacheKey);
    if (cached) return cached;
  }
  return inflight(`accounts:${light ? "L" : "F"}:${fresh ? 1 : 0}`, async () => {
    const params = new URLSearchParams({
      scope: "accounts",
      _t: String(Date.now()),
    });
    if (light) params.set("fields", "light");
    const res = await fetch(`/api/jsonbin?${params}`, NO_STORE);
    if (!res.ok) throw new Error("fetchAccountsOnly failed");
    const data = await res.json();
    const accounts = normalizeAccountRows(data.accounts);
    scopedSet(cacheKey, accounts);
    return accounts;
  });
}

/**
 * كلمات القاموس فقط.
 * @param {{ fresh?: boolean, section?: string|null }} opts
 *   section: "en-ar" | "ar-ar" | "academic" — لو اتحدد يرجع ذلك القسم فقط (أخف)
 */
/**
 * كلمات القاموس فقط.
 * @param {{ fresh?: boolean, section?: string|null, limit?: number, after?: string|null }} opts
 *   - section: "en-ar" | "ar-ar" | "academic"
 *   - limit + after: cursor pagination (لما limit > 0 يرجع { entries, nextCursor, hasMore })
 *   - بدون limit: يرجع Array زي السلوك القديم (توافق عكسي)
 */
export async function fetchEntriesOnly({
  fresh = false,
  section = null,
  limit = 0,
  after = null,
  /** Default "light" = smaller list payloads. Pass "full" for export/admin bulk. */
  fields = "light",
} = {}) {
  const sec =
    section === "en-ar" || section === "ar-ar" || section === "academic"
      ? section
      : null;
  const light = fields === "light" || fields === "list";
  const usePage = Number(limit) > 0;
  const cacheKey = usePage
    ? null
    : `${light ? "entries-light" : "entries"}${sec ? `:${sec}` : ""}`;
  if (!fresh && cacheKey) {
    const cached = scopedGet(cacheKey);
    if (cached) return cached;
  }
  const inflightKey = `entries:${sec || "all"}:${light ? "L" : "F"}:${limit}:${after || ""}:${fresh ? 1 : 0}`;
  return inflight(inflightKey, async () => {
    // No cache-buster and no no-store here: the entries endpoint is served
    // with `public, max-age=10, stale-while-revalidate=30`, and appending a
    // fresh `_t` to every request threw that away, so every cold start
    // re-downloaded the whole dictionary. An explicit fresh read still
    // bypasses the cache, which is what a user-triggered refresh wants.
    const params = new URLSearchParams({ scope: "entries" });
    if (sec) params.set("section", sec);
    if (light) params.set("fields", "light");
    if (usePage) {
      params.set("limit", String(Math.min(Number(limit) || 40, 200)));
      if (after) params.set("after", String(after));
    }
    const mustBypass = fresh || _forceFreshEntries;
    if (mustBypass) {
      params.set("_t", String(Date.now()));
      _forceFreshEntries = false;
    }
    const res = await fetch(`/api/jsonbin?${params}`, mustBypass ? NO_STORE : undefined);
    if (!res.ok) throw new Error("fetchEntriesOnly failed");
    // Only a read that actually answered clears the marker: a failed one leaves
    // it armed, so the next attempt is fresh too instead of showing the list
    // from before the write.
    if (mustBypass) clearFreshAfterWrite();
    const data = await res.json();
    const entries = Array.isArray(data.entries) ? data.entries : [];
    if (usePage) {
      return {
        entries,
        nextCursor: data.nextCursor || null,
        hasMore: !!data.hasMore,
        fields: data.fields || (light ? "light" : "full"),
      };
    }
    if (cacheKey) scopedSet(cacheKey, entries);
    return entries;
  });
}

/** كلمة واحدة كاملة (تفاصيل / تعديل) — بدل تحميل القائمة كلها */
export async function fetchEntryById(id, { fresh = false } = {}) {
  if (!id) return null;
  const cacheKey = `entry:${id}`;
  if (!fresh) {
    const cached = scopedGet(cacheKey);
    if (cached) return cached;
  }
  const res = await fetch(
    `/api/jsonbin?scope=entry&id=${encodeURIComponent(id)}&_t=${Date.now()}`,
    NO_STORE
  );
  if (!res.ok) throw new Error("fetchEntryById failed");
  const data = await res.json();
  const entry = data.entry || null;
  if (entry) scopedSet(cacheKey, entry);
  return entry;
}

/** سجل النشاط فقط (للأدمن) */
export async function fetchLogsOnly({ fresh = false } = {}) {
  if (!fresh) {
    const cached = scopedGet("logs");
    if (cached) return cached;
  }
  return inflight(`logs:${fresh ? 1 : 0}`, async () => {
    const res = await fetch(`/api/jsonbin?scope=logs&_t=${Date.now()}`, NO_STORE);
    if (!res.ok) throw new Error("fetchLogsOnly failed");
    const data = await res.json();
    const logs = Array.isArray(data.logs) ? data.logs : [];
    scopedSet("logs", logs);
    return logs;
  });
}

/**
 * إعدادات محددة حسب المفاتيح المطلوبة.
 * keys مثال: "site_banner,exam_config,academic_units,unit_structure,version"
 */
export async function fetchSettings(
  keys = "site_banner,exam_config,academic_units,unit_structure,version",
  { fresh = false } = {}
) {
  const cacheKey = `settings:${keys}`;
  if (!fresh) {
    const cached = scopedGet(cacheKey);
    if (cached) return cached;
    // The boot response carries every settings key, so ask it instead of the
    // server, starting it if the boot path has not. Whichever hook asks first
    // shares one request, and a boot that fails falls through to the fetch
    // below exactly as before.
    const fromBoot = await settingsFromBoot(keys);
    if (fromBoot) return fromBoot;
  }
  const res = await fetch(
    `/api/jsonbin?scope=settings&keys=${encodeURIComponent(keys)}&_t=${Date.now()}`,
    NO_STORE
  );
  if (!res.ok) throw new Error("fetchSettings failed");
  const data = await res.json();
  scopedSet(cacheKey, data);
  return data;
}

/** Last ETag from version endpoint — enables 304 Not Modified on soft polls. */
let _versionEtag = null;

/** رقم الإصدار فقط (خفيف جداً) + دعم ETag */
export async function fetchVersionOnly({ fresh = false } = {}) {
  if (!fresh) {
    const cached = scopedGet("version");
    if (cached !== null && cached !== undefined) return cached;
    try {
      const boot = await fetchBootstrap();
      if (boot && typeof boot.version === "number") return boot.version;
    } catch (_) {
      // No boot answer: ask the version route directly, as before.
    }
  }
  const headers = {
    "Cache-Control": "no-cache",
    Pragma: "no-cache",
  };
  if (!fresh && _versionEtag) {
    headers["If-None-Match"] = _versionEtag;
  }
  const res = await fetch(`/api/jsonbin?scope=version&_t=${Date.now()}`, {
    cache: "no-store",
    headers,
  });
  if (res.status === 304) {
    const cached = scopedGet("version");
    return typeof cached === "number" ? cached : 0;
  }
  if (!res.ok) throw new Error("fetchVersionOnly failed");
  const et = res.headers.get("ETag");
  if (et) _versionEtag = et;
  const data = await res.json();
  const version = typeof data.version === "number" ? data.version : 0;
  scopedSet("version", version);
  return version;
}

// Thrown when the server rejects a save because someone else saved first
// (see the `version` / optimistic-locking comment in api/jsonbin.js). Carries
// the fresh server record so callers can resync instead of guessing.
export class SaveConflictError extends Error {
  constructor(freshRecord) {
    super("conflict");
    this.name = "SaveConflictError";
    this.fresh = freshRecord;
  }
}

export async function saveRecord(record, expectedVersion) {
  const res = await fetch("/api/jsonbin", {
    method: "PUT",
    headers: writeHeaders(),
    body: JSON.stringify({ ...record, expectedVersion }),
  });
  if (res.status === 409) {
    invalidateRecordCache();
    const data = await res.json().catch(() => null);
    throw new SaveConflictError(data || { entries: [], accounts: [], logs: [], siteBanner: null, examConfig: null, academicUnits: null, unitStructure: null, version: expectedVersion });
  }
  await assertWriteOk(res);
  invalidateRecordCache();
  const data = await res.json().catch(() => ({}));
  return typeof data.version === "number" ? data.version : expectedVersion + 1;
}

/**
 * Fast path: update accounts (+ optional remove/approve codes) without
 * rewriting the entire dictionary (entries/logs/banners).
 */

/** Skip identical full-accounts PUT (common when UI saves with no real change). */
let _lastAccountsPutFp = "";
function accountsPutFingerprint(accounts, removeAccountCodes, approveAccountCodes) {
  try {
    return JSON.stringify({
      a: accounts || [],
      r: removeAccountCodes || [],
      p: approveAccountCodes || [],
    });
  } catch (_) {
    return String(Date.now());
  }
}

export async function saveAccountsOnly(
  {
    accounts,
    removeAccountCodes,
    approveAccountCodes,
  },
  expectedVersion,
  { signup = false } = {}
) {
  const fp = accountsPutFingerprint(accounts, removeAccountCodes, approveAccountCodes);
  if (fp && fp === _lastAccountsPutFp) {
    return typeof expectedVersion === "number" ? expectedVersion : 0;
  }

  const res = await fetch("/api/jsonbin", {
    method: "PUT",
    headers: writeHeaders(),
    body: JSON.stringify({
      scope: "accounts",
      accounts: accounts || [],
      ...(signup ? { signup: true } : {}),
      ...(removeAccountCodes?.length ? { removeAccountCodes } : {}),
      ...(approveAccountCodes?.length ? { approveAccountCodes } : {}),
      expectedVersion,
    }),
  });
  if (res.status === 409) {
    invalidateRecordCache();
    const data = await res.json().catch(() => null);
    throw new SaveConflictError(
      data || {
        entries: [],
        accounts: [],
        logs: [],
        siteBanner: null,
        examConfig: null,
        academicUnits: null,
        unitStructure: null,
        version: expectedVersion,
      }
    );
  }
  await assertWriteOk(res);
  invalidateRecordCache();
  try { _lastAccountsPutFp = fp; } catch (_) {}
  const data = await res.json().catch(() => ({}));
  return typeof data.version === "number" ? data.version : expectedVersion + 1;
}

/**
 * Fastest path: change status of a single account (approve / reject / block).
 * Does not rewrite the whole accounts list.
 */
export async function setAccountStatus(code, status, expectedVersion) {
  const data = await putScoped(
    { scope: "accountStatus", code, status },
    expectedVersion
  );
  return {
    version:
      typeof data.version === "number" ? data.version : expectedVersion + 1,
    account: data.account || null,
  };
}

/**
 * Fastest path: delete a single account (reject / remove).
 * Does not rewrite the whole accounts list.
 */
export async function deleteAccount(code, expectedVersion) {
  const data = await putScoped(
    { scope: "accountDelete", code },
    expectedVersion
  );
  return typeof data.version === "number" ? data.version : expectedVersion + 1;
}

async function putScoped(body, expectedVersion) {
  const res = await fetch("/api/jsonbin", {
    method: "PUT",
    headers: writeHeaders(),
    body: JSON.stringify({ ...body, expectedVersion }),
  });
  if (res.status === 409) {
    invalidateRecordCache();
    const data = await res.json().catch(() => null);
    throw new SaveConflictError(
      data || {
        entries: [],
        accounts: [],
        logs: [],
        siteBanner: null,
        examConfig: null,
        academicUnits: null,
        unitStructure: null,
        version: expectedVersion,
      }
    );
  }
  await assertWriteOk(res);
  invalidateRecordCache();
  return res.json().catch(() => ({}));
}

/** Patch only selected fields on one account (birthDate, path, name, …). */
export async function patchAccountFields(code, patch, expectedVersion) {
  const data = await putScoped(
    { scope: "accountPatch", code, patch: patch || {} },
    expectedVersion
  );
  // Keep the signed-in account cache aligned so refresh/boot does not flash
  // an old profile.
  if (data && data.account) {
    try {
      scopedSet("account:self", data.account);
    } catch (_) {}
  }
  return {
    version: typeof data.version === "number" ? data.version : expectedVersion + 1,
    account: data.account || null,
  };
}

/** Create/update a single dictionary entry — does not rewrite the whole list. */
export async function patchEntry(entry, expectedVersion) {
  const data = await putScoped({ scope: "entryPatch", entry }, expectedVersion);
  return {
    version: typeof data.version === "number" ? data.version : expectedVersion + 1,
    // "deleted" means this id was deleted on the server. Sending it back is a
    // stale device trying to resurrect a word, so it is refused and the caller
    // must drop it instead of retrying forever.
    skipped: data && data.skipped ? String(data.skipped) : "",
  };
}

/**
 * Save a small page of entries (new or updated) in ONE request instead of one
 * request per word. Used for bulk imports (AI/PDF, CSV, shared lists) so
 * adding hundreds of words doesn't mean hundreds of round trips or rewriting
 * the whole dictionary. The server caps each call at 100 entries — callers
 * should chunk larger imports (see persistEntries in useCloudPersist.js).
 */
export async function patchEntriesBulk(entries, expectedVersion) {
  const data = await putScoped(
    { scope: "entriesBulkPatch", entries: Array.isArray(entries) ? entries : [] },
    expectedVersion
  );
  // The server names the ids it refused (a word deleted elsewhere stays
  // deleted). Throwing the counts away made a bulk import look clean while the
  // refused words stayed in the list until the next load dropped them.
  return {
    version: typeof data.version === "number" ? data.version : expectedVersion + 1,
    skipped: Array.isArray(data.skipped) ? data.skipped.map(String) : [],
    inserted: Number(data.inserted) || 0,
    patched: Number(data.patched) || 0,
    requested: Array.isArray(entries) ? entries.length : 0,
  };
}

/**
 * Delete many entries in ONE request.
 *
 * Deleting them one at a time was a round trip per word, so "delete all" on a
 * real dictionary took tens of seconds and a refresh part way through left the
 * remainder on the server. The server applies the whole list in one version
 * bump, so from the user's side the delete either lands or it does not.
 */
export async function deleteEntriesBulk(ids, expectedVersion, { explicit = false } = {}) {
  // Last line of defence, independent of the caller, for the delete the client
  // computes by itself: no single request may carry more ids than the client
  // cap, whatever produced the list. A delete the person asked for is exempt -
  // it goes whole at any size, and the server's own ceiling is the only limit
  // (it answers a visible 400 when even that is passed).
  const requested = Array.isArray(ids) ? ids.length : 0;
  if (!explicit && requested > MAX_BULK_DELETE) {
    throw new Error(
      `Refusing a bulk delete of ${requested} words (cap ${MAX_BULK_DELETE}).`
    );
  }
  const list = Array.isArray(ids) ? ids.map((id) => String(id)) : [];
  if (!list.length)
    return { version: expectedVersion, requested: 0, deleted: 0, missing: [], refusedNotMine: [] };
  // intent tells the server a person asked for this delete. Without it, a
  // request that would empty the collection is refused, which is what stops a
  // boot-time diff from wiping the shared dictionary.
  const data = await putScoped(
    { scope: "entriesDeleteMany", ids: list, intent: explicit === true ? "user" : "sync" },
    expectedVersion
  );
  // The server answers with what it actually removed. A caller that ignores
  // `missing` will show a delete that did not happen, which is how words came
  // back after a refresh.
  return {
    version: typeof data.version === "number" ? data.version : expectedVersion + 1,
    requested: typeof data.requested === "number" ? data.requested : list.length,
    deleted: typeof data.deleted === "number" ? data.deleted : list.length,
    missing: Array.isArray(data.missing) ? data.missing : [],
    // Ids the server would not remove because another account created them.
    // The caller has to see these: they are still on the server.
    refusedNotMine: Array.isArray(data.refusedNotMine) ? data.refusedNotMine.map(String) : [],
  };
}

/** Delete a single dictionary entry by id. */
export async function deleteEntryRemote(id, expectedVersion) {
  const data = await putScoped({ scope: "entryDelete", id }, expectedVersion);
  return typeof data.version === "number" ? data.version : expectedVersion + 1;
}

/** Update one settings key only (site_banner, exam_config, academic_units, …). */
export async function patchSettings(key, value, expectedVersion) {
  const data = await putScoped(
    { scope: "settingsPatch", key, value },
    expectedVersion
  );
  return typeof data.version === "number" ? data.version : expectedVersion + 1;
}

/**
 * Replace activity logs only (no entries/accounts rewrite).
 * Used by persistLogs — sign-in/out events are rare.
 */
export async function saveLogsOnly(logs, expectedVersion) {
  const data = await putScoped(
    { scope: "logsReplace", logs: Array.isArray(logs) ? logs : [] },
    expectedVersion
  );
  return typeof data.version === "number" ? data.version : expectedVersion + 1;
}

/**
 * Accounts + version only — preferred over fetchRecord for auth/migration paths
 * that do not need the dictionary.
 */
export async function fetchAccountsBundle({ fresh = false } = {}) {
  // full required: login needs passwordHash; migration may touch all fields
  const [accounts, version] = await Promise.all([
    fetchAccountsOnly({ fresh, fields: "full" }),
    fetchVersionOnly({ fresh }),
  ]);
  return {
    accounts: accounts || [],
    version: typeof version === "number" ? version : 0,
    entries: [],
    logs: [],
    siteBanner: null,
    examConfig: null,
    academicUnits: null,
    unitStructure: null,
  };
}
