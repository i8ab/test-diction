import { describe, it, expect } from "vitest";
import { buildQuiz, quizQuestionLabel } from "../src/lib/utils/quizHelpers.js";

const entries = [
  {
    id: "1",
    word: "resilience",
    meaning: "قدرة على التعافي",
    pos: "noun",
    section: "en-ar",
    family: [
      { id: "f1", word: "resilient", pos: "adjective" },
      { id: "f2", word: "resiliently", pos: "adverb" },
    ],
  },
  { id: "2", word: "apple", meaning: "تفاحة", pos: "noun", section: "en-ar" },
  { id: "3", word: "river", meaning: "نهر", pos: "noun", section: "en-ar" },
  { id: "4", word: "stone", meaning: "حجر", pos: "noun", section: "en-ar" },
  { id: "5", word: "window", meaning: "شباك", pos: "noun", section: "en-ar" },
];

describe("the word-family question", () => {
  it("asks about a word that carries a family", () => {
    const qs = buildQuiz(entries, entries, "mcq");
    const fam = qs.filter((q) => q.type === "family");
    expect(fam.length).toBeGreaterThan(0);
    const q = fam[0];
    expect(q.promptText).toBe("resilience");
    expect(q.options).toContain(q.correct);
    expect(["resilient", "resiliently"]).toContain(q.correct);
    expect(q.options.length).toBe(4);
  });

  it("never offers another member of the same family as a wrong answer", () => {
    const qs = buildQuiz(entries, entries, "mcq").filter((q) => q.type === "family");
    for (const q of qs) {
      const wrong = q.options.filter((o) => o !== q.correct);
      expect(wrong).not.toContain("resilient");
      expect(wrong).not.toContain("resiliently");
      expect(wrong).not.toContain("resilience");
    }
  });

  it("produces no question at all when no word has a family", () => {
    const bare = entries.map(({ family, ...rest }) => rest);
    const qs = buildQuiz(bare, bare, "mcq");
    expect(qs.filter((q) => q.type === "family")).toEqual([]);
  });

  it("labels the question in both languages", () => {
    expect(quizQuestionLabel("family", false)).toContain("same family");
    expect(quizQuestionLabel("family", true)).toContain("عائلة");
  });
});
