import { describe, it, expect, vi } from "vitest";
import { deleteEntry } from "../src/lib/state/entryMutations.js";

/**
 * A single word delete is a delete the person asked for, so it has to carry
 * the word and not only the id. A restore gives a row a new id; without this
 * the delete names an id the server no longer has, the server answers
 * "missing", the word stays, and the next load puts it back.
 */
describe("deleteEntry", () => {
  it("marks the delete explicit, which is what carries the word", async () => {
    const entries = [
      { id: "old1", word: "apple", meaning: "تفاحة", section: "en-ar" },
      { id: "old2", word: "book", meaning: "كتاب", section: "en-ar" },
    ];
    const persistEntries = vi.fn(async () => ({ ok: true }));
    await deleteEntry({
      id: "old1",
      entries,
      persistEntries,
      name: "Tester",
      accountCode: "acc-1",
      setUndoDelete: () => {},
      undoTimerRef: { current: null },
    });
    expect(persistEntries).toHaveBeenCalledTimes(1);
    const opts = persistEntries.mock.calls[0][2];
    expect(opts && opts.explicitDelete).toBe(true);
    // The list the change is applied to really drops that row.
    const next = persistEntries.mock.calls[0][0](entries);
    expect(next.map((e) => e.id)).toEqual(["old2"]);
  });
});
