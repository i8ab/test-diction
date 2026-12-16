import { fetchEntriesOnly } from "./cloudApi";
import { rowIdentity } from "./localOnlyEntries";

/**
 * The ids on the server for words this device named by identity.
 *
 * A delete names ids. A restore gives a row a new id, so a device that has not
 * loaded since then still names the old one: the server answers "missing", the
 * words are untouched, and the next load brings them back on screen. The words
 * the person removed are known by word, meaning and section, so look for those
 * on the server and hand back the ids that really carry them.
 *
 * One read per section, and a failed read is not a failure of the delete: it
 * simply finds nothing, which leaves the delete exactly as it behaves today.
 */
export async function serverIdsMatchingWords(identityKeys, { exclude = [] } = {}) {
  const wanted = new Set();
  for (const key of Array.isArray(identityKeys) ? identityKeys : []) {
    if (key != null && key !== "") wanted.add(String(key));
  }
  if (!wanted.size) return [];

  const skip = new Set((Array.isArray(exclude) ? exclude : []).map(String));
  const sections = new Set();
  for (const key of wanted) {
    const parts = key.split("\u0001");
    const section = parts.length >= 3 ? parts[2] : "";
    if (section === "en-ar" || section === "ar-ar" || section === "academic") {
      sections.add(section);
    }
  }
  if (!sections.size) return [];

  const lists = await Promise.all(
    [...sections].map((section) =>
      fetchEntriesOnly({ fresh: true, section }).catch(() => null)
    )
  );
  const ids = [];
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const row of list) {
      if (!row || row.id == null) continue;
      const id = String(row.id);
      if (skip.has(id)) continue;
      if (!wanted.has(rowIdentity(row))) continue;
      if (ids.includes(id)) continue;
      ids.push(id);
    }
  }
  return ids;
}
