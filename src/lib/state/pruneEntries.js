/**
 * Drop rows the server refused from a local list.
 *
 * A word deleted on another device can still be in this device's cache. When
 * the server refuses it back, keeping it on screen is a lie: the list says the
 * word exists while the server has nothing. The row goes as soon as the
 * refusal arrives, from the list and from the cache.
 */
export function pruneByIds(entries, ids) {
  const drop = new Set((Array.isArray(ids) ? ids : []).map(String).filter(Boolean));
  const list = Array.isArray(entries) ? entries : [];
  if (!drop.size) return { kept: list, removed: 0 };
  const kept = list.filter((e) => !(e && e.id != null && drop.has(String(e.id))));
  return { kept, removed: list.length - kept.length };
}
