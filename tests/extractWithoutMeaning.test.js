import { describe, it, expect } from "vitest";
import { validateNewWord, entryHasMeaning } from "../src/lib/utils/wordQuality.js";
import { importWordsFromText } from "../src/lib/state/entryMutations.js";
import { buildQuiz } from "../src/lib/utils/quizHelpers.js";

/**
 * He wanted the extract screen to stop making him type a meaning for every word
 * before it could be added: pull the words out now, write the meanings later.
 * The rule that stopped page markup and ids from entering the dictionary stays,
 * and a word with no meaning stays out of quizzes and exams until it has one.
 */

describe("validateNewWord with the extract screen's rule", () => {
  it("lets a real word in with no meaning when the meaning is not required", () => {
    const v = validateNewWord({ word: "apple", meaning: "", pos: "unclassified", requireMeaning: false });
    expect(v.ok).toBe(true);
  });

  it("still refuses the same word on every other path", () => {
    const v = validateNewWord({ word: "apple", meaning: "", pos: "unclassified" });
    expect(v.ok).toBe(false);
    expect(v.code).toBe("no_meaning");
  });

  it("still refuses page markup and ids", () => {
    expect(validateNewWord({ word: "doctype", meaning: "", requireMeaning: false }).code).toBe("markup");
    expect(validateNewWord({ word: "mxpdj57myeu6oonp", meaning: "", requireMeaning: false }).code).toBe("random_id");
    expect(validateNewWord({ word: "12345", meaning: "", requireMeaning: false }).code).toBe("digits_only");
  });

  it("still refuses a meaning that is just the word again", () => {
    const v = validateNewWord({ word: "apple", meaning: "apple", requireMeaning: false });
    expect(v.code).toBe("meaning_is_word");
  });
});

async function runExtract(words, { entries = [] } = {}) {
  let saved = null;
  const toasts = [];
  await importWordsFromText({
    words,
    section: "en-ar",
    entries,
    accountCode: "acc-1",
    name: "Tester",
    appIsAr: false,
    persistEntries: async (fn) => {
      saved = fn(entries);
    },
    showToast: (m) => toasts.push(String(m)),
    onGrantedExtract: () => {},
  });
  return { saved, toasts };
}

describe("adding extracted words", () => {
  it("adds a word with no meaning and stores an empty meaning", async () => {
    const { saved } = await runExtract([{ word: "lantern", meaning: "" }]);
    expect(saved).toHaveLength(1);
    expect(saved[0].word).toBe("lantern");
    expect(saved[0].meaning).toBe("");
    expect(entryHasMeaning(saved[0])).toBe(false);
  });

  it("adds a mix: some with a meaning, some without", async () => {
    const { saved } = await runExtract([
      { word: "lantern", meaning: "" },
      { word: "harbour", meaning: "ميناء" },
    ]);
    expect(saved.map((e) => e.word)).toEqual(["lantern", "harbour"]);
    expect(entryHasMeaning(saved[1])).toBe(true);
  });

  it("still drops a token that was never a word", async () => {
    const { saved, toasts } = await runExtract([
      { word: "tailwindcss", meaning: "" },
      { word: "lantern", meaning: "" },
    ]);
    expect(saved.map((e) => e.word)).toEqual(["lantern"]);
    expect(toasts.join(" ")).toContain("skipped");
  });
});

describe("a word with no meaning stays out of quizzes", () => {
  const withMeaning = [
    { id: "a", section: "en-ar", word: "lantern", meaning: "فانوس", pos: "noun" },
    { id: "b", section: "en-ar", word: "harbour", meaning: "ميناء", pos: "noun" },
    { id: "c", section: "en-ar", word: "rope", meaning: "حبل", pos: "noun" },
    { id: "d", section: "en-ar", word: "sail", meaning: "شراع", pos: "noun" },
  ];
  const bare = { id: "e", section: "en-ar", word: "lanterns", meaning: "", pos: "noun" };

  it("never asks about the meaning-less word", () => {
    const quiz = buildQuiz([...withMeaning, bare], [...withMeaning, bare], "mcq");
    const asked = quiz.map((q) => String(q.entry && q.entry.id));
    expect(asked).not.toContain("e");
    for (const q of quiz) {
      const options = q.options || q.choices || [];
      expect(JSON.stringify(options)).not.toContain("lanterns");
    }
  });
});
