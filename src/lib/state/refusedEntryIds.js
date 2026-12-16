/**
 * Ids the server refused to accept back.
 *
 * A device keeps its own copy of the shared dictionary, so a word deleted on
 * another device can still sit in this device's cache. When a load queues it
 * as an insert the server answers `skipped: "deleted"` (the id is tombstoned).
 * Without remembering that answer the same row is queued again on the next
 * load, and the next: a write per load for a word that can never come back.
 * These ids are kept so the load stops offering them.
 */
const KEY = "twoTongues.refusedEntryIds.v1";
const MAX = 200;

export function readRefusedIds() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(v) ? v.map(String) : [];
  } catch (_) {
    return [];
  }
}

export function addRefusedIds(ids) {
  const add = (Array.isArray(ids) ? ids : []).map(String).filter(Boolean);
  if (!add.length) return readRefusedIds();
  const cur = readRefusedIds();
  const seen = new Set(cur);
  for (const id of add) {
    if (!seen.has(id)) {
      seen.add(id);
      cur.push(id);
    }
  }
  const kept = cur.slice(-MAX);
  try {
    localStorage.setItem(KEY, JSON.stringify(kept));
  } catch (_) {}
  return kept;
}

export function isRefusedId(id) {
  return readRefusedIds().includes(String(id));
}
