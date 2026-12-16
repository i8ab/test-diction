/**
 * The set of studied word ids the screens count.
 *
 * Two things can make this wrong in a way the person sees as a lie:
 *
 *  - A row that arrived without its progress (a partial boot payload, or a
 *    sync answer that carried none). Reading that as "nothing is studied"
 *    painted every word as unlearned until the next load; the device's own
 *    progress backup still had the marks, so it is used when the row simply
 *    does not carry the list. An explicit empty list still means empty: he
 *    may have unstudied everything.
 *  - Ids of words that were deleted later, which made every screen that
 *    counted the raw list disagree with the screens that count real entries.
 */
export function studiedIdSet({ accountStudied, backupStudied, entries, entriesLoaded } = {}) {
  const list = Array.isArray(accountStudied)
    ? accountStudied
    : Array.isArray(backupStudied)
    ? backupStudied
    : [];
  const raw = new Set(list);
  if (!raw.size || !entriesLoaded || !Array.isArray(entries) || !entries.length) return raw;
  const alive = new Set();
  for (const e of entries) {
    if (e && raw.has(e.id)) alive.add(e.id);
  }
  return alive;
}
