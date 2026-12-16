/**
 * Words this device holds that the server did not return.
 *
 * A load used to merge the server's list over the local copy for the section
 * being opened, which replaced that section wholesale. With an empty server
 * answer the local words were dropped from the screen and then written over by
 * the ordinary cache save: opening the app deleted the only surviving copy of
 * those words. They are queued as inserts instead, so a load can put them back
 * on the server and never be what removes them.
 *
 * The rows are matched by id against what the server returned for the same
 * section. A word deleted on another device is refused by the server when the
 * insert is replayed (its id is tombstoned) and the flush drops refused ids, so
 * this cannot resurrect a deletion.
 */
export function localOnlyRows(offlineEntries, sectionEntries, section) {
  const serverIds = new Set();
  for (const e of Array.isArray(sectionEntries) ? sectionEntries : []) {
    if (e && e.id != null) serverIds.add(String(e.id));
  }
  const out = [];
  const seen = new Set();
  for (const e of Array.isArray(offlineEntries) ? offlineEntries : []) {
    if (!e || e.id == null) continue;
    const id = String(e.id);
    if (serverIds.has(id) || seen.has(id)) continue;
    if (String(e.section || "") !== String(section || "")) continue;
    seen.add(id);
    out.push(e);
  }
  return out;
}
