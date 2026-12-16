/**
 * Say something when a write fails.
 *
 * The quiz-history bug hid a lost write behind a 200 for as long as the app
 * has existed, because the failure ended in an empty catch. Every data path
 * that can fail now reports here instead: a developer sees it in the console
 * with the reason, and anything listening for twotongues:saveerror can tell the
 * person their action did not land.
 *
 * Never throws: reporting a failure must not become a failure.
 */
export function reportFailure(scope, error, detail) {
  const reason = String((error && error.message) || error || "unknown");
  try {
    // eslint-disable-next-line no-console
    console.error(`[failure] ${scope}: ${reason}`, error, detail || "");
  } catch (_) {}
  try {
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("twotongues:saveerror", {
          detail: { scope, message: reason, ...(detail && typeof detail === "object" ? detail : {}) },
        })
      );
    }
  } catch (_) {}
}

export default reportFailure;
