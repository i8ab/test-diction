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
  return reconcileLocalRows(offlineEntries, sectionEntries, section).localOnly;
}

/** How two rows are compared when deciding they are the same word. */
export function rowIdentity(e) {
  return [
    String((e && e.word) || "").trim().toLowerCase(),
    String((e && e.meaning) || "").trim(),
    String((e && e.section) || ""),
  ].join("\u0001");
}

/**
 * Split this device's rows into the ones the server does not have at all and
 * the ones the server already has under another id.
 *
 * The second group is what a restore leaves behind: same word, same meaning,
 * same section, different id. Keeping the device's copy meant the list showed
 * the word twice, and deleting the device's copy deleted an id the server had
 * never heard of, so the server's copy was back on the next load and the delete
 * looked broken. The server's row is the one to keep: it is the same word, and
 * it carries the id every device can delete.
 */
export function reconcileLocalRows(offlineEntries, sectionEntries, section) {
  const serverIds = new Set();
  const serverKeys = new Set();
  for (const e of Array.isArray(sectionEntries) ? sectionEntries : []) {
    if (!e) continue;
    if (e.id != null) serverIds.add(String(e.id));
    serverKeys.add(rowIdentity(e));
  }
  const localOnly = [];
  const adopted = [];
  const seen = new Set();
  for (const e of Array.isArray(offlineEntries) ? offlineEntries : []) {
    if (!e || e.id == null) continue;
    const id = String(e.id);
    if (serverIds.has(id) || seen.has(id)) continue;
    if (String(e.section || "") !== String(section || "")) continue;
    seen.add(id);
    if (serverKeys.has(rowIdentity(e))) {
      adopted.push(e);
      continue;
    }
    localOnly.push(e);
  }
  return { localOnly, adopted };
}

/**
 * Replace one section with the server's copy without losing what this device
 * holds in it.
 *
 * `mergeSection` is the caller's own merge (it knows how to keep heavy fields
 * that a light server list does not carry). Replacing a section by id alone
 * dropped two kinds of row: the same word under an id a restore changed, which
 * then showed twice, and a word only this device has, which the next save wrote
 * away. The first kind is replaced by the server's row, the second is kept.
 */
export function mergeSectionKeepingLocal(current, sectionEntries, section, mergeSection) {
  const incoming = Array.isArray(sectionEntries) ? sectionEntries : [];
  const merged =
    typeof mergeSection === "function"
      ? mergeSection(current, incoming, section)
      : [
          ...(current || []).filter((e) => e && e.section !== section),
          ...incoming,
        ];
  const sectionLocal = (current || []).filter((e) => e && e.section === section);
  const { localOnly, adopted } = reconcileLocalRows(sectionLocal, incoming, section);
  return {
    entries: localOnly.length ? [...merged, ...localOnly] : merged,
    localOnly,
    adopted,
  };
}
