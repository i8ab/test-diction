/**
 * Deleted word ids, kept so a delete cannot be undone by a stale writer.
 *
 * The dictionary is shared and every device keeps its own copy. When one person
 * deletes a word, another device still holding it can send it back through the
 * normal upsert path, with its original id, and the word reappears. Version
 * checks do not stop that: the re-add is a perfectly valid write against the
 * current version.
 *
 * So a delete leaves a tombstone. An upsert for a tombstoned id is refused,
 * which makes the delete final. A genuine re-add creates a fresh id, so nothing
 * legitimate is blocked.
 */

export const TOMBSTONE_LIMIT = 500;

/** Keep the newest `limit` tombstones, newest first. */
export function pruneTombstones(list, limit = TOMBSTONE_LIMIT) {
  const clean = (Array.isArray(list) ? list : [])
    .filter((t) => t && typeof t.id === "string" && t.id)
    .map((t) => ({ id: t.id, at: Number(t.at) || 0 }))
    .sort((a, b) => b.at - a.at);
  const seen = new Set();
  const out = [];
  for (const t of clean) {
    if (seen.has(t.id)) continue;
    seen.add(t.id);
    out.push(t);
    if (out.length >= limit) break;
  }
  return out;
}

/** Add ids to a tombstone list, stamping them now. */
export function addTombstones(list, ids, now = Date.now()) {
  const add = (Array.isArray(ids) ? ids : []).filter((id) => id).map(String);
  if (!add.length) return pruneTombstones(list);
  const merged = [...add.map((id) => ({ id, at: now })), ...(Array.isArray(list) ? list : [])];
  return pruneTombstones(merged);
}

/** True when this id was deleted. */
export function isTombstoned(id, list) {
  if (!id) return false;
  const key = String(id);
  return (Array.isArray(list) ? list : []).some((t) => t && String(t.id) === key);
}

/** Split entries into the ones that may be written and the ones refused. */
export function partitionTombstoned(entries, list) {
  const allowed = [];
  const refused = [];
  for (const e of Array.isArray(entries) ? entries : []) {
    if (e && isTombstoned(e.id, list)) refused.push(e);
    else allowed.push(e);
  }
  return { allowed, refused };
}
