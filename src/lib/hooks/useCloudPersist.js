import { useCallback, useRef } from "react";
import { SaveConflictError, saveLogsOnly, patchSettings } from "../state/cloudApi";
import {
  saveOfflineCache,
  markPendingCloudSync,
} from "../state/storage";
import { flushPendingAccounts as flushAccountsCloud, flushPendingEntries as flushEntriesCloud } from "../state/cloudFlush";
import {
  enqueueProgressOp,
  enqueueEntryOps,
  readDroppedEntries,
  clearDroppedEntries,
} from "../state/opQueue";
import { diffEntries } from "../state/partialSave";
import { rowIdentity } from "../state/localOnlyEntries";
import { MAX_SAVE_RETRIES as MAX_SAVE_RETRIES_CONST } from "../state/cloudQueue";
import { capLogs, makeLogEntry } from "../state/logs";
import { normalizeExamConfig } from "../state/exam";
import { normalizeAcademicUnits, saveAcademicUnitsCache } from "../state/academicUnits";
import { saveExamConfigCache } from "../state/exam";
import { apiErrorMessage } from "../utils/apiErrorMessage";
import { diag } from "../state/diag";

/**
 * Cloud persist / flush helpers extracted from App.jsx.
 * Same behavior: optimistic local apply + coalesced flush + conflict retries.
 */
export function useCloudPersist({
  enqueueSave,
  pendingAccountOpsRef,
  pendingEntryOpsRef,
  pendingRemoveCodesRef,
  pendingApprovedCodesRef,
  entriesRef,
  accountsRef,
  logsRef,
  siteBannerRef,
  examConfigRef,
  academicUnitsRef,
  recordVersionRef,
  lastSyncedEntriesRef,
  commitRecordVersion,
  setAccounts,
  setLogs,
  setEntries,
  setSiteBanner,
  setExamConfig,
  setAcademicUnits,
  setActiveUnitId,
  setSaveError,
  accountCode,
  logs,
  showToast,
  appIsAr = false,
}) {
  const MAX_SAVE_RETRIES = MAX_SAVE_RETRIES_CONST;

  function handleSaveConflict(err) {
    setEntries(err.fresh.entries || []);
    setAccounts(err.fresh.accounts || []);
    setLogs(err.fresh.logs || []);
    if (err.fresh.siteBanner !== undefined) setSiteBanner(err.fresh.siteBanner || null);
    if (err.fresh.examConfig !== undefined) setExamConfig(normalizeExamConfig(err.fresh.examConfig));
    if (err.fresh.academicUnits !== undefined) {
      const u = normalizeAcademicUnits(err.fresh.academicUnits);
      setAcademicUnits(u);
      academicUnitsRef.current = u;
    }
    commitRecordVersion(err.fresh.version || 0);
    setSaveError("");
  }

  function getFlushCtx() {
    return {
      enqueueSave,
      pendingAccountOpsRef,
      pendingEntryOpsRef,
      pendingRemoveCodesRef,
      pendingApprovedCodesRef,
      entriesRef,
      accountsRef,
      logsRef,
      siteBannerRef,
      examConfigRef,
      academicUnitsRef,
      recordVersionRef,
      commitRecordVersion,
      setAccounts,
      setLogs,
      setEntries,
      setSiteBanner,
      setSaveError,
      accountCode,
      lastSyncedEntriesRef,
    };
  }

  function flushPendingAccounts() {
    return flushAccountsCloud(getFlushCtx());
  }

  function flushPendingEntries() {
    return flushEntriesCloud(getFlushCtx());
  }

  // Heavy offline JSON write is debounced; pending flag is set immediately
  // so softSync / reload never drop an in-flight study toggle.
  const offlineSnapTimerRef = useRef(null);
  function snapshotLocalNow() {
    try {
      markPendingCloudSync();
    } catch (e) {
      // A flag that fails to set is how a study toggle gets lost on reload.
      diag("pending-flag-failed", { msg: String((e && e.message) || e).slice(0, 80) });
    }
    if (offlineSnapTimerRef.current) {
      try { clearTimeout(offlineSnapTimerRef.current); } catch (_) {}
    }
    offlineSnapTimerRef.current = setTimeout(() => {
      offlineSnapTimerRef.current = null;
      try {
        saveOfflineCache({
          entries: entriesRef.current,
          accounts: accountsRef.current,
          logs: logsRef.current,
          siteBanner: siteBannerRef.current,
          examConfig: examConfigRef.current,
          academicUnits: academicUnitsRef.current,
          version: recordVersionRef.current,
        });
      } catch (e) {
        diag("offline-snapshot-failed", { msg: String((e && e.message) || e).slice(0, 80) });
      }
    }, 280);
  }

  function failMsg(err, fallbackEn, fallbackAr) {
    if (err instanceof SaveConflictError) {
      return apiErrorMessage(err, appIsAr);
    }
    const mapped = apiErrorMessage(err, appIsAr);
    if (mapped && err && err.message && err.message !== "save failed") return mapped;
    return appIsAr ? fallbackAr : fallbackEn;
  }

  const persistEntries = useCallback(async (entriesFn, logEntryFn, opts = {}) => {
    // A delete the person asked for on screen (delete-all confirmation,
    // multi-select) is marked here and carried by the op all the way to the
    // request, so the guards that protect against a self-computed diff delete
    // do not refuse it.
    const explicitDelete = !!(opts && opts.explicitDelete === true);
    const base = entriesRef.current;
    const optimistic = typeof entriesFn === "function" ? entriesFn(base) : entriesFn;
    setEntries(optimistic);
    entriesRef.current = optimistic;
    if (logEntryFn) {
      const le = typeof logEntryFn === "function" ? logEntryFn(base) : logEntryFn;
      if (le) {
        const nl = capLogs([...logsRef.current, le]);
        setLogs(nl);
        logsRef.current = nl;
      }
    }
    snapshotLocalNow();
    // Durable record of the word change itself, so a word added or edited
    // offline survives a reload and lands when the network returns.
    // Ids this change removed, kept so the flush below does not have to
    // rediscover them. It cannot: by the time it runs, the live list is already
    // the optimistic one, so diffing there sees nothing removed and a delete-all
    // never reached the server.
    let removedIds = [];
    // The words behind those ids. A delete is about the words: if a restore
    // changed their ids on the server, the ids alone delete nothing.
    let removedKeys = [];
    try {
      // Compare against the list as it was before this change. entriesRef has
      // already been updated above, so reading it here gave an empty diff and
      // the word was never recorded.
      if (Array.isArray(optimistic)) {
        const { added, updated, removed } = diffEntries(base || [], optimistic);
        removedIds = removed;
        if (explicitDelete && removed.length) {
          const gone = new Set(removed.map(String));
          removedKeys = (base || [])
            .filter((e) => e && e.id != null && gone.has(String(e.id)))
            .map((e) => rowIdentity(e));
        }
        if (added.length || updated.length || removed.length) {
          enqueueEntryOps({
            upserts: [...added, ...updated],
            removes: removed,
            explicitDelete,
            identityKeys: removedKeys,
          });
          markPendingCloudSync();
          // The queue is capped. Progress records are dropped first, but a
          // word write can still be lost when entry records alone overflow it,
          // and losing one silently is data loss: say it out loud.
          const dropped = readDroppedEntries();
          if (dropped > 0) {
            clearDroppedEntries();
            if (typeof showToast === "function") {
              showToast(
                appIsAr
                  ? `الطابور الأوفلاين امتلأ: ${dropped} تغيير كلمة قديم اتشال قبل ما يوصل للسيرفر.`
                  : `The offline queue was full: ${dropped} older word change${
                      dropped === 1 ? "" : "s"
                    } dropped before reaching the server.`
              );
            }
          }
        }
      }
    } catch (e) {
      // Queueing the durable op is what survives a reload; a silent failure
      // here means the edit only exists in this tab.
      diag("entry-op-queue-failed", { msg: String((e && e.message) || e).slice(0, 80) });
    }
    pendingEntryOpsRef.current.push({
      fn: entriesFn,
      logFn: logEntryFn || null,
      removes: removedIds,
      explicitDelete,
      identityKeys: removedKeys,
    });
    // UI already updated — flush in background so add/edit feels instant.
    const flushing = flushPendingEntries().catch((e) => {
      const msg = failMsg(e, "Couldn't save words — try again.", "تعذّر حفظ الكلمات — حاول تاني.");
      if (typeof showToast === "function") showToast(msg);
      setSaveError(msg);
    });
    // A delete the person confirmed is the one case where the answer has to be
    // known before the screen says "deleted": the words are gone from the list
    // already, and a message that claims success while the server still has
    // every one of them is worse than no message at all.
    if (explicitDelete) await flushing;
    return { ok: true };
  }, [appIsAr, showToast]);

  // Serialize optimistic account mutations so rapid studied toggles cannot
  // overwrite each other on accountsRef (last-write-wins was dropping words).
  const accountsMutateChainRef = useRef(Promise.resolve());

  const persistAccounts = useCallback(async (accountsFn, logEntryFn) => {
    const run = async () => {
      const base = accountsRef.current;
      const optimistic = typeof accountsFn === "function" ? accountsFn(base) : accountsFn;
      setAccounts(optimistic);
      accountsRef.current = optimistic;
      if (logEntryFn) {
        const le = typeof logEntryFn === "function" ? logEntryFn(base) : logEntryFn;
        if (le) {
          const nl = capLogs([...logsRef.current, le]);
          setLogs(nl);
          logsRef.current = nl;
        }
      }
      snapshotLocalNow();
      // Durable record first: this is what survives a reload or a crash, and
      // what the background resume drains. The in-memory op below is only the
      // fast path for the current tab.
      try {
        const mine = optimistic.find((a) => a && String(a.code) === String(accountCode));
        if (mine) {
          enqueueProgressOp(accountCode, mine);
          markPendingCloudSync();
        }
      } catch (e) {
        diag("progress-op-queue-failed", { msg: String((e && e.message) || e).slice(0, 80) });
      }
      pendingAccountOpsRef.current.push({ fn: accountsFn, logFn: logEntryFn || null });
    };
    // Chain local applies so rapid toggles compose correctly, then flush
    // in the background — study / un-study must feel instant on the UI.
    const chained = accountsMutateChainRef.current.then(run, run);
    accountsMutateChainRef.current = chained.catch(() => {});
    await chained;
    flushPendingAccounts().catch((e) => {
      const msg = failMsg(e, "Couldn't save account — try again.", "تعذّر حفظ الحساب — حاول تاني.");
      if (typeof showToast === "function") showToast(msg);
    });
    return { ok: true };
  }, [appIsAr, showToast]);

  const persistLogs = useCallback(async (next) => {
    setLogs(next);
    logsRef.current = next;
    return enqueueSave(async () => {
      let curVersion = recordVersionRef.current;
      for (let attempt = 0; attempt <= MAX_SAVE_RETRIES; attempt++) {
        try {
          const newVersion = await saveLogsOnly(next, curVersion);
          commitRecordVersion(newVersion);
          return;
        } catch (e) {
          if (e instanceof SaveConflictError && attempt < MAX_SAVE_RETRIES) {
            curVersion = e.fresh?.version || curVersion;
            commitRecordVersion(curVersion);
            await new Promise((r) => setTimeout(r, 50 * (attempt + 1)));
            continue;
          }
          if (e instanceof SaveConflictError && e.fresh) {
            if (Array.isArray(e.fresh.logs)) {
              setLogs(e.fresh.logs);
              logsRef.current = e.fresh.logs;
            }
            if (e.fresh.accounts) {
              setAccounts(e.fresh.accounts || []);
              accountsRef.current = e.fresh.accounts || [];
            }
            commitRecordVersion(e.fresh.version || 0);
          }
          return;
        }
      }
    });
  }, []);

  function logEvent(action, message, actorName, actorCode) {
    persistLogs(capLogs([...logs, makeLogEntry(action, message, actorName, actorCode)]));
  }

  const persistSiteBanner = useCallback(async (nextBanner) => {
    setSiteBanner(nextBanner);
    siteBannerRef.current = nextBanner;
    return enqueueSave(async () => {
      let curVersion = recordVersionRef.current;
      for (let attempt = 0; attempt <= MAX_SAVE_RETRIES; attempt++) {
        try {
          const newVersion = await patchSettings("site_banner", nextBanner, curVersion);
          commitRecordVersion(newVersion);
          saveOfflineCache({
            entries: entriesRef.current,
            accounts: accountsRef.current,
            logs: logsRef.current,
            siteBanner: nextBanner,
            examConfig: examConfigRef.current,
            academicUnits: academicUnitsRef.current,
          });
          return { ok: true };
        } catch (e) {
          if (e instanceof SaveConflictError && attempt < MAX_SAVE_RETRIES) {
            curVersion = e.fresh.version || 0;
            commitRecordVersion(curVersion);
            await new Promise((r) => setTimeout(r, 50 * (attempt + 1)));
            continue;
          }
          if (e instanceof SaveConflictError) handleSaveConflict(e);
          const msg = failMsg(e, "Couldn't save the announcement — try again.", "تعذّر حفظ الإعلان — حاول تاني.");
          if (typeof showToast === "function") showToast(msg);
          return { ok: false, error: msg };
        }
      }
      return { ok: false, error: appIsAr ? "تعذّر حفظ الإعلان — حاول تاني." : "Couldn't save the announcement — try again." };
    });
  }, [appIsAr, showToast]);

  const persistExamConfig = useCallback(async (nextCfg) => {
    const normalized = normalizeExamConfig(nextCfg);
    setExamConfig(normalized);
    examConfigRef.current = normalized;
    saveExamConfigCache(normalized);
    return enqueueSave(async () => {
      let curVersion = recordVersionRef.current;
      for (let attempt = 0; attempt <= MAX_SAVE_RETRIES; attempt++) {
        try {
          const newVersion = await patchSettings("exam_config", normalized, curVersion);
          commitRecordVersion(newVersion);
          saveOfflineCache({
            entries: entriesRef.current,
            accounts: accountsRef.current,
            logs: logsRef.current,
            siteBanner: siteBannerRef.current,
            examConfig: normalized,
            academicUnits: academicUnitsRef.current,
          });
          return { ok: true };
        } catch (e) {
          if (e instanceof SaveConflictError && attempt < MAX_SAVE_RETRIES) {
            curVersion = e.fresh.version || 0;
            commitRecordVersion(curVersion);
            await new Promise((r) => setTimeout(r, 50 * (attempt + 1)));
            continue;
          }
          if (e instanceof SaveConflictError) handleSaveConflict(e);
          const msg = failMsg(e, "Couldn't save exam settings — try again.", "تعذّر حفظ إعدادات الامتحان — حاول تاني.");
          if (typeof showToast === "function") showToast(msg);
          return { ok: false, error: msg };
        }
      }
      return { ok: false, error: appIsAr ? "تعذّر حفظ إعدادات الامتحان — حاول تاني." : "Couldn't save exam settings — try again." };
    });
  }, [appIsAr, showToast]);

  const persistAcademicUnits = useCallback(async (nextUnits) => {
    const normalized = normalizeAcademicUnits(nextUnits);
    setAcademicUnits(normalized);
    academicUnitsRef.current = normalized;
    saveAcademicUnitsCache(normalized);
    setActiveUnitId((cur) => {
      if (normalized.some((u) => u.id === cur)) return cur;
      return normalized[0]?.id || null;
    });
    return enqueueSave(async () => {
      let curVersion = recordVersionRef.current;
      for (let attempt = 0; attempt <= MAX_SAVE_RETRIES; attempt++) {
        try {
          const newVersion = await patchSettings("academic_units", normalized, curVersion);
          commitRecordVersion(newVersion);
          saveOfflineCache({
            entries: entriesRef.current,
            accounts: accountsRef.current,
            logs: logsRef.current,
            siteBanner: siteBannerRef.current,
            examConfig: examConfigRef.current,
            academicUnits: normalized,
          });
          return { ok: true };
        } catch (e) {
          if (e instanceof SaveConflictError && attempt < MAX_SAVE_RETRIES) {
            curVersion = e.fresh.version || 0;
            commitRecordVersion(curVersion);
            await new Promise((r) => setTimeout(r, 50 * (attempt + 1)));
            continue;
          }
          if (e instanceof SaveConflictError) handleSaveConflict(e);
          const msg = failMsg(e, "Couldn't save units — try again.", "تعذّر حفظ الوحدات — حاول تاني.");
          if (typeof showToast === "function") showToast(msg);
          return { ok: false, error: msg };
        }
      }
      return { ok: false, error: appIsAr ? "تعذّر حفظ الوحدات — حاول تاني." : "Couldn't save units — try again." };
    });
  }, [appIsAr, showToast]);

  function clearLogsExceptFirstSignIn() {
    persistLogs(logs.filter((entry) => entry.action === "first_sign_in"));
  }

  return {
    handleSaveConflict,
    getFlushCtx,
    flushPendingAccounts,
    flushPendingEntries,
    snapshotLocalNow,
    persistEntries,
    persistAccounts,
    persistLogs,
    logEvent,
    persistSiteBanner,
    persistExamConfig,
    persistAcademicUnits,
    clearLogsExceptFirstSignIn,
  };
}
