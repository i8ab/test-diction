import { describe, it, expect } from "vitest";
import { isOpenAnswerClose, isTypingCorrect } from "./quizHelpers";

describe("open answer grading", () => {
  it("accepts a paraphrase that carries the meaning", () => {
    expect(isOpenAnswerClose("المثابرة والاستمرار", "مثابرة")).toBe(true);
    expect(isOpenAnswerClose("he is very brave and bold", "brave and bold")).toBe(true);
  });

  it("still rejects an unrelated answer", () => {
    expect(isOpenAnswerClose("شيء آخر تماماً", "مثابرة")).toBe(false);
    expect(isOpenAnswerClose("a completely different idea", "brave and bold")).toBe(false);
  });

  it("keeps the strict matcher for short answers", () => {
    expect(isTypingCorrect("مثابرة", "مثابرة")).toBe(true);
    expect(isOpenAnswerClose("", "مثابرة")).toBe(false);
  });
});
