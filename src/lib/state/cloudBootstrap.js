/**
 * App boot / cloud bootstrap — extracted from App.jsx (Phase A).
 * Loads offline cache, scoped cloud data, migrates accounts, restores session.
 * Behavior matches the original 1:1; App.jsx only mounts a thin useEffect.
 */
import {
  fetchBootstrap,
  fetchMyAccount,
  fetchAccountsOnly,
  fetchEntriesOnly,
  fetchLogsOnly,
  saveAccountsOnly,
  patchAccountFields,
  fetchVersionOnly,
  SaveConflictError,
  patchEntry,
  deleteEntryRemote,
  deleteEntriesBulk,
} from "./cloudApi";
import {
  loadOfflineCache,
  loadOfflineMeta,
  loadPersonalCode,
  clearPersonalCode,
  clearPendingCloudSync,
  markPendingCloudSync,
  mergeOfflineProgress,
  getPendingCloudSyncAt,
  preserveLocalProgress,
  saveOfflineCache,
  loadSessionId,
  saveSessionId,
  generateSessionId,
  removePendingRemoveCode,
  removePendingApproveCode,
  addPendingRemoveCode,
  addPendingApproveCode,
  clearPendingRemoveCodes,
  clearPendingApproveCodes,
  PROGRESS_KEYS,
} from "./storage";
import { migrateAccounts } from "../utils/authUtils";
import { sessionVerdict, SESSION_STALE, SESSION_UNKNOWN } from "./sessionVerdict";
import { noteFetchFailure, noteFetchSuccess, notePendingSave, noteSaveError } from "./dataStatus";
import { diag } from "./diag";
import { progressPatchFromAccount } from "./cloudFlush";
import { latestOpsByCode, opsForCode, opToPatch, clearOps, entryOps, clearEntryOps, overlayQueuedEntries, enqueueEntryOps } from "./opQueue";
import { localOnlyRows, reconcileLocalRows } from "./localOnlyEntries";
import { serverIdsMatchingWords } from "./deleteByIdentity";
import { addRefusedIds, readRefusedIds } from "./refusedEntryIds";
import { pruneByIds } from "./pruneEntries";
import { normalizeExamConfig } from "./exam";
import { normalizeAcademicUnits } from "./academicUnits";
import { ensureMigratedAccounts } from "./authFlow";
import { upsertVaultAccount, getMainAccountCode } from "./accountVault";
import { reportFailure } from "../utils/failure";

/**
 * @param {object} ctx - setters, refs, and helpers from App
 * @param {{ current: boolean }} cancelledRef - abort flag { current: true } on unmount
 */
export async function runAppBoot(ctx, cancelledRef) {
  const isCancelled = () => cancelledRef && cancelledRef.current;
  const {
    entriesRef,
    accountsRef,
    loadedSectionsRef,
    lastSyncedEntriesRef,
    pendingRemoveCodesRef,
    pendingApprovedCodesRef,
    academicUnitsRef,
    migrationDoneRef,
    savedPersonalCode,
    setEntries,
    setEntriesLoaded,
    setAccounts,
    setAccountsLoaded,
    setLogs,
    setLogsLoaded,
    setSiteBanner,
    setExamConfig,
    setAcademicUnits,
    setIsOffline,
    setOfflineCachedAt,
    setLoadError,
    setName,
    setIsAdmin,
    setIsTeacher,
    setAccountCode,
    setAuthStage,
    setVaultAccounts,
    setMainAccountCodeState,
    commitRecordVersion,
    mergeSectionEntries,
    syncBaseHistory,
    setAuthError,
    sessionExpiredNotice,
  } = ctx;

      try {
        // ── Load offline entries ONCE before any merge ──────────────
        // The rAF-deferred effect (above) may have already populated
        // entriesRef.current. Use it first; fall back to a single
        // loadOfflineCache() call so we never JSON-parse twice.
        let offlineEntries = entriesRef.current;
        if (!offlineEntries || offlineEntries.length === 0) {
          try {
            const fullCache = loadOfflineCache();
            offlineEntries = (fullCache && fullCache.entries) || [];
            if (offlineEntries.length > 0) {
              entriesRef.current = offlineEntries;
              setEntries(offlineEntries);
              setEntriesLoaded(true);
            }
          } catch (_) {}
        } else {
          // Already hydrated from readInitialOfflineSnapshot — unlock list UI now.
          setEntriesLoaded(true);
        }

        // ============================================================
        // مرحلة 1 من عزل الإجراءات: جلب مجزأ بدل السجل الكامل
        // نجمع البيانات من عدة طلبات خفيفة ثم نبني كائن rec متوافق
        // مع المنطق الحالي (الدمج / الموافقات / الجلسات)
        // ============================================================
        let rec;

        // لو في كود شخصي محفوظ → نجيب الحساب أولاً عشان نعرف هل هو أدمن
        const personalCode = savedPersonalCode || loadPersonalCode();
        // القسم الحالي فقط أولاً (توفير باندويث) — باقي الأقسام عند التبديل أو prefetch
        let primarySection = "en-ar";
        try {
          const s = localStorage.getItem("twoTongues.section");
          if (s === "en-ar" || s === "ar-ar" || s === "academic") primarySection = s;
        } catch (_) {}

        if (personalCode) {
          // طلبات متوازية: الحساب + الإعدادات العامة + كلمات القسم الحالي فقط
          let accountError = null;
          let entriesFetchFailed = false;
          const [myAccount, bootstrap, sectionEntries] = await Promise.all([
            fetchMyAccount(personalCode).catch((e) => {
              accountError = e || new Error("account_fetch_failed");
              return null;
            }),
            fetchBootstrap().catch(() => ({})),
            fetchEntriesOnly({ section: primarySection }).catch(() => {
              // Never hand an empty array to the merge below: it reads as "this
              // section is empty" and wipes the words off the screen. Keep what
              // we already show (or the offline copy) until a retry succeeds.
              entriesFetchFailed = true;
              return null;
            }),
          ]);

          // A 401 is the server saying this browser has no session, so the
          // remembered identity is stale. Clear only that identity and land on
          // sign-in: the offline dictionary, every study record and the saved
          // cache are left exactly as they are, and nothing is written back.
          // A network failure or a 5xx is NOT this case and never signs anyone
          // out; the offline path below keeps working as before.
          if (sessionVerdict(accountError) === SESSION_STALE) {
            clearPersonalCode();
            const offlineOnly = mergeSectionEntries(offlineEntries, [], primarySection);
            loadedSectionsRef.current.add(primarySection);
            entriesRef.current = offlineOnly || [];
            setEntries(offlineOnly || []);
            setEntriesLoaded(true);
            setLogsLoaded(true);
            accountsRef.current = [];
            setAccounts([]);
            setAccountCode("");
            setName("");
            setIsAdmin(false);
            setIsTeacher(false);
            if (typeof setAuthError === "function") {
              setAuthError(
                sessionExpiredNotice ||
                  "انتهت الجلسة على السيرفر. سجّل دخول تاني. · Your session ended on the server. Please sign in again."
              );
            }
            setAuthStage("login");
            syncBaseHistory("login");
            setIsOffline(false);
            return;
          }

          const isPrivileged =
            myAccount &&
            (myAccount.role === "admin" || myAccount.role === "teacher");

          // قائمة حسابات خفيفة للأدمن/المعلم — اللوجات عند فتح لوحة النشاط فقط
          let accounts = myAccount ? [myAccount] : [];
          if (!myAccount && sessionVerdict(accountError) === SESSION_UNKNOWN) {
            // A network blip or a 5xx is not a sign-out: keep the cached row so
            // the name, avatar and progress stay on screen instead of looking
            // like the account was wiped.
            try {
              const meta = loadOfflineMeta();
              const cached = (meta && Array.isArray(meta.accounts) ? meta.accounts : []).filter(
                (a) => a && String(a.code) === String(personalCode)
              );
              if (cached.length) accounts = cached;
            } catch (_) {}
          }
          let logs = [];
          if (isPrivileged) {
            const allAccounts = await fetchAccountsOnly({ fields: "light" }).catch(
              () => []
            );
            if (allAccounts.length) {
              // Light list must not wipe the signed-in user's full profile
              // (bacTrack, avatar, Google link, …) that fetchMyAccount returned.
              accounts = allAccounts.map((a) =>
                a && myAccount && a.code === myAccount.code
                  ? { ...a, ...myAccount }
                  : a
              );
              // If light list somehow omitted self, keep full self row
              if (
                myAccount &&
                !accounts.some((a) => a && a.code === myAccount.code)
              ) {
                accounts = [myAccount, ...accounts];
              }
            } else {
              accounts = myAccount ? [myAccount] : accounts;
            }
          }

          if (entriesFetchFailed) noteFetchFailure("entries");
          else noteFetchSuccess("entries");
          if (myAccount) noteFetchSuccess("account");
          else if (sessionVerdict(accountError) === SESSION_UNKNOWN) noteFetchFailure("account");

          // ادمج مع كاش الأقسام الأخرى عشان ما تختفيش لحد ما تتجلب
          let entries;
          if (entriesFetchFailed) {
            entries =
              Array.isArray(entriesRef.current) && entriesRef.current.length
                ? entriesRef.current
                : (Array.isArray(offlineEntries) ? offlineEntries : []);
          } else {
            // Words the server did not return are this device's only copy of
            // them. Queue them as inserts before anything can overwrite the
            // cache, and keep them on screen: a load must never be what
            // deletes a word. A word deleted elsewhere is refused by the
            // server when the insert replays, and the flush drops refused ids.
            // A delete this device has not landed yet wins over the row it
            // refers to: re-inserting it would resurrect a word the person
            // removed while the connection was down.
            const pendingRemoves = new Set();
            try {
              for (const op of entryOps()) {
                for (const id of op.removes || []) pendingRemoves.add(String(id));
              }
            } catch (_) {}
            // Ids the server already refused (a word deleted elsewhere) are
            // not offered again, or every load would queue them forever.
            const refused = new Set(readRefusedIds());
            // A device row the server already has under another id is the same
            // word, not a second one: a restore gives the row a new id, and the
            // device keeps the old one until it loads. Adopting the server's
            // row drops the duplicate, and every delete from then on names an
            // id the server really has.
            const reconciled = reconcileLocalRows(
              offlineEntries,
              sectionEntries,
              primarySection
            );
            if (reconciled.adopted.length) {
              diag("boot.localOnly.adopted", { count: reconciled.adopted.length });
            }
            const adoptedIds = new Set(reconciled.adopted.map((e) => String(e && e.id)));
            const offlineForMerge = Array.isArray(offlineEntries)
              ? offlineEntries.filter((e) => !adoptedIds.has(String(e && e.id)))
              : offlineEntries;
            const localOnly = reconciled.localOnly.filter(
              (e) => !pendingRemoves.has(String(e.id)) && !refused.has(String(e.id))
            );
            if (localOnly.length) {
              try {
                enqueueEntryOps({ upserts: localOnly });
                markPendingCloudSync();
                notePendingSave(1, "words from this device");
                // Send them now rather than waiting for the resume tick: if the
                // server refuses one (deleted elsewhere) the row leaves the
                // list within a second instead of sitting there for up to 30.
                resumePendingEntryWrites().catch(() => {});
              } catch (e) {
                // The device's own words could not be queued: say so instead of
                // letting the next cache write drop them in silence.
                diag("boot.localOnly.queue.fail", { msg: String((e && e.message) || e).slice(0, 120) });
              }
            }
            entries = [
              ...mergeSectionEntries(offlineForMerge, sectionEntries, primarySection),
              ...localOnly,
            ];
          }
          loadedSectionsRef.current.add(primarySection);

          rec = {
            entries: entries || [],
            accounts,
            logs,
            siteBanner: bootstrap.siteBanner || null,
            examConfig: bootstrap.examConfig || null,
            academicUnits: bootstrap.academicUnits || null,
            version: typeof bootstrap.version === "number" ? bootstrap.version : 0,
          };
        } else {
          // مستخدم مش مسجل → إعدادات عامة + قسم واحد فقط
          const [bootstrap, sectionEntries] = await Promise.all([
            fetchBootstrap().catch(() => ({})),
            fetchEntriesOnly({ section: primarySection }).catch(() => []),
          ]);
          const entries = mergeSectionEntries(offlineEntries, sectionEntries, primarySection);
          loadedSectionsRef.current.add(primarySection);
          rec = {
            entries: entries || [],
            accounts: [],
            logs: [],
            siteBanner: bootstrap.siteBanner || null,
            examConfig: bootstrap.examConfig || null,
            academicUnits: bootstrap.academicUnits || null,
            version: typeof bootstrap.version === "number" ? bootstrap.version : 0,
          };
        }

        // Show the user's own queued words on top of the server copy: a word
        // added offline stays visible until it lands, a deleted one stays gone.
        try {
          rec = { ...rec, entries: overlayQueuedEntries(rec.entries || []) };
        } catch (e) {
          diag("boot.overlay.fail", { msg: String((e && e.message) || e).slice(0, 120) });
        }
        rec = await ensureMigratedAccounts(rec, migrationDoneRef);

        // If user reloaded while a studied/favorite save was still in flight,
        // offline cache holds the newer progress — merge it back and re-save
        // to the cloud so other devices see it (not only this tab's memory).
        // Use lightweight meta (accounts + cachedAt only, no entries) for speed.
        const offline = loadOfflineMeta() || loadOfflineCache();
        const { accounts: mergedAccounts, merged } = mergeOfflineProgress(rec.accounts || [], offline);
        diag("boot.merge", { merged, pendingAt: getPendingCloudSyncAt(), offlineAt: Number((offline && offline.cachedAt) || 0) });
        if (merged) {
          // The device is holding a change the server has not accepted. Say so
          // on screen instead of rendering it as if it were saved.
          notePendingSave(1, "a change from this device");
          rec = { ...rec, accounts: mergedAccounts };
          // Push only the signed-in account's progress via accountPatch to
          // avoid bulk saveAccountsOnly 409s during boot.
          const selfCode = personalCode || loadPersonalCode();
          const mine =
            selfCode &&
            mergedAccounts.find((a) => a && String(a.code) === String(selfCode));
          if (mine && selfCode) {
            // The queued operation is the source of truth for what to send: it
            // carries the user's latest intent and it goes up as a replace, so
            // a removal lands and an older snapshot can never win.
            const queued = latestOpsByCode().get(String(selfCode));
            const patch = (queued && opToPatch(queued)) || progressPatchFromAccount(mine) || {};
            if (Object.keys(patch).length) {
              try {
                let ver = rec.version || 0;
                try {
                  const latest = await fetchVersionOnly({ fresh: true });
                  if (typeof latest === "number" && latest > ver) ver = latest;
                } catch (_) {}
                const result = await patchAccountFields(selfCode, patch, ver);
                commitRecordVersion(result.version);
                rec = { ...rec, version: result.version };
                clearPendingCloudSync();
                try { clearOps(opsForCode(selfCode).map((o) => o.id)); } catch (_) {}
                diag("boot.push.ok", { keys: Object.keys(patch) });
                notePendingSave(-1);
              } catch (e) {
                markPendingCloudSync();
                diag("boot.push.fail", { keys: Object.keys(patch), status: (e && e.status) || 0, message: String((e && e.message) || e).slice(0, 80) });
                notePendingSave(-1);
                noteSaveError({ status: (e && e.status) || 0, scope: "accounts", kind: "boot-push" });
              }
            }
          } else {
            markPendingCloudSync();
            diag("boot.push.nomatch", { selfCode: String(selfCode || ""), codes: mergedAccounts.map((a) => a && String(a.code)).slice(0, 5) });
          }
        }

        // Re-apply intentional deletes that may not have landed on the server yet
        // (delete → reload race). Also prune localStorage once the server
        // no longer returns those codes.
        let accountsForUi = rec.accounts || [];
        if (pendingRemoveCodesRef.current.size) {
          const drop = pendingRemoveCodesRef.current;
          const stillOnServer = [];
          accountsForUi = accountsForUi.filter((a) => {
            if (!a || !a.code) return false;
            if (drop.has(String(a.code))) {
              stillOnServer.push(String(a.code));
              return false;
            }
            return true;
          });
          // Codes the server already dropped can leave localStorage.
          for (const code of [...drop]) {
            if (!stillOnServer.includes(code)) {
              drop.delete(code);
              removePendingRemoveCode(code);
            }
          }
          // If any deleted codes are still on the server, push remove again.
          if (stillOnServer.length) {
            try {
              const cleaned = (rec.accounts || []).filter(
                (a) => a && a.code && !drop.has(String(a.code))
              );
              // كتابة جزئية: accounts + remove فقط
              const newVersion = await saveAccountsOnly(
                { accounts: cleaned, removeAccountCodes: stillOnServer },
                rec.version || 0
              );
              commitRecordVersion(newVersion);
              rec = { ...rec, accounts: cleaned, version: newVersion };
              accountsForUi = cleaned;
            } catch (e) {
              if (e && e.status === 403) {
                // Signed-in actor is not staff — this can never succeed for
                // them. Drop instead of retrying forever on every reload.
                for (const code of stillOnServer) {
                  drop.delete(code);
                  removePendingRemoveCode(code);
                }
              }
              // Otherwise keep pendingRemoveCodes so the next load retries.
            }
          }
        }

        // Re-apply approvals that may not have landed (approve → reload race).
        if (pendingApprovedCodesRef.current.size) {
          const approved = pendingApprovedCodesRef.current;
          const stillPendingOnServer = [];
          accountsForUi = accountsForUi.map((a) => {
            if (!a || !a.code) return a;
            const key = String(a.code);
            if (!approved.has(key)) return a;
            if (a.status === "pending") {
              stillPendingOnServer.push(key);
              return { ...a, status: "active" };
            }
            approved.delete(key);
            removePendingApproveCode(key);
            return a;
          });
          if (stillPendingOnServer.length) {
            try {
              // كتابة جزئية: accounts + approve فقط
              const newVersion = await saveAccountsOnly(
                {
                  accounts: accountsForUi,
                  approveAccountCodes: stillPendingOnServer,
                },
                rec.version || 0
              );
              commitRecordVersion(newVersion);
              rec = { ...rec, accounts: accountsForUi, version: newVersion };
              for (const code of stillPendingOnServer) {
                approved.delete(code);
                removePendingApproveCode(code);
              }
            } catch (e) {
              if (e && e.status === 403) {
                // Signed-in actor is not staff — this can never succeed for
                // them. Drop instead of retrying forever on every reload.
                for (const code of stillPendingOnServer) {
                  approved.delete(code);
                  removePendingApproveCode(code);
                }
              }
            }
          }
        }

        setEntries(rec.entries);
        entriesRef.current = rec.entries || [];
        lastSyncedEntriesRef.current = rec.entries || [];
        // Never let boot overwrite local studied/favorites with a poorer server snapshot
        {
          const { accounts: protectedAccounts } = preserveLocalProgress(
            accountsForUi,
            accountsRef.current || [],
            { force: true }
          );
          accountsForUi = protectedAccounts || accountsForUi;
        }
        setAccounts(accountsForUi);
        accountsRef.current = accountsForUi;
        setLogs(rec.logs);
        setSiteBanner(rec.siteBanner || null);
        setExamConfig(normalizeExamConfig(rec.examConfig));
        setAcademicUnits(normalizeAcademicUnits(rec.academicUnits));
        academicUnitsRef.current = normalizeAcademicUnits(rec.academicUnits);
        setLogsLoaded(true);
        commitRecordVersion(rec.version);
        saveOfflineCache({ ...rec, accounts: accountsForUi });
        setIsOffline(false);

        // Other sections are fetched when the user switches to them
        // (changeSection does that already, once per session). Prefetching all
        // three at boot was two extra requests on every cold start, usually for
        // sections with nothing in them.

        if (merged) {
          // Push merged progress to cloud in the background (version may race;
          // flushPendingAccounts-style retries handle conflicts).
          try {
            let accountsToSave = mergedAccounts;
            if (pendingRemoveCodesRef.current.size) {
              const drop = pendingRemoveCodesRef.current;
              accountsToSave = accountsToSave.filter((a) => a && a.code && !drop.has(String(a.code)));
            }
            const removeCodes = [...pendingRemoveCodesRef.current];
            // كتابة جزئية: تقدّم الحسابات فقط (studied/favorites) بدون القاموس
            const newVersion = await saveAccountsOnly(
              {
                accounts: accountsToSave,
                ...(removeCodes.length ? { removeAccountCodes: removeCodes } : {}),
              },
              rec.version || 0
            );
            commitRecordVersion(newVersion);
            saveOfflineCache({ ...rec, accounts: accountsToSave, version: newVersion });
            clearPendingCloudSync();
            if (removeCodes.length) {
              pendingRemoveCodesRef.current = new Set();
              clearPendingRemoveCodes();
            }
          } catch (e) {
            if (e && e.status === 403 && pendingRemoveCodesRef.current.size) {
              // Signed-in actor is not staff — this can never succeed for
              // them. Drop instead of retrying forever on every reload.
              pendingRemoveCodesRef.current = new Set();
              clearPendingRemoveCodes();
            }
            // Keep pending flag so next load retries the merge.
            markPendingCloudSync();
          }
        } else {
          clearPendingCloudSync();
        }
        if (savedPersonalCode) {
          let account = rec.accounts.find((a) => a.code === savedPersonalCode);
          if (!account) {
            // مسار نادر: الحساب مش موجود في النتيجة الأولى — إعادة جلب مجزأة
            try {
              let primarySec = "en-ar";
              try {
                const s = localStorage.getItem("twoTongues.section");
                if (s === "en-ar" || s === "ar-ar" || s === "academic") primarySec = s;
              } catch (_) {}
              const [freshAccount, bootstrap, sectionEntries] = await Promise.all([
                fetchMyAccount(savedPersonalCode, { fresh: true }).catch(() => null),
                fetchBootstrap({ fresh: true }).catch(() => ({})),
                fetchEntriesOnly({ fresh: true, section: primarySec }).catch(() => []),
              ]);
              const entries = mergeSectionEntries(
                entriesRef.current || [],
                sectionEntries,
                primarySec
              );
              loadedSectionsRef.current.add(primarySec);
              const isPriv =
                freshAccount &&
                (freshAccount.role === "admin" || freshAccount.role === "teacher");
              let accountsList = freshAccount ? [freshAccount] : [];
              let logsList = [];
              if (isPriv) {
                const allAcc = await fetchAccountsOnly({
                  fresh: true,
                  fields: "light",
                }).catch(() => []);
                if (allAcc.length) {
                  accountsList = allAcc.map((a) =>
                    a && freshAccount && a.code === freshAccount.code
                      ? { ...a, ...freshAccount }
                      : a
                  );
                  if (
                    freshAccount &&
                    !accountsList.some((a) => a && a.code === freshAccount.code)
                  ) {
                    accountsList = [freshAccount, ...accountsList];
                  }
                } else if (freshAccount) {
                  accountsList = [freshAccount];
                }
                // logs stay [] until admin activity panel loads them
              }
              const freshRec = await ensureMigratedAccounts({
                entries: entries || [],
                accounts: accountsList,
                logs: logsList,
                siteBanner: bootstrap.siteBanner || null,
                examConfig: bootstrap.examConfig || null,
                academicUnits: bootstrap.academicUnits || null,
                version: typeof bootstrap.version === "number" ? bootstrap.version : 0,
              }, migrationDoneRef);
              rec = freshRec;
              setEntries(freshRec.entries);
              setAccounts(freshRec.accounts);
              setLogs(freshRec.logs);
              setSiteBanner(freshRec.siteBanner || null);
              setExamConfig(normalizeExamConfig(freshRec.examConfig));
              setAcademicUnits(normalizeAcademicUnits(freshRec.academicUnits));
              academicUnitsRef.current = normalizeAcademicUnits(freshRec.academicUnits);
              commitRecordVersion(freshRec.version);
              saveOfflineCache(freshRec);
              account = freshRec.accounts.find((a) => a.code === savedPersonalCode);
            } catch (e2) {
              // Falling through leaves the person on the cached record; that is
              // the right behaviour, but the reason has to survive somewhere.
              reportFailure("bootstrap:record-refresh", e2);
            }
          }
          if (account && account.status !== "pending" && account.status !== "rejected" && account.status !== "blocked") {
            // Session rules:
            // - If this browser has a sessionId AND it differs from the cloud →
            //   another device signed in → force login.
            // - If local sessionId is missing (refresh, new tab, cleared storage)
            //   but personalCode is still saved → stay signed in and re-bind
            //   the local session to the cloud one (or claim a new one).
            //   Logging out on missing localSid was kicking users on every
            //   refresh / new tab.
            // Stay signed in whenever personalCode matches a valid account.
            // Never force-logout on sessionId mismatch (refresh, new tab,
            // screenshot → visibility, or another device). Multi-device is OK;
            // explicit Sign out is the only way out.
            setName(account.name);
            setIsAdmin(account.role === "admin" || account.role === "teacher");
            setIsTeacher(account.role === "teacher");
            setAccountCode(account.code);
            // مزامنة سريعة للخزنة بعد استعادة الجلسة
            try {
              const v = upsertVaultAccount(account, { allowMulti: account.role === "admin" || account.role === "teacher" });
              setVaultAccounts(v);
              setMainAccountCodeState(getMainAccountCode() || account.code);
            } catch (_) {}
            setAuthStage("in");
            syncBaseHistory("in");
            const localSid = loadSessionId();
            if (account.sessionId) {
              // Prefer the cloud token so every tab in this browser agrees.
              saveSessionId(account.sessionId);
            } else if (!localSid) {
              const sid = generateSessionId();
              saveSessionId(sid);
              const code = account.code;
              const stamped = Date.now();
              try {
                // Best-effort claim; failure must NOT log the user out.
                let ver = rec.version || 0;
                let accs = rec.accounts || [];
                for (let attempt = 0; attempt < 5; attempt++) {
                  const nextAccounts = accs.map((a) =>
                    a.code === code ? { ...a, sessionId: sid, sessionAt: stamped } : a
                  );
                  try {
                    // كتابة جزئية: حقول الجلسة فقط على حساب واحد
                    const newVersion = await patchAccountFields(
                      code,
                      { sessionId: sid, sessionAt: stamped },
                      ver
                    );
                    setAccounts(nextAccounts);
                    commitRecordVersion(newVersion);
                    break;
                  } catch (e) {
                    if (e instanceof SaveConflictError) {
                      accs = e.fresh.accounts || accs;
                      ver = e.fresh.version || ver;
                      commitRecordVersion(ver);
                      // If someone else already set a session, adopt it.
                      const freshAcc = accs.find((a) => a.code === code);
                      if (freshAcc && freshAcc.sessionId) {
                        saveSessionId(freshAcc.sessionId);
                        setAccounts(accs);
                        break;
                      }
                      continue;
                    }
                    setAccounts(accs.map((a) =>
                      a.code === code ? { ...a, sessionId: sid, sessionAt: stamped } : a
                    ));
                    break;
                  }
                }
              } catch (e) {
                reportFailure("bootstrap:session-stamp", e);
              }
            }
          } else {
            clearPersonalCode();
            setAuthStage("login");
            syncBaseHistory("login");
          }
        }
      } catch (e) {
        // Distinguish real network failure from other bootstrap errors.
        // navigator.onLine is unreliable alone; treat TypeError / Failed to fetch / 503 as offline.
        const msg = String((e && e.message) || e || "");
        const looksOffline =
          (typeof navigator !== "undefined" && navigator.onLine === false) ||
          (e && e.name === "TypeError") ||
          /failed to fetch|networkerror|load failed|503|net::|internet/i.test(msg);

        const cached = loadOfflineCache();
        if (cached && ((cached.entries && cached.entries.length) || (cached.accounts && cached.accounts.length))) {
          const { accounts: migrated } = migrateAccounts(cached.accounts || []);
          setEntries(cached.entries);
          setAccounts(migrated);
          setLogs(cached.logs);
          setSiteBanner(cached.siteBanner || null);
          setExamConfig(normalizeExamConfig(cached.examConfig));
          setAcademicUnits(normalizeAcademicUnits(cached.academicUnits));
          academicUnitsRef.current = normalizeAcademicUnits(cached.academicUnits);
          // Only show the offline banner when it actually looks like a connectivity problem.
          // Other errors (5xx, parse, logic) should NOT lock the UI into "You're offline".
          if (looksOffline) {
            setIsOffline(true);
            setOfflineCachedAt(cached.cachedAt);
          } else {
            setIsOffline(false);
            // Surface a soft error instead of a false offline state.
            try {
              setLoadError(
                msg && msg.length < 180
                  ? msg
                  : "Couldn't fully sync with the server. Some data may be from the last cache."
              );
            } catch (_) {}
          }
          if (savedPersonalCode) {
            const account = migrated.find((a) => a.code === savedPersonalCode);
            if (account && account.status !== "pending" && account.status !== "rejected" && account.status !== "blocked") {
              setName(account.name);
              setIsAdmin(account.role === "admin" || account.role === "teacher");
              setIsTeacher(account.role === "teacher");
              setAccountCode(account.code);
              setAuthStage("in");
              syncBaseHistory("in");
            } else {
              setAuthStage("login");
              syncBaseHistory("login");
            }
          }
        } else {
          setLoadError("Couldn't load the shared dictionary. Check your connection and try refreshing.");
          if (savedPersonalCode) {
            setAuthStage("login");
            syncBaseHistory("login");
          }
        }
      } finally {
        if (!isCancelled()) {
          setEntriesLoaded(true);
          setAccountsLoaded(true);
          setLogsLoaded(true);
        }
      }

}

/**
 * Resume a progress write the device is still holding.
 *
 * The offline copy plus the pending marker are the durable record: the user's
 * intent survives a reload, a crash or a dead connection. This pushes it again
 * until the server accepts it, so a change made while the network was down
 * lands on its own instead of waiting for the user to notice and retry.
 */
export async function resumePendingProgressPush(personalCode) {
  if (!(getPendingCloudSyncAt() > 0)) return { ok: true, skipped: true };
  let offline = null;
  try {
    offline = loadOfflineMeta() || loadOfflineCache();
  } catch (e) {
    diag("resume.push.offline.fail", { msg: String((e && e.message) || e).slice(0, 120) });
  }
  if (!offline || !Array.isArray(offline.accounts)) return { ok: false, reason: "no-offline" };
  const selfCode = personalCode || loadPersonalCode();
  const off = offline.accounts.find((a) => a && String(a.code) === String(selfCode));
  if (!off) {
    diag("resume.no-row", { selfCode: String(selfCode || "") });
    return { ok: false, reason: "no-row" };
  }
  // Drain the queue, never the snapshot: a snapshot can be older than the
  // newest local change, and pushing it reverted the user's own mark.
  const queued = latestOpsByCode().get(String(selfCode));
  const patch = (queued && opToPatch(queued)) || null;
  if (!patch) return { ok: true, skipped: true };
  try {
    let ver = 0;
    try {
      const latest = await fetchVersionOnly({ fresh: true });
      if (typeof latest === "number") ver = latest;
    } catch (_) {}
    await patchAccountFields(selfCode, patch, ver);
    try { clearOps(opsForCode(selfCode).map((o) => o.id)); } catch (_) {}
    const remaining = latestOpsByCode().size;
    if (!remaining) clearPendingCloudSync();
    diag("resume.push.ok", { keys: Object.keys(patch), remaining });
    try {
      const { notePendingSave } = await import("./dataStatus");
      notePendingSave(-1);
    } catch (_) {}
    return { ok: true };
  } catch (e) {
    const status = (e && e.status) || 0;
    diag("resume.push.fail", { status, keys: Object.keys(patch) });
    return { ok: false, status };
  }
}

/**
 * Drain queued word writes: a word added, edited or deleted while the network
 * was down goes up here, one entry at a time, oldest record first. Confirmed
 * records are dropped; a record that fails stays with everything after it.
 */
/**
 * Remove rows the server refused from the device's copy and tell the app, so
 * the list and its counter stop showing words that do not exist.
 */
function pruneRefusedLocalRows(ids) {
  const drop = (Array.isArray(ids) ? ids : []).map(String).filter(Boolean);
  if (!drop.length) return 0;
  let removed = 0;
  try {
    const cache = loadOfflineCache();
    if (cache && Array.isArray(cache.entries)) {
      const { kept, removed: n } = pruneByIds(cache.entries, drop);
      removed = n;
      if (n) saveOfflineCache({ ...cache, entries: kept });
    }
  } catch (e) {
    diag("prune.cache.fail", { msg: String((e && e.message) || e).slice(0, 120) });
  }
  try {
    window.dispatchEvent(new CustomEvent("twoTongues:entriesPruned", { detail: { ids: drop } }));
  } catch (_) {}
  return removed;
}

export async function resumePendingEntryWrites() {
  const ops = entryOps();
  if (!ops.length) return { ok: true, skipped: true };
  let ver = 0;
  try {
    const latest = await fetchVersionOnly({ fresh: true });
    if (typeof latest === "number") ver = latest;
  } catch (_) {}
  const done = [];
  // A 409 here just means another write landed first (the progress push at
  // boot is the usual one). Re-read the version and try again instead of
  // dropping the record.
  const withVersionRetry = async (fn) => {
    let lastErr = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await fn(ver);
      } catch (e) {
        if (!(e instanceof SaveConflictError)) throw e;
        lastErr = e;
        try {
          const fresh = await fetchVersionOnly({ fresh: true });
          if (typeof fresh === "number") ver = fresh;
        } catch (_) {}
      }
    }
    throw lastErr;
  };
  const refusedNow = [];
  let lastError = 0;
  for (const op of ops) {
    try {
      for (const e of op.upserts || []) {
        let skipped = "";
        ver = await withVersionRetry(async (v) => {
          const res = await patchEntry(e, v);
          skipped = res && res.skipped ? String(res.skipped) : "";
          return res.version;
        });
        // The server refused it as deleted elsewhere: remember that so the
        // next load does not queue the same row again.
        if (skipped === "deleted") {
          try { addRefusedIds([e.id]); } catch (_) {}
          refusedNow.push(String(e.id));
        }
      }
      if ((op.removes || []).length) {
        const ids = op.removes.slice();
        // A delete the server did not fully perform must not be treated as
        // done. Try once more with a fresh version (a row may have moved under
        // us), and if it is still short, keep the durable op so the next
        // resume pushes it rather than dropping it.
        let incomplete = null;
        for (let attempt = 0; attempt < 2; attempt++) {
          let res = await withVersionRetry((v) =>
            deleteEntriesBulk(ids, v, { explicit: op.explicitDelete === true })
          );
          // The same rule as the live flush: a delete the person confirmed
          // names words, not ids. If a restore gave them new ids while this
          // record waited, the ids come back "missing" and the words would
          // otherwise survive the delete and reappear on the next load.
          if (
            op.explicitDelete === true &&
            Array.isArray(op.identityKeys) &&
            op.identityKeys.length
          ) {
            const goneIds = [
              ...(Array.isArray(res.missing) ? res.missing : []),
              ...(Array.isArray(res.refusedNotMine) ? res.refusedNotMine : []),
            ].map(String);
            if (goneIds.length) {
              const extra = await serverIdsMatchingWords(op.identityKeys, {
                exclude: [...ids.map(String), ...goneIds],
              }).catch(() => []);
              if (extra.length) {
                res = await withVersionRetry((v) =>
                  deleteEntriesBulk(extra, v, { explicit: true })
                );
              }
            }
          }
          // Refused ids are as "not deleted" as missing ones: the server will
          // not remove a word another account created. Retrying will not help,
          // so they end the loop the same way a short delete does instead of
          // being counted as done.
          const refused = Array.isArray(res.refusedNotMine) ? res.refusedNotMine : [];
          if ((!res.missing || !res.missing.length) && !refused.length) {
            ver = res.version;
            incomplete = null;
            break;
          }
          if (refused.length) {
            // The server will not remove these: they were not created by this
            // account. Retrying forever would only spin, but finishing in
            // silence is what made a delete look done while every word was
            // still there - the screen said "Deleted 216 words" and the next
            // load brought them all back. Say it, and keep the ids out of this
            // device's own rows so they are not re-queued as additions.
            diag("resume.entry.refused", { ids: refused.slice(0, 20), count: refused.length });
            noteSaveError({
              scope: "entries",
              kind: "refused",
              status: 0,
              message: `${refused.length} words could not be deleted: they were added by another account.`,
            });
            try {
              addRefusedIds(refused);
            } catch (_) {}
            ver = res.version;
            incomplete = null;
            break;
          }
          incomplete = res;
          ver = res.version;
          try {
            const fresh = await fetchVersionOnly({ fresh: true });
            if (typeof fresh === "number" && fresh > ver) ver = fresh;
          } catch (_) {}
        }
        if (incomplete) {
          throw Object.assign(new Error("delete_incomplete"), {
            status: 409,
            missing: incomplete.missing,
          });
        }
      }
      done.push(op.id);
    } catch (e) {
      lastError = (e && e.status) || 0;
      diag("resume.entry.fail", {
        status: (e && e.status) || 0,
        name: (e && e.name) || "",
        message: String((e && e.message) || e).slice(0, 200),
        stack: String((e && e.stack) || "").slice(0, 300),
      });
      break;
    }
  }
  if (refusedNow.length) pruneRefusedLocalRows(refusedNow);
  if (done.length) {
    try {
      clearEntryOps(done);
    } catch (e) {
      // The records stay in the queue and replay later, which is safe, but a
      // storage that cannot be written is worth seeing.
      diag("resume.entry.clear.fail", { msg: String((e && e.message) || e).slice(0, 120) });
    }
  }
  const left = entryOps().length;
  if (!left && !latestOpsByCode().size) clearPendingCloudSync();
  diag("resume.entry.ok", { drained: done.length, left, error: lastError });
  // `error` is the last status the server gave, so the caller can wait longer
  // after a rate limit instead of asking again in half a minute.
  return { ok: true, drained: done.length, left, error: lastError };
}
