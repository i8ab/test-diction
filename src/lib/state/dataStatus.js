/**
 * One place that knows whether what is on screen is current.
 *
 * Two things were invisible to the user before this:
 *   - a load that fell back to the saved copy (the screen looked normal)
 *   - a write that had not reached the server yet (it looked already saved)
 *
 * Both now publish here, and DataStatusBar renders them. Nothing here talks to
 * the network; it only records what the load and save paths already know.
 */

import { diag } from "./diag";

const listeners = new Set();

const state = {
  // A fresh server read for both the account and the dictionary has not
  // happened since the last failure.
  staleAccount: false,
  staleEntries: false,
  // The dictionary was read from the server at least once since this page
  // booted. A delete must never run before this is true: without a real load,
  // the local list is not evidence that anything was deleted, and diffing
  // against the last synced copy would read as "all words removed".
  entriesLoaded: false,
  staleAt: 0,
  // Writes waiting for the server to confirm.
  pending: 0,
  pendingLabel: "",
  // The last failed write, with enough detail to tell a conflict from an outage.
  lastError: null,
};

let lastEmittedKey = "";
function emit() {
  // Skip no-op updates: a failing save emits on every retry, and each emit
  // re-renders the strip, which is enough to keep a broken tab busy forever.
  const key = JSON.stringify([
    state.staleAccount,
    state.staleEntries,
    state.pending,
    state.pendingLabel,
    state.lastError ? [state.lastError.status, state.lastError.scope, state.lastError.kind] : null,
  ]);
  if (key === lastEmittedKey) return;
  lastEmittedKey = key;
  // A fresh object each time: React bails out of a setState with the same
  // reference, so handing out the live object meant the bar never re-rendered.
  const snapshot = { ...state };
  for (const fn of listeners) {
    try {
      fn(snapshot);
    } catch (_) {}
  }
}

export function subscribe(fn) {
  listeners.add(fn);
  try {
    fn({ ...state });
  } catch (_) {}
  return () => listeners.delete(fn);
}

export function getDataStatus() {
  return state;
}

/** Has the dictionary been read from the server since this page booted? */
export function entriesEverLoaded() {
  return state.entriesLoaded === true;
}

/** A load path could not reach the server and is showing the saved copy. */
export function noteFetchFailure(kind, detail) {
  const key = kind === "account" ? "staleAccount" : "staleEntries";
  diag("status.fetchFail", { kind });
  state[key] = true;
  state.staleAt = Date.now();
  if (detail) state.lastError = { ...(detail || {}), kind, at: Date.now() };
  emit();
}

/**
 * The page booted from the saved copy.
 *
 * The screen is showing rows the server has not confirmed - on 2026-12-16 a
 * device displayed 53 words that no longer existed on the server, with no
 * notice at all. Being first on screen is fine; looking current is not, so the
 * strip says so until the first successful load clears it.
 */
export function noteCachedStart(kind = "entries") {
  const key = kind === "account" ? "staleAccount" : "staleEntries";
  if (state[key]) return;
  diag("status.cachedStart", { kind });
  state[key] = true;
  state.staleAt = Date.now();
  emit();
}

/** A load path got a fresh answer; that half of the screen is current again. */
export function noteFetchSuccess(kind) {
  const key = kind === "account" ? "staleAccount" : "staleEntries";
  if (kind === "entries") state.entriesLoaded = true;
  diag("status.fetchOk", { kind, wasStale: !!state[key] });
  if (!state[key]) return;
  state[key] = false;
  if (!state.staleAccount && !state.staleEntries) state.staleAt = 0;
  emit();
}

/** A write is queued (delta > 0) or has been confirmed (delta < 0). */
export function notePendingSave(delta, label) {
  state.pending = Math.max(0, state.pending + delta);
  if (delta > 0 && label) state.pendingLabel = label;
  if (state.pending === 0) state.pendingLabel = "";
  emit();
}

/**
 * A local write landed after one had failed: the device has room again, so the
 * notice about it is no longer true.
 */
export function noteLocalWriteOk() {
  if (state.lastError && state.lastError.kind === "local") {
    state.lastError = null;
    emit();
  }
}

/** A write failed. Kept until the next success so the bar can say what failed. */
export function noteSaveError(detail) {
  state.lastError = detail ? { ...detail, at: Date.now() } : null;
  emit();
}

export function clearSaveError() {
  if (!state.lastError) return;
  state.lastError = null;
  emit();
}
