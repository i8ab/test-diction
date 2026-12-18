/**
 * Coalesced flush of pending account/entry ops to the cloud record.
 * `ctx` holds the live refs + setters from App so behavior stays identical.
 */
import { planEntryFlush, planBulkDelete } from "./entryFlushPlan.js";
import { serverIdsMatchingWords } from "./deleteByIdentity";
import {
  SaveConflictError,
  saveAccountsOnly,
  patchAccountFields,
  patchEntry,
  patchEntriesBulk,
  deleteEntryRemote,
  deleteEntriesBulk,
  invalidateScopedCaches,
  fetchVersionOnly,
  fetchEntriesOnly,
} from "./cloudApi";
import {
  saveOfflineCache,
  clearPendingCloudSync,
  markPendingCloudSync,
  removePendingApproveCode,
  clearPendingApproveCodes,
  clearPendingRemoveCodes,
  PROGRESS_KEYS,
} from "./storage";
import { capLogs } from "./logs";
import { words } from "../utils/plural";
import { attachXpToAccounts } from "./xp";
import { attachTodosToAccounts } from "./todosSync";
import { attachBookOverlayToAccounts } from "./bookOverlay";
import { applyOps, MAX_SAVE_RETRIES } from "./cloudQueue";
import { CONFLICT_ATTEMPTS, conflictDelayMs, nextFlushDelayMs } from "./writeBackoff";
import { opsForCode, clearOps, entryOps, clearEntryOps } from "./opQueue";
import { GRANULAR_ENTRY_LIMIT, planEntriesDiff, isBookRowId } from "./partialSave";
import { notePendingSave, noteSaveError, clearSaveError, entriesEverLoaded } from "./dataStatus";

/** Skip extra version RTT when we fetched very recently (409 path still corrects). */
let _lastVersionFetchAt = 0;
const VERSION_FETCH_MIN_GAP_MS = 4000;

async function refreshVersionIfStale(curVersion, commitRecordVersion) {
  const now = Date.now();
  if (now - _lastVersionFetchAt < VERSION_FETCH_MIN_GAP_MS) {
    return curVersion;
  }
  try {
    const latest = await fetchVersionOnly({ fresh: true });
    _lastVersionFetchAt = Date.now();
    if (typeof latest === "number" && latest > curVersion) {
      if (typeof commitRecordVersion === "function") commitRecordVersion(latest);
      return latest;
    }
  } catch (_) {}
  return curVersion;
}

/** Build a progress-only patch for accountPatch (studied / favorites / SRS / xp). */
export function progressPatchFromAccount(account) {
  if (!account || typeof account !== "object") return null;
  const patch = {};
  let any = false;
  for (const k of PROGRESS_KEYS) {
    if (account[k] !== undefined) {
      patch[k] = account[k];
      any = true;
    }
  }
  // Send the lists as a replace, not as an append. The server unions
  // studied/favorites by default (progressMerge.js), which made removing a
  // mark impossible: it came back on the next load. The version check on this
  // request is what keeps a stale client from wiping real progress, so the
  // replace is safe only together with that check.
  if (Array.isArray(account.studied)) {
    patch.studied = account.studied.map(String);
    patch.studiedReplace = true;
    any = true;
  }
  if (Array.isArray(account.favorites)) {
    patch.favorites = account.favorites.map(String);
    patch.favoritesReplace = true;
    any = true;
  }
  return any ? patch : null;
}

// A background flush can lose a race at load (session still settling, a
// transient network blip) and succeed on the next attempt. Reporting the
// first failure as "Couldn't save" told the user their data was lost when it
// was not, so only a repeated failure is surfaced.
let flushFailStreak = 0;

/**
 * The last failed flush, kept so a support question ("it said it could not
 * save") has an answer: status, scope, request id and when. Never rendered on
 * its own - the banner only shows for a real outage.
 */
let lastFlushError = null;

/**
 * A failed batch re-queues its ops, and the optimistic setAccounts at the top
 * of the next batch re-triggers the save effect. With the network down that
 * becomes a tight loop and the renderer eventually dies. Back off instead.
 */
const FLUSH_BACKOFF_MS = 4000;
// A rate limit answer moves the next attempt past its window (see writeBackoff).
let _flushBackoffMs = FLUSH_BACKOFF_MS;
let _flushRetryTimer = null;
let _lastFlushFailedAt = 0;
export function getLastFlushError() {
  return lastFlushError;
}
function recordFlushError(e, scope) {
  const status = Number(e && e.status) || 0;
  const requestId =
    (e && e.requestId) ||
    (e && e.payload && e.payload.requestId) ||
    "";
  lastFlushError = {
    at: Date.now(),
    status,
    scope,
    requestId: String(requestId || ""),
    message: String((e && e.message) || e || ""),
  };
  return lastFlushError;
}
function reportFlushFailure(setSaveError, message) {
  flushFailStreak += 1;
  setSaveError(flushFailStreak >= 2 ? message : "");
}
function clearFlushFailure() {
  flushFailStreak = 0;
}

export function flushPendingAccounts(ctx) {
  const {
    enqueueSave,
    pendingAccountOpsRef,
    pendingRemoveCodesRef,
    pendingApprovedCodesRef,
    entriesRef,
    accountsRef,
    logsRef,
    siteBannerRef,
    recordVersionRef,
    commitRecordVersion,
    setAccounts,
    setLogs,
    setEntries,
    setSiteBanner,
    setSaveError,
    accountCode,
  } = ctx;

  return enqueueSave(async () => {
    if (Date.now() - _lastFlushFailedAt < _flushBackoffMs) {
      if (!_flushRetryTimer) {
        _flushRetryTimer = setTimeout(() => {
          _flushRetryTimer = null;
          try {
            flushPendingAccounts(ctx);
          } catch (_) {}
        }, _flushBackoffMs);
      }
      return;
    }
    let passes = 0;
    while (pendingAccountOpsRef.current.length > 0 && passes++ < 5) {
      const ops = pendingAccountOpsRef.current.slice();
      pendingAccountOpsRef.current = [];
      // The durable records this pass is responsible for. Anything queued while
      // the pass is in flight belongs to the next one, so capture by id now.
      let queuedIds = [];
      try {
        queuedIds = opsForCode(accountCode).map((o) => o.id);
      } catch (_) {}
      // Visible from the moment the user acts until the server confirms.
      notePendingSave(1, "your changes");

      let curEntries = entriesRef.current;
      let curAccounts = accountsRef.current;
      let curLogs = logsRef.current;
      let curBanner = siteBannerRef.current;
      let curVersion = recordVersionRef.current;
      // Snapshot the accounts as they were when this batch started. Concurrent
      // rapid studied toggles can race on accountsRef (last optimistic write
      // wins → only one word kept). We ALWAYS re-apply every op in `ops` onto
      // a base so marking word2 never drops word1.
      const batchBaseAccounts = curAccounts;

      // A conflict converges once the fresh version is used; ten attempts at
      // 50ms each only spent the write budget (see writeBackoff).
      for (let attempt = 0; attempt <= CONFLICT_ATTEMPTS; attempt++) {
        let nextLogs = curLogs;
        // Always compose from ops (absolute toggles are idempotent). Never save
        // a bare optimistic snapshot — that was why only the first studied word stuck.
        const baseForOps = attempt === 0 ? batchBaseAccounts : curAccounts;
        const applied = applyOps(baseForOps, ops, "accounts");
        let nextAccounts = applied.next;
        for (const le of applied.logsToAdd) nextLogs = capLogs([...nextLogs, le]);

        setAccounts(nextAccounts);
        accountsRef.current = nextAccounts;
        if (nextLogs !== curLogs) {
          setLogs(nextLogs);
          logsRef.current = nextLogs;
        }

        try {
          nextAccounts = attachXpToAccounts(nextAccounts, accountCode);
          nextAccounts = attachTodosToAccounts(nextAccounts, accountCode);
          nextAccounts = attachBookOverlayToAccounts(nextAccounts, accountCode);
          if (pendingRemoveCodesRef.current.size) {
            const drop = pendingRemoveCodesRef.current;
            nextAccounts = nextAccounts.filter((a) => a && a.code && !drop.has(String(a.code)));
          }
          if (pendingApprovedCodesRef.current.size) {
            const approved = pendingApprovedCodesRef.current;
            nextAccounts = nextAccounts.map((a) =>
              a && a.code && approved.has(String(a.code)) && a.status === "pending"
                ? { ...a, status: "active" }
                : a
            );
          }
          accountsRef.current = nextAccounts;
          setAccounts(nextAccounts);
          const removeCodes = [...pendingRemoveCodesRef.current];
          const approveCodes = [...pendingApprovedCodesRef.current];

          let newVersion = curVersion;
          // Prefer narrow accountPatch for the signed-in user's progress
          // (studied / favorites / SRS). Full saveAccountsOnly races with softSync
          // and other tabs → 409 after the first word; only the first mark stuck.
          const self =
            accountCode &&
            nextAccounts.find((a) => a && String(a.code) === String(accountCode));
          const progressPatch = self ? progressPatchFromAccount(self) : null;
          const useProgressPatch =
            !removeCodes.length &&
            !approveCodes.length &&
            accountCode &&
            progressPatch;

          // Refresh version only if stale — avoids +1 RTT on rapid study toggles.
          curVersion = await refreshVersionIfStale(curVersion, commitRecordVersion);

          if (useProgressPatch) {
            const result = await patchAccountFields(
              accountCode,
              progressPatch,
              curVersion
            );
            newVersion = result.version;
            // Merge server-confirmed account back, but NEVER let a shorter
            // studied/favorites list from the response wipe local marks.
            if (result.account) {
              nextAccounts = nextAccounts.map((a) => {
                if (!a || String(a.code) !== String(accountCode)) return a;
                const remote = result.account;
                // The patch we just sent replaced these lists on the server, so
                // the local list IS the confirmed state. Unioning the response
                // back in is what made an un-marked word reappear.
                const studied = Array.isArray(a.studied)
                  ? a.studied.map(String)
                  : (Array.isArray(remote.studied) ? remote.studied.map(String) : []);
                const favorites = Array.isArray(a.favorites)
                  ? a.favorites.map(String)
                  : (Array.isArray(remote.favorites) ? remote.favorites.map(String) : []);
                return {
                  ...a,
                  ...remote,
                  studied,
                  favorites,
                  studiedAt: { ...(remote.studiedAt || {}), ...(a.studiedAt || {}) },
                };
              });
              accountsRef.current = nextAccounts;
              setAccounts(nextAccounts);
            }
          } else {
            // Admin approve/remove or bulk profile path
            newVersion = await saveAccountsOnly(
              {
                accounts: nextAccounts,
                ...(removeCodes.length ? { removeAccountCodes: removeCodes } : {}),
                ...(approveCodes.length ? { approveAccountCodes: approveCodes } : {}),
              },
              curVersion
            );
          }
          commitRecordVersion(newVersion);
          if (approveCodes.length) {
            for (const a of nextAccounts) {
              if (a && a.code && pendingApprovedCodesRef.current.has(String(a.code)) && a.status === "active") {
                pendingApprovedCodesRef.current.delete(String(a.code));
                removePendingApproveCode(a.code);
              }
            }
          }
          saveOfflineCache({ entries: curEntries, accounts: nextAccounts, logs: nextLogs, siteBanner: curBanner });
          clearPendingCloudSync();
          // The server has this work: drop the durable records it covers.
          try { clearOps(queuedIds); } catch (_) {}
          clearFlushFailure();
          _flushBackoffMs = FLUSH_BACKOFF_MS;
          clearSaveError();
          notePendingSave(-1);
          setSaveError("");
          break;
        } catch (e) {
          if (e instanceof SaveConflictError && attempt < CONFLICT_ATTEMPTS) {
            // Prefer server accounts (full rows from conflict payload) then
            // re-apply our account ops on the next loop iteration.
            curEntries = e.fresh.entries || curEntries;
            curAccounts = Array.isArray(e.fresh.accounts) ? e.fresh.accounts : curAccounts;
            curLogs = e.fresh.logs || curLogs;
            if (e.fresh.siteBanner !== undefined) curBanner = e.fresh.siteBanner || null;
            curVersion = e.fresh.version || 0;
            // A conflict means our expectedVersion was stale. Force the next
            // attempt to re-read it instead of trusting the 4s cache, or the
            // retry loop keeps sending the same stale number and burns all
            // ten attempts on 409s.
            _lastVersionFetchAt = 0;
            if (e.fresh.entries) entriesRef.current = curEntries;
            accountsRef.current = curAccounts;
            logsRef.current = curLogs;
            siteBannerRef.current = curBanner;
            commitRecordVersion(curVersion);
            await new Promise((r) => setTimeout(r, conflictDelayMs(attempt)));
            continue;
          }
          if (e instanceof SaveConflictError && e.fresh) {
            // CRITICAL (accounts path): re-apply pending *account* ops on top of
            // the latest server accounts so studied/favorites/SRS are never
            // silently discarded after a version conflict.
            // (Previously this block wrongly treated ops as entry ops and
            // re-queued them on pendingEntryOpsRef — that dropped studied.)
            let baseAccounts = Array.isArray(e.fresh.accounts)
              ? e.fresh.accounts
              : accountsRef.current || [];
            let mergedAccounts = baseAccounts;
            let mergedLogs = curLogs;
            try {
              const reapplied = applyOps(baseAccounts, ops, "accounts");
              mergedAccounts = reapplied.next;
              for (const le of reapplied.logsToAdd) {
                mergedLogs = capLogs([...mergedLogs, le]);
              }
            } catch (_) {}
            if (pendingRemoveCodesRef.current.size) {
              const drop = pendingRemoveCodesRef.current;
              mergedAccounts = mergedAccounts.filter(
                (a) => a && a.code && !drop.has(String(a.code))
              );
            }
            if (pendingApprovedCodesRef.current.size) {
              const approved = pendingApprovedCodesRef.current;
              mergedAccounts = mergedAccounts.map((a) =>
                a && a.code && approved.has(String(a.code)) && a.status === "pending"
                  ? { ...a, status: "active" }
                  : a
              );
            }
            try {
              mergedAccounts = attachXpToAccounts(mergedAccounts, accountCode);
              mergedAccounts = attachTodosToAccounts(mergedAccounts, accountCode);
              mergedAccounts = attachBookOverlayToAccounts(mergedAccounts, accountCode);
            } catch (_) {}
            setAccounts(mergedAccounts);
            accountsRef.current = mergedAccounts;
            if (mergedLogs !== curLogs) {
              setLogs(mergedLogs);
              logsRef.current = mergedLogs;
            }
            if (e.fresh.siteBanner !== undefined) setSiteBanner(e.fresh.siteBanner || null);
            commitRecordVersion(e.fresh.version || 0);
            // Re-queue account ops so a later flush still pushes to the server.
            if (ops.length) {
              pendingAccountOpsRef.current = [...ops, ...pendingAccountOpsRef.current];
            }
            markPendingCloudSync();
            // A conflict that the client is already resolving is not news the
            // person can act on. "Save conflict" reads as loss to someone who
            // cannot tell it apart from a real one, so the retrying state says
            // only that it is retrying. The state that does not resolve has its
            // own words below.
            setSaveError("Saving again…");
            try {
              saveOfflineCache({
                entries: entriesRef.current,
                accounts: mergedAccounts,
                logs: logsRef.current,
                siteBanner:
                  e.fresh.siteBanner !== undefined ? e.fresh.siteBanner : curBanner,
                version: e.fresh.version || 0,
              });
            } catch (_) {}
          } else if (String(e && e.message) === "unauthorized") {
            setSaveError("Session expired — sign out and sign in again.");
          } else if (
            e &&
            e.status === 403 &&
            (pendingRemoveCodesRef.current.size || pendingApprovedCodesRef.current.size)
          ) {
            // Forbidden while approving/removing accounts: the signed-in actor
            // is not staff (or was demoted/blocked). These codes can NEVER
            // succeed for this actor — retrying forever just spams 403s.
            // Drop them (locally + persisted) so the queue can't loop, but
            // keep any non-approve/remove ops queued for retry.
            pendingRemoveCodesRef.current = new Set();
            pendingApprovedCodesRef.current = new Set();
            try {
              clearPendingRemoveCodes();
              clearPendingApproveCodes();
            } catch (_) {}
            if (ops.length) {
              pendingAccountOpsRef.current = [...ops, ...pendingAccountOpsRef.current];
            }
            setSaveError(
              (e.payload && e.payload.message) ||
                "Admin or teacher required to approve or remove accounts."
            );
          } else {
            // Keep optimistic local data (including studied) — do not wipe progress.
            try {
              saveOfflineCache({
                entries: entriesRef.current,
                accounts: accountsRef.current,
                logs: logsRef.current,
                siteBanner: siteBannerRef.current,
                version: recordVersionRef.current,
              });
              markPendingCloudSync();
            } catch (_) {}
            // Re-queue *account* ops (not entry ops) for the next successful flush.
            if (ops.length) {
              pendingAccountOpsRef.current = [...ops, ...pendingAccountOpsRef.current];
            }
            const failure = recordFlushError(e, "accounts");
            // A rate limit names its own window: waiting four seconds and
            // knocking again is what kept a burst starved for the rest of it.
            _flushBackoffMs = nextFlushDelayMs(e, FLUSH_BACKOFF_MS);
            _lastFlushFailedAt = Date.now();
            // A 404 means the server does not know this account at all. Retrying
            // it ten times is what hid a silent data-loss bug; stop and say so.
            if (failure.status === 404) {
              pendingAccountOpsRef.current = [];
              notePendingSave(-1);
              noteSaveError(failure);
              setSaveError(
                "This change could not be saved: the server does not recognise the account. Sign out and back in."
              );
              break;
            }
            notePendingSave(-1);
            noteSaveError(failure);
            // A rejected write (4xx) is not an outage: the queue keeps the work
            // and retries, so do not tell the user their connection is down.
            const isOutage = !failure.status || failure.status >= 500;
            reportFlushFailure(
              setSaveError,
              isOutage
                ? "Couldn't reach the server. Your changes are saved on this device and it will keep trying."
                : ""
            );
            // One attempt per pass. Retrying a dead network ten times in a row
            // re-renders the app ten times for nothing and was enough to take
            // the tab down; the backoff timer owns the retry cadence.
            break;
            try {
              // eslint-disable-next-line no-console
              console.warn("flush failed", failure);
            } catch (_) {}
          }
          break;
        }
      }
      // A pass that ends with the queue still full means the write failed and the
      // ops were put back for the next attempt. Stop here: the backoff timer owns
      // the retry cadence, and a tight retry loop is what took the tab down.
      if (pendingAccountOpsRef.current.length > 0) break;
    }
  });
}

export function flushPendingEntries(ctx) {
  const {
    enqueueSave,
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
    setEntries,
    setAccounts,
    setLogs,
    setSiteBanner,
    setSaveError,
    lastSyncedEntriesRef,
  } = ctx;

  return enqueueSave(async () => {
    let passes = 0;
    while (pendingEntryOpsRef.current.length > 0 && passes++ < 5) {
      const ops = pendingEntryOpsRef.current.slice();
      pendingEntryOpsRef.current = [];
      // Durable word records this pass is responsible for.
      let queuedEntryIds = [];
      try {
        queuedEntryIds = entryOps().map((o) => o.id);
      } catch (_) {}

      let curEntries = entriesRef.current;
      let curAccounts = accountsRef.current;
      let curLogs = logsRef.current;
      let curBanner = siteBannerRef.current;
      let curExam = examConfigRef?.current || null;
      let curUnits = academicUnitsRef?.current || null;
      let curVersion = recordVersionRef.current;
      let useOptimisticSnapshot = true;
      // Baseline for granular diff (last successful cloud sync)
      let syncBase =
        lastSyncedEntriesRef?.current && Array.isArray(lastSyncedEntriesRef.current)
          ? lastSyncedEntriesRef.current
          : null;

      for (let attempt = 0; attempt <= MAX_SAVE_RETRIES; attempt++) {
        let nextEntries;
        let nextLogs = curLogs;
        if (useOptimisticSnapshot && attempt === 0) {
          nextEntries = curEntries;
        } else {
          const applied = applyOps(curEntries, ops, "entries");
          nextEntries = applied.next;
          nextLogs = curLogs;
          for (const le of applied.logsToAdd) nextLogs = capLogs([...nextLogs, le]);
        }

        setEntries(nextEntries);
        entriesRef.current = nextEntries;
        if (nextLogs !== curLogs) {
          setLogs(nextLogs);
          logsRef.current = nextLogs;
        }

        try {
          const baseForDiff = syncBase || curEntries;
          // The Baccalaureate section's words are fixed content that ships with
          // the app, so they are never written to his account: what he changes
          // travels in the overlay instead.
          const diffed = planEntriesDiff({ base: baseForDiff, next: nextEntries });
          const added = diffed.added;
          const updated = diffed.updated;
          // A delete removes words from the live list before this flush runs, so
          // the diff above can come back empty even though the person just
          // deleted everything. The ids each queued op carried are the truth.
          const fromOps = ops.reduce((acc, o) => acc.concat(o && o.removes ? o.removes : []), []);
          const removed = Array.from(new Set(diffed.removed.concat(fromOps.map(String))));
          const changeCount = added.length + updated.length + removed.length;

          let newVersion = curVersion;
          if (changeCount > 0) {
            // Deletes go FIRST. A word that was removed must not be sent back
            // in the same pass: the upsert would recreate it, and then the
            // delete would have to chase it again. This is also the order a
            // resumed queue replays in, so a delete always wins over an add
            // for the same id that was queued earlier.
            const plan = planEntryFlush({ added, updated, removed });
            const removedSet = new Set(plan.removed);
            // A big delete only runs on a dictionary this session actually
            // read. After a cold boot or a load that fell back to the saved
            // copy, the diff against the last synced list reads as "every word
            // removed", and sending that is how one bad load empties the shared
            // dictionary in a single request. Small deletes are exempt: a
            // person removing a few words must not be told to reload first.
            // Ids that came from a delete the person asked for (the delete-all
            // confirmation, a multi-select delete) are marked by the op that
            // carried them. They go whole, with no cap and no load requirement.
            // Everything else in `plan.removed` is the diff this client worked
            // out by itself, and keeps both guards.
            const explicitIds = new Set();
            const explicitIdentityKeys = new Set();
            for (const o of ops) {
              if (o && o.explicitDelete) {
                for (const id of o.removes || []) explicitIds.add(String(id));
                for (const k of o.identityKeys || []) {
                  if (k != null && k !== "") explicitIdentityKeys.add(String(k));
                }
              }
            }
            // A book row is never one of his words, so removing one can never
            // lose his data: it needs neither the load guard nor the size cap.
            // Without this the cleanup of the leftovers an older build put on
            // the server could never land, and the bar said "no response" on
            // every refresh.
            const explicitRemoveIds = plan.removed.filter(
              (id) => explicitIds.has(String(id)) || isBookRowId(id)
            );
            const diffedRemoveIds = plan.removed.filter((id) => !explicitIds.has(String(id)));
            const explicitPlan = planBulkDelete({
              loaded: true,
              ids: explicitRemoveIds,
              explicit: true,
            });
            const deletePlan = planBulkDelete({
              loaded: entriesEverLoaded(),
              ids: diffedRemoveIds,
            });
            if (deletePlan.refused) {
              noteSaveError({
                scope: "entries",
                kind: deletePlan.refused,
                status: 0,
                message:
                  deletePlan.refused === "over-cap"
                    ? "Too many words to delete in one go — nothing was deleted."
                    : "The dictionary was not loaded from the server, so nothing was deleted.",
              });
            }
            const deleteIds = [...explicitPlan.ids, ...deletePlan.ids];
            if (deleteIds.length) {
              // One request for the whole removal list. Deleting one by one was
              // a round trip per word, so a delete-all took tens of seconds and
              // a refresh part way through left the rest on the server. The
              // request is marked explicit when any of it came from the person:
              // the diff half has already been capped above, so nothing reaches
              // the server unbounded except the delete they confirmed.
              // The server refuses more than 500 ids in one request, and the
              // thousand-row cleanup of an older build's book copies is exactly
              // the delete most likely to time out. Pages of 200 with a small
              // gap, so it finishes instead of half-finishing.
              const DELETE_PAGE = 200;
              let del = { version: newVersion, missing: [], refusedNotMine: [] };
              for (let i = 0; i < deleteIds.length; i += DELETE_PAGE) {
                const page = deleteIds.slice(i, i + DELETE_PAGE);
                const one = await deleteEntriesBulk(page, del.version, {
                  explicit: explicitPlan.ids.length > 0 || page.some(isBookRowId),
                });
                del = {
                  ...one,
                  version: one.version,
                  missing: [...del.missing, ...(one.missing || [])],
                  refusedNotMine: [...del.refusedNotMine, ...(one.refusedNotMine || [])],
                };
                if (i + DELETE_PAGE < deleteIds.length) {
                  await new Promise((r) => setTimeout(r, 250));
                }
              }
              newVersion = del.version;
              // The person deleted words, not ids. A restore gives a row a new
              // id, so a phone that has not loaded since names the old one: the
              // server answers "missing", the words stay, and the next load
              // puts them back on screen. When an id that was just removed is
              // not on the server, delete the same word, meaning and section
              // under whichever id the server does have.
              if (explicitIdentityKeys.size) {
                const goneIds = [
                  ...(Array.isArray(del.missing) ? del.missing : []),
                  ...(Array.isArray(del.refusedNotMine) ? del.refusedNotMine : []),
                ].map(String);
                if (goneIds.length) {
                  const extra = await serverIdsMatchingWords([...explicitIdentityKeys], {
                    exclude: [...deleteIds.map(String), ...goneIds],
                  }).catch(() => []);
                  if (extra.length) {
                    del = await deleteEntriesBulk(extra, newVersion, { explicit: true });
                    newVersion = del.version;
                  }
                }
              }
              // The server names what it did not remove. That is two different
              // things and they must not be treated the same:
              //   - a row that is still there (another account's word, or a
              //     delete that did not land) has to go back on screen;
              //   - an id the server no longer has is already deleted, which is
              //     what the person asked for. A device still holding a word
              //     from before a restore deletes exactly that: an id that is
              //     gone. Counting it as a failure put the word back and said
              //     "Delete didn't go through", which is how a delete came to
              //     look broken while the row it named did not exist at all.
              const missingIds = (Array.isArray(del.missing) ? del.missing : []).map(String);
              const notMineIds = (Array.isArray(del.refusedNotMine) ? del.refusedNotMine : []).map(String);
              const reported = [...missingIds, ...notMineIds];
              if (reported.length) {
                let serverEntries = null;
                try {
                  serverEntries = await fetchEntriesOnly({ fresh: true, fields: "full" });
                } catch (_) {}
                const onServer = Array.isArray(serverEntries)
                  ? new Set(serverEntries.map((e) => String(e && e.id)))
                  : null;
                // A row the server says it does not have is gone: that is the
                // delete already done, not a failure, and no second read is
                // needed to believe it. A failed read therefore keeps only the
                // rows the server refused to remove - the ones it named itself.
                // Treating a "missing" answer as "still there" is what put a
                // thousand book rows back and raised the bar again whenever the
                // whole-dictionary read was slow.
                const stillOnServer = onServer
                  ? reported.filter((id) => onServer.has(String(id)))
                  : notMineIds;
                if (stillOnServer.length) {
                  // The screen must not claim a delete the server did not do.
                  // Put the surviving words back and say so plainly, instead of
                  // showing an empty list that refills on the next refresh.
                  const stillThere = new Set(stillOnServer.map(String));
                  if (Array.isArray(serverEntries) && serverEntries.length) {
                    const localKept = (nextEntries || []).filter(
                      (e) => !stillThere.has(String(e && e.id))
                    );
                    const have = new Set(localKept.map((e) => String(e && e.id)));
                    const restored = [
                      ...localKept,
                      ...serverEntries.filter(
                        (e) => stillThere.has(String(e && e.id)) && !have.has(String(e && e.id))
                      ),
                    ];
                    setEntries(restored);
                    entriesRef.current = restored;
                  }
                  setSaveError(
                    `Delete didn't go through — ${words(stillOnServer.length)} are still on the server and are back in the list.`
                  );
                  throw new Error("delete_incomplete");
                }
              }
            }

            // Never re-send a word this pass just deleted, and never re-send
            // one that is gone on the server (the server refuses those with
            // skipped: "deleted").
            const upserts = plan.upserts;
            const refusedIds = [];
            if (upserts.length <= GRANULAR_ENTRY_LIMIT) {
              for (const e of upserts) {
                const res = await patchEntry(e, newVersion);
                newVersion = res.version;
                if (res.skipped === "deleted") refusedIds.push(String(e.id));
              }
            } else {
              const BULK_PAGE_SIZE = 100;
              for (let i = 0; i < upserts.length; i += BULK_PAGE_SIZE) {
                const page = upserts.slice(i, i + BULK_PAGE_SIZE);
                const bulk = await patchEntriesBulk(page, newVersion);
                newVersion = bulk.version;
                // Words the server refused (deleted elsewhere) must leave this
                // device too, or the list promises a save that will never
                // happen.
                for (const id of bulk.skipped) refusedIds.push(String(id));
                // Small pacing gap between pages so a big import (e.g. 500
                // words = 5 pages) can't blow through the server's
                // write-rate limit the way one-request-per-word used to.
                if (i + BULK_PAGE_SIZE < upserts.length) {
                  await new Promise((r) => setTimeout(r, 250));
                }
              }
            }
            if (refusedIds.length) {
              // These words were deleted elsewhere. The server refused them, so
              // drop them here instead of retrying: this device was holding a
              // stale copy, and showing them would promise a save that will
              // never happen.
              const gone = new Set(refusedIds);
              const kept = (nextEntries || []).filter((e) => !gone.has(String(e && e.id)));
              setEntries(kept);
              entriesRef.current = kept;
              nextEntries = kept;
            }
          }
          // changeCount === 0: nothing to push

          commitRecordVersion(newVersion);
          // The server has these words: drop the durable records covering them.
          try { clearEntryOps(queuedEntryIds); } catch (_) {}
          if (lastSyncedEntriesRef) {
            lastSyncedEntriesRef.current = nextEntries;
          }
          saveOfflineCache({
            entries: nextEntries,
            accounts: curAccounts,
            logs: nextLogs,
            siteBanner: curBanner,
            examConfig: curExam,
            academicUnits: curUnits,
          });
          clearPendingCloudSync();
          clearFlushFailure();
          setSaveError("");
          // The write landed: drop every cached read so the next screen shows
          // what the server now holds instead of the list from before the save.
          try { invalidateScopedCaches(); } catch (_) {}
          break;
        } catch (e) {
          if (e instanceof SaveConflictError && attempt < MAX_SAVE_RETRIES) {
            // Never fall back to [] — scoped entry conflicts may omit entries.
            curEntries = Array.isArray(e.fresh.entries) ? e.fresh.entries : curEntries;
            curAccounts = Array.isArray(e.fresh.accounts) ? e.fresh.accounts : curAccounts;
            curLogs = Array.isArray(e.fresh.logs) ? e.fresh.logs : curLogs;
            if (e.fresh.siteBanner !== undefined) curBanner = e.fresh.siteBanner || null;
            curVersion = e.fresh.version || 0;
            entriesRef.current = curEntries;
            accountsRef.current = curAccounts;
            logsRef.current = curLogs;
            siteBannerRef.current = curBanner;
            if (lastSyncedEntriesRef) lastSyncedEntriesRef.current = curEntries;
            syncBase = curEntries;
            commitRecordVersion(curVersion);
            useOptimisticSnapshot = false;
            await new Promise((r) => setTimeout(r, 50 * (attempt + 1)));
            continue;
          }
          if (e instanceof SaveConflictError && e.fresh) {
            // CRITICAL: re-apply local ops on top of server state so deletes
            // (and other pending mutations) are not wiped by a conflict.
            // Prefer server entries when present; otherwise keep local and re-apply ops.
            let mergedEntries = Array.isArray(e.fresh.entries) ? e.fresh.entries : (entriesRef.current || []);
            try {
              const reapplied = applyOps(mergedEntries, ops, "entries");
              mergedEntries = reapplied.next;
            } catch (_) {}
            setEntries(mergedEntries);
            entriesRef.current = mergedEntries;
            // Keep ops queued so the next flush can still push to the server.
            if (ops.length) {
              pendingEntryOpsRef.current = [...ops, ...pendingEntryOpsRef.current];
            }
            let freshAccounts = e.fresh.accounts || [];
            if (pendingRemoveCodesRef.current.size) {
              const drop = pendingRemoveCodesRef.current;
              freshAccounts = freshAccounts.filter((a) => a && a.code && !drop.has(String(a.code)));
            }
            if (pendingApprovedCodesRef.current.size) {
              const approved = pendingApprovedCodesRef.current;
              freshAccounts = freshAccounts.map((a) =>
                a && a.code && approved.has(String(a.code)) && a.status === "pending"
                  ? { ...a, status: "active" }
                  : a
              );
            }
            setAccounts(freshAccounts);
            setLogs(e.fresh.logs || []);
            if (e.fresh.siteBanner !== undefined) setSiteBanner(e.fresh.siteBanner || null);
            accountsRef.current = freshAccounts;
            logsRef.current = e.fresh.logs || [];
            commitRecordVersion(e.fresh.version || 0);
            // Persist the merged (post-delete) snapshot locally so reload
            // does not resurrect words that the user already removed.
            try {
              saveOfflineCache({
                entries: mergedEntries,
                accounts: freshAccounts,
                logs: e.fresh.logs || [],
                siteBanner: e.fresh.siteBanner !== undefined ? e.fresh.siteBanner : curBanner,
                examConfig: curExam,
                academicUnits: curUnits,
              });
            } catch (_) {}
            setSaveError("Couldn't finish sync — will retry. Local deletes were kept.");
          } else if (String(e && e.message) === "unauthorized") {
            setSaveError("Session expired — sign out and sign in again.");
          } else {
            reportFlushFailure(
              setSaveError,
              "Couldn't save — check your connection and try again."
            );
          }
          break;
        }
      }
      // A pass that ends with the queue still full means the write failed and the
      // ops were put back for the next attempt. Stop here: the backoff timer owns
      // the retry cadence, and a tight retry loop is what took the tab down.
      if (pendingEntryOpsRef.current.length > 0) break;
    }
  });
}
