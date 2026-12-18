/**
 * Is this page running the build the server is serving?
 *
 * The service worker navigates network-first and falls back to the cached shell
 * after a timeout, so a phone on a slow connection can sit on a previous build
 * with no sign of it: the old shell names the old chunks, and the quiet-moment
 * reload never fires while somebody keeps tapping. Comparing the bundle this
 * page actually runs with the one the server's index.html names is the one
 * check that catches it, and it costs one small fetch.
 */
const BUNDLE = /assets\/(index-[A-Za-z0-9_-]+\.js)/;

export function bundleFromHtml(html) {
  const m = String(html || "").match(BUNDLE);
  return m ? m[1] : "";
}

export function bundleFromDocument(doc) {
  const d = doc || (typeof document === "undefined" ? null : document);
  if (!d) return "";
  const scripts = Array.from(d.querySelectorAll("script[src]"));
  for (const s of scripts) {
    const m = String(s.getAttribute("src") || "").match(BUNDLE);
    if (m) return m[1];
  }
  return "";
}

/** The bundle the server is serving right now, or "" when it cannot be read. */
export async function serverBundle(fetchImpl) {
  const doFetch = fetchImpl || (typeof fetch === "function" ? fetch : null);
  if (!doFetch) return "";
  try {
    const res = await doFetch(`/index.html?_=${Date.now()}`, { cache: "no-store" });
    if (!res || !res.ok) return "";
    return bundleFromHtml(await res.text());
  } catch (_) {
    return "";
  }
}

/** True only when both names are known and they differ. */
export function isStaleBuild(running, served) {
  return Boolean(running && served && running !== served);
}
