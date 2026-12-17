import { describe, it, expect } from "vitest";
import { buildQuiz, buildBaccalaureateQuiz, quizQuestionLabel } from "../src/lib/utils/quizHelpers.js";

/**
 * A dictionary where several words carry families, so the wrong answers for a
 * family question can be forms of other words rather than ordinary words.
 */
const dictionary = [
  {
    id: "1",
    word: "resilience",
    meaning: "قدرة على التعافي",
    pos: "noun",
    section: "en-ar",
    family: [
      { id: "f1", word: "resilient", pos: "adjective", meaning: "مرن" },
      { id: "f2", word: "resiliently", pos: "adverb", meaning: "بمرونة" },
    ],
  },
  {
    id: "2",
    word: "happy",
    meaning: "سعيد",
    pos: "adjective",
    section: "en-ar",
    family: [
      { id: "f3", word: "happiness", pos: "noun", meaning: "سعادة" },
      { id: "f4", word: "happily", pos: "adverb", meaning: "بسعادة" },
    ],
  },
  {
    id: "3",
    word: "create",
    meaning: "يخلق",
    pos: "verb",
    section: "en-ar",
    family: [
      { id: "f5", word: "creation", pos: "noun", meaning: "خَلق" },
      { id: "f6", word: "creative", pos: "adjective", meaning: "مبدع" },
    ],
  },
  {
    id: "4",
    word: "strong",
    meaning: "قوي",
    pos: "adjective",
    section: "en-ar",
    family: [
      { id: "f7", word: "strength", pos: "noun", meaning: "قوة" },
      { id: "f8", word: "strongly", pos: "adverb", meaning: "بقوة" },
    ],
  },
  {
    id: "7",
    word: "attend",
    meaning: "يحضر",
    pos: "verb",
    section: "en-ar",
    family: [
      { id: "f9", word: "attentive", pos: "adjective", meaning: "منتبه" },
      { id: "f10", word: "attention", pos: "noun", meaning: "انتباه" },
    ],
  },
  {
    id: "8",
    word: "care",
    meaning: "يهتم",
    pos: "verb",
    section: "en-ar",
    family: [
      { id: "f11", word: "careful", pos: "adjective", meaning: "حريص" },
      { id: "f12", word: "carefully", pos: "adverb", meaning: "بحذر" },
    ],
  },
  { id: "5", word: "window", meaning: "شباك", pos: "noun", section: "en-ar" },
  { id: "6", word: "river", meaning: "نهر", pos: "noun", section: "en-ar" },
];

const familyQuestions = (list) => list.filter((q) => q.type === "family");
/** The family question asked about one specific word. */
const forEntry = (list, id) => familyQuestions(list).find((q) => q.entryId === id);
const allDerivatives = new Set(
  dictionary.flatMap((e) => (e.family || []).map((m) => m.word))
);

describe("the word-family question", () => {
  it("names the form it is asking for", () => {
    const q = forEntry(buildQuiz(dictionary, dictionary, "mcq"), "1");
    expect(q.promptText).toBe("resilience");
    expect(q.typeLabel.en).toBe("What is the adjective of resilience?");
    expect(q.typeLabel.ar).toContain("صفة");
    expect(q.correct).toBe("resilient");
    expect(q.familyPos).toBe("adjective");
  });

  it("offers forms of other words, never ordinary words", () => {
    const q = forEntry(buildQuiz(dictionary, dictionary, "mcq"), "1");
    for (const option of q.options) {
      expect(allDerivatives.has(option)).toBe(true);
    }
    expect(q.options).not.toContain("window");
    expect(q.options).not.toContain("river");
  });

  it("prefers forms of the same type as the answer", () => {
    // Three adjectives exist outside this family: creative, attentive, careful.
    const q = forEntry(buildQuiz(dictionary, dictionary, "mcq"), "1");
    const wrong = q.options.filter((o) => o !== q.correct);
    const posOf = (word) => {
      for (const e of dictionary) {
        const m = (e.family || []).find((f) => f.word === word);
        if (m) return m.pos;
      }
      return null;
    };
    expect(wrong.every((w) => posOf(w) === "adjective")).toBe(true);
  });

  it("never offers another member of the same family", () => {
    for (const q of familyQuestions(buildQuiz(dictionary, dictionary, "mcq"))) {
      const entry = dictionary.find((e) => e.id === q.entryId);
      const family = new Set([entry.word, ...(entry.family || []).map((m) => m.word)]);
      const wrong = q.options.filter((o) => o !== q.correct);
      for (const w of wrong) expect(family.has(w)).toBe(false);
    }
  });

  it("keeps the meaning under the prompt", () => {
    const q = forEntry(buildQuiz(dictionary, dictionary, "mcq"), "1");
    expect(q.promptMeaning).toBe("قدرة على التعافي");
  });

  it("asks nothing when no word has a family", () => {
    const bare = dictionary.map(({ family, ...rest }) => rest);
    expect(familyQuestions(buildQuiz(bare, bare, "mcq"))).toEqual([]);
  });

  it("asks nothing when there are no other forms to choose between", () => {
    // One word with a family and nothing else: every option would be a guess.
    const lonely = [dictionary[0], dictionary[4]];
    expect(familyQuestions(buildQuiz(lonely, lonely, "mcq"))).toEqual([]);
  });

  it("labels the type in both languages when there is no per-question label", () => {
    expect(quizQuestionLabel("family", false)).toContain("same family");
    expect(quizQuestionLabel("family", true)).toContain("عائلة");
  });
});

describe("the family question on the default quiz path", () => {
  // The quiz he takes is the Baccalaureate pack: a plain slice of the first
  // twelve questions used to cut the family question off the end of its group.
  const many = [];
  for (let i = 0; i < 120; i += 1) {
    many.push({ id: `p${i}`, word: `plainword${i}`, meaning: `معنى ${i}`, pos: "noun", section: "en-ar" });
  }
  const selection = [...many, ...dictionary];

  it("includes it in the pack the default quiz builds", () => {
    const pack = buildBaccalaureateQuiz(selection, selection, { mcqLimit: 12, openLimit: 5, includeCloze: true });
    expect(familyQuestions(pack.all).length).toBeGreaterThan(0);
    expect(familyQuestions(pack.mcq).length).toBeGreaterThan(0);
  });

  it("does it every time, not one time in five", () => {
    for (let run = 0; run < 12; run += 1) {
      const pack = buildBaccalaureateQuiz(selection, selection, { mcqLimit: 12, openLimit: 5, includeCloze: true });
      expect(familyQuestions(pack.all).length).toBeGreaterThan(0);
    }
  });

  it("carries the member's meaning into the question", () => {
    const pack = buildBaccalaureateQuiz(selection, selection, { mcqLimit: 12, openLimit: 5, includeCloze: true });
    const q = familyQuestions(pack.all)[0];
    const entry = dictionary.find((e) => e.id === q.entryId);
    const member = (entry.family || []).find((m) => m.word === q.correct);
    expect(q.promptMeaning).toBe(entry.meaning);
    expect(q.familyMeaning).toBe(member.meaning);
  });
});

describe("a quiz built from one word that carries a family", () => {
  // His case: the selection is one word with a family, so the quiz holds no
  // other word. The forms of other words come from the whole dictionary.
  const selection = [dictionary[0]];

  it("asks about the family even though the selection holds one word", () => {
    const pack = buildBaccalaureateQuiz(selection, selection, {
      mcqLimit: 12,
      openLimit: 5,
      includeCloze: true,
      distractorEntries: dictionary,
    });
    const fam = familyQuestions(pack.all);
    expect(fam.length).toBeGreaterThan(0);
    expect(fam[0].correct).toBe("resilient");
    expect(fam[0].options.length).toBe(4);
    for (const option of fam[0].options) expect(allDerivatives.has(option)).toBe(true);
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
