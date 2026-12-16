/**
 * How hard to retry a cloud write that did not land.
 *
 * Two different refusals used to share one policy: a version conflict (409,
 * the record moved under us) and the app's own write limiter (429, sixty
 * writes a minute per IP). The conflict loop retried ten times with a 50ms
 * linear wait, so a burst of marks or back-to-back quizzes spent the whole
 * minute's budget on retries in under a second; the limiter then refused the
 * legitimate write too, and the four-second failure backoff kept knocking on
 * it for the rest of the window. A burst starved itself.
 *
 * Now a conflict backs off exponentially and gives up quickly (it converges in
 * one or two tries once the fresh version is used), and a 429 is never retried
 * inside its own window.
 */

/** Attempts after the first for a version conflict. */
export const CONFLICT_ATTEMPTS = 4;

const CONFLICT_BASE_MS = 150;
const CONFLICT_CAP_MS = 1200;

/** Exponential backoff with jitter for attempt N (0-based). */
export function conflictDelayMs(attempt, random = Math.random) {
  const n = Math.max(0, Number(attempt) || 0);
  const base = Math.min(CONFLICT_CAP_MS, CONFLICT_BASE_MS * Math.pow(2, n));
  // Up to 25% jitter so two tabs retrying together do not line up again.
  return Math.round(base * (1 + random() * 0.25));
}

/**
 * Wait before the next flush after a failed write.
 *
 * A rate limit answer carries Retry-After (or a payload hint); respect it
 * instead of the ordinary four-second failure backoff, which would spend the
 * window knocking. Everything else keeps the short backoff.
 */
export function nextFlushDelayMs(error, fallbackMs = 4000) {
  const status = Number(error && (error.status || (error.payload && error.payload.status)));
  if (status === 429) {
    const header = Number(error && error.retryAfter);
    const payload = error && error.payload;
    const hinted = Number(payload && payload.retryAfter);
    const seconds = Number.isFinite(header) && header > 0
      ? header
      : Number.isFinite(hinted) && hinted > 0
        ? hinted
        : 60;
    // Never retry sooner than the window it named, and never wait absurdly long.
    return Math.min(180_000, Math.max(5_000, seconds * 1000));
  }
  return fallbackMs;
}
