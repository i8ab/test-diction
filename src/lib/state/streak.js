/**
 * The streak counts days he studied — and a day at the timer is a day studied.
 *
 * It used to read one source, the map of word-study timestamps, so a session
 * finished on the timer credited its minutes everywhere except the streak: the
 * day showed fifty minutes of focus and a streak of zero. Both records are his
 * own work, so one rule reads both, in one place, and every surface asks this
 * function instead of comparing the two itself.
 *
 * The timer's daily aggregate (`twoTongues.timerDayStats`) is the record that
 * survives past the 24-hour session log, so that is the one consulted.
 */
import { computeStreak } from "../utils/quizHelpers";
import { loadTimerDayStats } from "./goals";

/** dayKey is unpadded and 0-based ("2026-11-17" is 17 Dec 2026). */
function msForDayKey(key) {
  const m = /^(\d+)-(\d+)-(\d+)$/.exec(String(key || ""));
  if (!m) return null;
  // Noon, so a DST change at midnight cannot move the day.
  const t = new Date(Number(m[1]), Number(m[2]), Number(m[3]), 12, 0, 0, 0).getTime();
  return Number.isFinite(t) ? t : null;
}

/** Days that only have timer minutes on them, shaped like `studiedAt`. */
export function timerStudyDays() {
  const out = {};
  let stats = {};
  try {
    stats = loadTimerDayStats() || {};
  } catch (_) {
    return out;
  }
  for (const key of Object.keys(stats)) {
    const row = stats[key];
    const minutes = row && typeof row === "object" ? Number(row.minutes) : Number(row);
    if (!(minutes > 0)) continue;
    const t = msForDayKey(key);
    if (t != null) out[`timer:${key}`] = t;
  }
  return out;
}

/**
 * The streak for this device's study record: words studied, plus days that
 * only the timer recorded. `studiedAt` wins where both exist, and both are the
 * same day to the counter.
 */
export function computeStudyStreak(studiedAt, nowMs = Date.now()) {
  return computeStreak({ ...timerStudyDays(), ...(studiedAt || {}) }, nowMs);
}
