/**
 * What a failed "who am I" fetch means.
 *
 * The boot path remembers an account in localStorage, so a browser can look
 * signed in while the server has no session for it: after a release that
 * requires server sessions, or once a cookie expires or is revoked. The two
 * cases have to stay apart.
 *
 *   "stale"   the server answered 401: there is no session for this browser,
 *             so the remembered identity is no longer real.
 *   "unknown" anything else, such as a network failure, a timeout, a 5xx or a
 *             parse error. The session may be perfectly fine, so nothing is
 *             cleared and nobody is signed out.
 *
 * Treating an unknown as stale would sign people out on every network hiccup,
 * which is the bug this guard exists to avoid.
 */
export const SESSION_OK = "ok";
export const SESSION_STALE = "stale";
export const SESSION_UNKNOWN = "unknown";

/**
 * @param {unknown} error the rejection from the account fetch, or null
 * @returns {"ok"|"stale"|"unknown"}
 */
export function sessionVerdict(error) {
  if (!error) return SESSION_OK;
  if (error && Number(error.status) === 401) return SESSION_STALE;
  if (error && error.code === "no_session") return SESSION_STALE;
  return SESSION_UNKNOWN;
}
