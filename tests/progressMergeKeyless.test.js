import { describe, it, expect } from "vitest";
import { mergeLearningProgress } from "../lib/progressMerge.js";

/**
 * A finished quiz is a fact. A row that arrives without an id, a sessionId or
 * a finish time used to be dropped by the union merge, which loses it silently
 * on the next write. It keeps its place now, keyed by its own contents.
 */
describe("quiz history merge", () => {
  it("keeps a row that carries no id of any kind", () => {
    const merged = mergeLearningProgress(
      { quizHistory: [] },
      { quizHistory: [{ score: 4, total: 5, section: "ar-ar", mode: "mcq" }] }
    );
    expect(merged.quizHistory.length).toBe(1);
    expect(merged.quizHistory[0].score).toBe(4);
  });

  it("does not double a keyless row when the same write lands twice", () => {
    const row = { score: 4, total: 5, section: "ar-ar", mode: "mcq" };
    const once = mergeLearningProgress({ quizHistory: [] }, { quizHistory: [row] });
    const twice = mergeLearningProgress(once, { quizHistory: [row] });
    expect(twice.quizHistory.length).toBe(1);
  });

  it("keeps two different keyless rows apart", () => {
    const merged = mergeLearningProgress(
      { quizHistory: [{ score: 4, total: 5 }] },
      { quizHistory: [{ score: 2, total: 5 }] }
    );
    expect(merged.quizHistory.length).toBe(2);
  });

  it("still unions rows that do carry an id", () => {
    const row = { id: "q1", score: 5, total: 5 };
    const merged = mergeLearningProgress({ quizHistory: [row] }, { quizHistory: [row] });
    expect(merged.quizHistory.length).toBe(1);
  });
});
