/**
 * Server-side equivalent of reportFailure: a swallowed error on a write path
 * used to look like success to the caller. Log it with enough context to find
 * the request again, and never throw from here.
 */
export function logFailure(scope, error, detail) {
  const reason = String((error && error.message) || error || "unknown");
  try {
    // eslint-disable-next-line no-console
    console.error(`[server-failure] ${scope}: ${reason}`, error, detail || "");
  } catch (_) {}
}

export default logFailure;
