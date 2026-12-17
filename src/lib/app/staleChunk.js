/**
 * Recovering from a chunk that a new deploy deleted.
 *
 * After a build lands, a page still running the previous one asks for hashed
 * chunk files that no longer exist. Opening a lazy tool then fails to load.
 * The recovery is one reload — but the old guard allowed one reload per
 * session, so the second failure in the same tab had nothing left to try: the
 * lazy import returned a promise that never settled and the tool sat on a
 * blank paper-coloured screen with no error and no way out.
 *
 * So the guard is a short window instead of a session: a genuine reload loop
 * fires again within seconds and is refused, while a failure two minutes later
 * gets its own reload. When the window refuses, the caller is told, and it
 * shows an error with a retry rather than pretending to still be loading.
 */
import { beginRefreshLock } from "./refreshLock";

const KEY = "twoTongues.staleChunkReloadAt";
/** Long enough that a loop cannot hide inside it, short enough to be usable. */
export const STALE_CHUNK_WINDOW_MS = 30_000;
/** A page that has run this long is healthy; a later failure may reload again. */
export const HEALTHY_AFTER_MS = 15_000;

/** Pure decision, so the rule itself can be tested. */
export function shouldReloadForStaleChunk(now, lastReloadAt, windowMs = STALE_CHUNK_WINDOW_MS) {
  const last = Number(lastReloadAt);
  if (!Number.isFinite(last) || last <= 0) return true;
  return now - last >= windowMs;
}

function readLast() {
  try {
    return Number(sessionStorage.getItem(KEY) || 0);
  } catch (_) {
    return 0;
  }
}

/**
 * Reload once for a stale chunk. Returns true when a reload was started and
 * false when the window refused it, which is the caller's signal to surface an
 * error instead of waiting forever.
 */
export function recoverFromStaleChunk(now = Date.now()) {
  if (!shouldReloadForStaleChunk(now, readLast())) return false;
  try {
    sessionStorage.setItem(KEY, String(now));
  } catch (_) {}
  try {
    beginRefreshLock();
  } catch (_) {}
  try {
    window.location.reload();
  } catch (_) {
    return false;
  }
  return true;
}

/** Called once the app has been running happily for a while. */
export function markAppHealthy() {
  try {
    sessionStorage.removeItem(KEY);
  } catch (_) {}
}
