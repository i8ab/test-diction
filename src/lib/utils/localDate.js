// Local calendar dates, one place.
//
// Two date bugs came from doing this by hand in each caller:
//   - `new Date().toISOString().slice(0, 10)` is the UTC date, so anyone east
//     of Greenwich gets yesterday's date between midnight and their UTC
//     offset. In Cairo that is a two-hour window every night where a new exam
//     or a report filename lands on the wrong day.
//   - The app's own day keys (`dateKey`, `dayKey`) are unpadded and 0-based
//     ("2026-9-5"), so comparing them as strings puts October before
//     September.

/** "YYYY-MM-DD" for a local calendar day. Safe for <input type="date"> and filenames. */
export function localISODate(ms = Date.now()) {
  const d = new Date(ms);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Parse an app day key ("YYYY-M-D", month 0-based and unpadded) to a sortable number. */
export function dayKeyValue(key) {
  if (typeof key !== "string") return NaN;
  const [y, m, d] = key.split("-").map(Number);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return NaN;
  return y * 10000 + m * 100 + d;
}

/** Order two app day keys by calendar, not by string. */
export function compareDayKeys(a, b) {
  const va = dayKeyValue(a);
  const vb = dayKeyValue(b);
  if (Number.isNaN(va) && Number.isNaN(vb)) return 0;
  if (Number.isNaN(va)) return -1;
  if (Number.isNaN(vb)) return 1;
  return va - vb;
}
