/**
 * What one sync pass should send for the dictionary.
 *
 * A delete has to win over an add for the same word, in the same pass and in a
 * resumed queue. Doing the deletes first and dropping their ids from the upserts
 * is what makes that true: the old order sent the add first, so the word was
 * recreated on the server and the delete then had to chase it.
 */
export function planEntryFlush({ added = [], updated = [], removed = [] } = {}) {
  const removedIds = Array.from(new Set((removed || []).map(String).filter(Boolean)));
  const removedSet = new Set(removedIds);
  const upserts = [...(added || []), ...(updated || [])].filter(
    (e) => e && e.id != null && !removedSet.has(String(e.id))
  );
  // Last write wins inside the upsert list: the same id twice would otherwise
  // send two conflicting bodies for one word.
  const byId = new Map();
  for (const e of upserts) byId.set(String(e.id), e);
  return { removed: removedIds, upserts: Array.from(byId.values()) };
}

/**
 * How many ids one bulk delete may carry.
 *
 * The server refuses more than 500 per request. The client keeps its own,
 * lower cap: a single request that can empty the shared dictionary is not
 * something a bug should be able to do, and a real delete of this size is
 * rare enough to ask for in two passes.
 */
export const MAX_BULK_DELETE = 200;

/**
 * Whether this pass may delete at all, and with which ids.
 *
 * Two refusals, both learned the hard way:
 *   - `loaded` false means the dictionary was never read from the server in
 *     this session (a cold boot, or a load that fell back to the saved copy).
 *     The diff against the last synced list then looks like "every word was
 *     deleted", and one request would empty the shared dictionary. Nothing is
 *     sent until a load has actually succeeded.
 *   - Above MAX_BULK_DELETE nothing is sent either, so no single bug can turn
 *     into a whole-table delete.
 */
export function planBulkDelete({ loaded, ids } = {}) {
  const list = Array.from(
    new Set(
      (Array.isArray(ids) ? ids : [])
        .map((id) => String(id == null ? "" : id).trim())
        .filter(Boolean)
    )
  );
  if (!list.length) return { ids: [], refused: null };
  if (!loaded) return { ids: [], refused: "dictionary-not-loaded" };
  if (list.length > MAX_BULK_DELETE) return { ids: [], refused: "over-cap" };
  return { ids: list, refused: null };
}
