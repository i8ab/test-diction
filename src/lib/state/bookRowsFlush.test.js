import { describe, it, expect } from "vitest";
import { planEntriesDiff, isBookRowId } from "./partialSave";
import { planBulkDelete } from "./entryFlushPlan";

const book = (n) => ({ id: `book:u1:l1:w${n}:n`, word: `w${n}`, addedBy: "book", section: "academic" });
const own = (n) => ({ id: `own${n}`, word: `o${n}`, addedBy: "acc", section: "en-ar" });

describe("book rows and the entries diff", () => {
  it("never sends a book row as an add or an update", () => {
    const { added, updated } = planEntriesDiff({ base: [], next: [book(1), own(1)] });
    expect(added.map((e) => e.id)).toEqual(["own1"]);
    expect(updated).toEqual([]);
  });

  it("names a book row that was removed, so it is deleted on the server too", () => {
    const { removed } = planEntriesDiff({ base: [book(1), own(1)], next: [own(1)] });
    expect(removed).toEqual(["book:u1:l1:w1:n"]);
  });

  it("recognises a book row id", () => {
    expect(isBookRowId("book:u1:l1:w1:n")).toBe(true);
    expect(isBookRowId("own1")).toBe(false);
    expect(isBookRowId(null)).toBe(false);
  });

  it("lets a book row be deleted without a fresh load and above the cap", () => {
    const ids = Array.from({ length: 300 }, (_, i) => `book:u1:l1:w${i}:n`);
    expect(planBulkDelete({ loaded: false, ids, explicit: true }).ids.length).toBe(300);
    expect(planBulkDelete({ loaded: false, ids }).refused).toBe("over-cap");
  });
});
