import { describe, it, expect, vi } from "vitest";
import { undoDeleteEntry } from "../src/lib/state/entryMutations.js";

/**
 * The server tombstones a deleted id: re-adding it is refused and the flush
 * drops the row. So undo has to bring the word back as a new row, or the word
 * shows as restored and then disappears.
 */
describe("undo after a delete", () => {
  it("restores the word under a new id", async () => {
    const prevEntries = [
      { id: "gone1", word: "apple", meaning: "تفاحة", section: "en-ar" },
      { id: "keep1", word: "book", meaning: "كتاب", section: "en-ar" },
    ];
    const persistEntries = vi.fn(async () => ({ ok: true }));
    await undoDeleteEntry({
      undoDelete: { entry: prevEntries[0], prevEntries },
      setUndoDelete: () => {},
      undoTimerRef: { current: null },
      name: "Tester",
      accountCode: "acc-1",
      cfg: { shortLabel: "EN → AR" },
      persistEntries,
    });
    const rows = persistEntries.mock.calls[0][0];
    const restored = rows.find((r) => r.word === "apple");
    expect(restored).toBeTruthy();
    expect(restored.id).not.toBe("gone1");
    // Everything else keeps its id.
    expect(rows.find((r) => r.word === "book").id).toBe("keep1");
    expect(rows).toHaveLength(2);
  });
});
