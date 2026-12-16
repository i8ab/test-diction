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

/** Deletes up to this many ids never need a successful load first. */
export const SMALL_DELETE_MAX = 20;

/**
 * Whether this pass may delete at all, and with which ids.
 *
 * `explicit` marks a delete the person asked for on the screen: the delete-all
 * confirmation, or a multi-select delete. Those are sent whole, at any size and
 * without a load requirement: the confirmation counted the rows the person was
 * looking at and they pressed it. On 2026-12-16 the cap refused a real
 * delete-all of 216 words, so the words stayed and the screen said nothing had
 * been deleted. That is what this split fixes.
 *
 * Two refusals stay, and they now cover only the delete the client works out by
 * itself (diffing the live list against the last synced one):
 *   - `loaded` false means the dictionary was never read from the server in
 *     this session (a cold boot, or a load that fell back to the saved copy).
 *     The diff against the last synced list then looks like "every word was
 *     deleted", and one request would empty the shared dictionary. Nothing is
 *     sent until a load has actually succeeded.
 *   - Above MAX_BULK_DELETE nothing is sent either, so no single bug can turn
 *     into a whole-table delete.
 */
export function planBulkDelete({ loaded, ids, explicit = false } = {}) {
  const list = Array.from(
    new Set(
      (Array.isArray(ids) ? ids : [])
        .map((id) => String(id == null ? "" : id).trim())
        .filter(Boolean)
    )
  );
  if (!list.length) return { ids: [], refused: null };
  // A delete the person asked for: no cap, no load requirement, whatever the
  // size. The confirmation on screen is the evidence the words were there.
  if (explicit) return { ids: list, refused: null };
  if (list.length > MAX_BULK_DELETE) return { ids: [], refused: "over-cap" };
  // The load requirement guards against the wipe seen in production: a diff of
  // the whole dictionary against an empty local list, which is always large.
  // Applying it to every delete meant a person deleting one word could be told
  // nothing was deleted until the dictionary reloaded, so it now covers only
  // deletes above SMALL_DELETE_MAX.
  if (list.length > SMALL_DELETE_MAX && !loaded) {
    return { ids: [], refused: "dictionary-not-loaded" };
  }
  return { ids: list, refused: null };
}
