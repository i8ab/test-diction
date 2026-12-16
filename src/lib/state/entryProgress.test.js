import { describe, it, expect } from "vitest";
import { isPerfectQuiz } from "./entryProgress";

describe("isPerfectQuiz", () => {
  it("reads the field each screen actually sends", () => {
    // The quiz screen sends score, the exam screen sends correct.
    expect(isPerfectQuiz({ score: 10, total: 10 })).toBe(true);
    expect(isPerfectQuiz({ correct: 10, total: 10 })).toBe(true);
  });

  it("is not fooled by a near miss, a short round, or junk", () => {
    expect(isPerfectQuiz({ score: 9, total: 10 })).toBe(false);
    expect(isPerfectQuiz({ score: 4, total: 4 })).toBe(false); // under five questions
    expect(isPerfectQuiz({ score: 5, total: 5 })).toBe(true);
    expect(isPerfectQuiz(null)).toBe(false);
    expect(isPerfectQuiz({})).toBe(false);
    expect(isPerfectQuiz({ score: "10", total: "10" })).toBe(true);
  });
});
