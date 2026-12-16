/**
 * Task-timer helpers.
 *
 * A task's "working" clock only runs while the page is open: a task left on
 * Working and then closed used to keep counting, so coming back the next day
 * credited a night of study that never happened. These helpers close a stale
 * run at the last moment the page was known to be open, and turn a stored
 * date into something a person reads.
 */

/** Close any run that survived a closed page, crediting only up to `lastSeen`. */
export function closeStaleRunning(list, { lastSeen = 0, now = Date.now() } = {}) {
  if (!Array.isArray(list)) return { list: [], changed: false };
  let changed = false;
  const out = list.map((t) => {
    if (!t || !t.activeSince) return t;
    const start = Number(t.activeSince) || 0;
    const seen = Number(lastSeen) || 0;
    const stop = Math.max(start, Math.min(Number(now) || start, seen || start));
    changed = true;
    return {
      ...t,
      activeSince: null,
      workedMs: (Number(t.workedMs) || 0) + Math.max(0, stop - start),
      updatedAt: Number(t.updatedAt) || Number(now) || start,
    };
  });
  return { list: out, changed };
}

/** "YYYY-MM-DD" → local midnight Date, or null when the string is not a date. */
export function parseDayKey(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Whole days from `fromIso` to `toIso` (positive = toIso is later). */
export function daysBetween(fromIso, toIso) {
  const a = parseDayKey(fromIso);
  const b = parseDayKey(toIso);
  if (!a || !b) return null;
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

const AR_WEEKDAY = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const EN_WEEKDAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/**
 * A due date as a person reads it: Today / Tomorrow / the weekday within the
 * week / the date. Overdue is named, not implied by a comparison.
 */
export function dueLabel(iso, todayIso, isAr = false) {
  if (!iso) return "";
  const d = parseDayKey(iso);
  if (!d) return iso;
  const days = daysBetween(todayIso, iso);
  if (days === null) return iso;
  if (days === 0) return isAr ? "النهارده" : "Today";
  if (days === 1) return isAr ? "بكرة" : "Tomorrow";
  if (days === -1) return isAr ? "امبارح" : "Yesterday";
  const short = d.toLocaleDateString(isAr ? "ar-EG" : "en-GB", { day: "numeric", month: "short" });
  if (days > 1 && days < 7) {
    return (isAr ? AR_WEEKDAY[d.getDay()] : EN_WEEKDAY[d.getDay()]);
  }
  if (days < 0) return `${isAr ? "متأخرة" : "Overdue"} · ${short}`;
  return short;
}

/** Overdue = the due day has passed. Today is due, not late. */
export function isOverdue(iso, todayIso) {
  const days = daysBetween(todayIso, iso);
  return days !== null && days < 0;
}

/** Sort weight for the list: due today or late first, then soon, then undated. */
export function dueRank(iso, todayIso) {
  if (!iso) return 2;
  const days = daysBetween(todayIso, iso);
  if (days === null) return 2;
  return days <= 0 ? 0 : 1;
}
