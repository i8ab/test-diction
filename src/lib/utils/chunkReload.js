/**
 * A tab left open across a deploy keeps asking for the old build's lazy chunks,
 * and those files are gone: the panel it tried to open sits on "Opening
 * settings…" forever because the failed import never resolves. Vite raises
 * "vite:preloadError" for exactly that case.
 *
 * Reload once, and only once inside a window. If the reload lands on a build
 * that is still missing the chunk, or the network is down, a second failure
 * must not spin the page in a loop — the error is left to surface instead.
 */
const KEY = "twoTongues.chunkReloadAt";
export const RELOAD_WINDOW_MS = 20000;

export function shouldReload(lastReloadAt, now, windowMs = RELOAD_WINDOW_MS) {
  if (lastReloadAt === null || lastReloadAt === undefined || lastReloadAt === "") return true;
  const last = Number(lastReloadAt);
  if (!Number.isFinite(last)) return true;
  return now - last > windowMs;
}

export function installChunkReloadGuard(win) {
  const w = win || (typeof window !== "undefined" ? window : null);
  if (!w || typeof w.addEventListener !== "function") return () => {};
  function onPreloadError(event) {
    let last = null;
    try { last = w.sessionStorage.getItem(KEY); } catch (_) {}
    if (!shouldReload(last, Date.now())) return;
    try { w.sessionStorage.setItem(KEY, String(Date.now())); } catch (_) {}
    if (event && typeof event.preventDefault === "function") event.preventDefault();
    try { w.location.reload(); } catch (_) {}
  }
  w.addEventListener("vite:preloadError", onPreloadError);
  return () => w.removeEventListener("vite:preloadError", onPreloadError);
}
