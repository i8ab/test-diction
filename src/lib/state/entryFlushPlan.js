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
