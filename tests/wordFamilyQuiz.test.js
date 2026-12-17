import { describe, it, expect } from "vitest";
import { buildQuiz, buildBaccalaureateQuiz, quizQuestionLabel } from "../src/lib/utils/quizHelpers.js";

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

  it("carries the meanings so the question can be answered", () => {
    const qs = buildQuiz(entries, entries, "mcq").filter((q) => q.type === "family");
    expect(qs[0].promptMeaning).toBe("قدرة على التعافي");
    const withMeaning = qs.find((q) => q.familyMeaning);
    // A member saved without a meaning still produces a question.
    expect(withMeaning === undefined || typeof withMeaning.familyMeaning === "string").toBe(true);
  });

  it("labels the question in both languages", () => {
    expect(quizQuestionLabel("family", false)).toContain("same family");
    expect(quizQuestionLabel("family", true)).toContain("عائلة");
  });
});

describe("the family question on the default quiz path", () => {
  // The quiz he takes is the Baccalaureate pack, not buildQuiz's list: a plain
  // slice of the first twelve questions used to cut the family question off
  // the end of its group. A selection bigger than the 40-word sample must
  // still ask about the word that carries a family.
  const many = [];
  for (let i = 0; i < 120; i += 1) {
    many.push({ id: `p${i}`, word: `plainword${i}`, meaning: `معنى ${i}`, pos: "noun", section: "en-ar" });
  }
  const familyWord = {
    id: "fam",
    word: "resilience",
    meaning: "قدرة على التعافي",
    pos: "noun",
    section: "en-ar",
    family: [
      { id: "f1", word: "resilient", pos: "adjective", meaning: "مرن" },
      { id: "f2", word: "resiliently", pos: "adverb", meaning: "بمرونة" },
    ],
  };
  const selection = [...many, familyWord];

  it("includes it in the pack the default quiz builds", () => {
    const pack = buildBaccalaureateQuiz(selection, selection, { mcqLimit: 12, openLimit: 5, includeCloze: true });
    const fam = (pack.all || []).filter((q) => q.type === "family");
    expect(fam.length).toBeGreaterThan(0);
    expect(fam[0].promptText).toBe("resilience");
    expect(pack.mcq.filter((q) => q.type === "family").length).toBeGreaterThan(0);
  });

  it("does it every time, not one time in five", () => {
    for (let run = 0; run < 12; run += 1) {
      const pack = buildBaccalaureateQuiz(selection, selection, { mcqLimit: 12, openLimit: 5, includeCloze: true });
      expect((pack.all || []).some((q) => q.type === "family")).toBe(true);
    }
  });

  it("carries the member's meaning into the question", () => {
    const pack = buildBaccalaureateQuiz(selection, selection, { mcqLimit: 12, openLimit: 5, includeCloze: true });
    const fam = (pack.all || []).filter((q) => q.type === "family");
    expect(fam[0].promptMeaning).toBe("قدرة على التعافي");
    expect(["مرن", "بمرونة"]).toContain(fam[0].familyMeaning);
  });
});

describe("a quiz built from one word that carries a family", () => {
  // Exactly what he saw: the selection is one word with a family, so the quiz
  // has no other word in it to be a wrong answer. The family question was
  // dropped silently because it could not find three distractors inside the
  // selection. The whole dictionary supplies them now.
  const dictionary = [
    { id: "1", word: "resilience", meaning: "قدرة على التعافي", pos: "noun", section: "en-ar", family: [{ id: "f1", word: "resilient", pos: "adjective", meaning: "مرن" }] },
    { id: "2", word: "apple", meaning: "تفاحة", pos: "noun", section: "en-ar" },
    { id: "3", word: "river", meaning: "نهر", pos: "noun", section: "en-ar" },
    { id: "4", word: "stone", meaning: "حجر", pos: "noun", section: "en-ar" },
    { id: "5", word: "window", meaning: "شباك", pos: "noun", section: "en-ar" },
  ];
  const selection = [dictionary[0]];

  it("asks about the family even though the selection holds one word", () => {
    const pack = buildBaccalaureateQuiz(selection, selection, {
      mcqLimit: 12,
      openLimit: 5,
      includeCloze: true,
      distractorEntries: dictionary,
    });
    const fam = (pack.all || []).filter((q) => q.type === "family");
    expect(fam.length).toBe(1);
    expect(fam[0].correct).toBe("resilient");
    expect(fam[0].options.length).toBe(4);
    expect(pack.mcq.some((q) => q.type === "family")).toBe(true);
  });

  it("still builds the written question beside it", () => {
    const pack = buildBaccalaureateQuiz(selection, selection, {
      mcqLimit: 12,
      openLimit: 5,
      includeCloze: true,
      distractorEntries: dictionary,
    });
    expect(pack.open.some((q) => q.type === "open_define")).toBe(true);
    expect(pack.all.length).toBeGreaterThanOrEqual(2);
  });
});
