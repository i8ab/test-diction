import { describe, it, expect } from "vitest";
import book from "../../data/elMoasser/book.json";
import { normalizeBookLessons } from "./elMoasserBook";
import { countFor } from "./elMoasser";

/**
 * The book ships two branches per unit: vocabulary and grammar. A lesson row
 * tagged vocabulary that also carries the grammar questions hides them: the
 * grammar branch stays empty and the quiz has nothing to offer. These counts are
 * the guard against that.
 */
describe("the book's two branches", () => {
  const { state, problems } = normalizeBookLessons(book.lessons);

  it("loads every row without a problem", () => {
    expect(problems).toEqual([]);
  });

  it("offers the grammar questions in the grammar branch of each unit", () => {
    expect([1, 2, 3, 4, 5].map((u) => countFor(state, "grammar", u))).toEqual([182, 64, 87, 108, 233]);
  });

  it("offers the vocabulary questions in the vocabulary branch of each unit", () => {
    expect([1, 2, 3, 4, 5].map((u) => countFor(state, "vocabulary", u))).toEqual([300, 330, 254, 270, 287]);
  });

  it("keeps every question's printed instruction and answer", () => {
    const all = book.lessons.flatMap((l) => l.questions || []);
    expect(all.length).toBe(2115);
    for (const q of all) {
      expect(String(q.instruction || "").trim()).not.toBe("");
      if (q.type === "typed") expect(String(q.correct || "").trim()).not.toBe("");
      else expect(q.options.includes(q.correct)).toBe(true);
    }
  });
});
