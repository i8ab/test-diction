/**
 * The last few copies of the dictionary, kept so a wipe can be undone.
 *
 * 2026-12-16: the shared dictionary went from 53 rows to 0 in one request, and
 * the only copy that survived was whatever a browser happened to have cached.
 * There was no server-side history at all - the API keeps a version number and
 * nothing else - so recovery depended on a database backup nobody could reach.
 *
 * So before any write that removes rows, the entries as they are now are stored
 * in the settings table next to the version. Deliberately small and bounded:
 *   - at most MAX_SNAPSHOTS copies, oldest dropped first;
 *   - at most MAX_ENTRIES entries per copy, with `truncated` set when the
 *     dictionary was bigger than that (the copy is still worth having, and the
 *     count says what is missing);
 *   - an empty dictionary is never stored, because an empty copy cannot undo
 *     anything.
 * The array lives in one settings row, so this can never grow into a table of
 * its own.
 */

export const MAX_SNAPSHOTS = 3;
export const MAX_ENTRIES = 300;
export const SNAPSHOT_KEY = "entry_snapshots";

/**
 * Build the next snapshot list: the new copy at the end, oldest dropped.
 * Pure, so the caps can be tested without a database.
 */
export function pushSnapshot(list, entries, meta = {}) {
  const current = Array.isArray(list) ? list : [];
  const all = Array.isArray(entries) ? entries : [];
  if (!all.length) return current;
  const kept = all.slice(0, MAX_ENTRIES);
  const snapshot = {
    at: Date.now(),
    version: Number(meta.version) || 0,
    reason: String(meta.reason || "write"),
    actorCode: String(meta.actorCode || ""),
    count: all.length,
    truncated: all.length > kept.length,
    entries: kept,
  };
  const next = [...current, snapshot];
  return next.slice(-MAX_SNAPSHOTS);
}

export async function loadEntrySnapshots(sbFetch) {
  try {
    const rows = await sbFetch(
      "GET",
      `settings?key=eq.${SNAPSHOT_KEY}&select=value`
    );
    const value = rows && rows[0] && rows[0].value;
    return Array.isArray(value) ? value : [];
  } catch (_) {
    return [];
  }
}

/**
 * Store a copy of `entries` before rows are removed.
 *
 * Never throws: a snapshot that cannot be written must not block a legitimate
 * write, the same rule the tombstones follow. It is a net, not a gate.
 */
export async function saveEntrySnapshot(sbFetch, entries, meta = {}) {
  try {
    const all = Array.isArray(entries) ? entries : [];
    if (!all.length) return false;
    const current = await loadEntrySnapshots(sbFetch);
    const next = pushSnapshot(current, all, meta);
    await sbFetch(
      "POST",
      "settings?on_conflict=key",
      [{ key: SNAPSHOT_KEY, value: next }],
      { Prefer: "resolution=merge-duplicates,return=minimal" }
    );
    return true;
  } catch (_) {
    return false;
  }
}
