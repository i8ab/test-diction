import { describe, it, expect } from "vitest";
import { normalizeBookLessons, mergeBookAndPersonal, toHeadword } from "../src/lib/state/elMoasserBook.js";
import { lessonsFor, pickQuestions, toQuizQuestion } from "../src/lib/state/elMoasser.js";

const q = (stem) => ({
  stem,
  options: ["a", "b", "c", "d"],
  correct: "a",
  explanation: "",
  source: "",
});

const row = (over = {}) => ({
  branch: "vocabulary",
  unit: 1,
  slot: 1,
  title: "Lesson 1 — Social Media and Self-Image",
  questions: [q("His ____ impressed everyone.")],
  ...over,
});

describe("the shipped book", () => {
  it("turns a lesson row into the shape the picker uses", () => {
    const { state, problems } = normalizeBookLessons([row()]);
    expect(problems).toEqual([]);
    const lessons = lessonsFor(state, "vocabulary", 1);
    expect(lessons[0].title).toBe("Lesson 1 — Social Media and Self-Image");
    expect(lessons[0].count).toBe(1);
  });

  it("names a grammar set by the grammar it teaches, not by the lesson title", () => {
    const { state } = normalizeBookLessons([
      row({
        branch: "grammar",
        slot: 2,
        title: "Grammar Lesson 2 — Conditionals",
        questions: [{ ...q("If I ____ rich"), grammar_topic: "Conditionals" }],
      }),
    ]);
    const lessons = lessonsFor(state, "grammar", 1);
    const hit = lessons.find((l) => l.title === "Conditionals");
    expect(hit).toBeTruthy();
    expect(hit.count).toBe(1);
    expect(lessons.some((l) => /Grammar Lesson/.test(l.title))).toBe(false);
  });

  it("does not offer a grammar slot the book prints no grammar in", () => {
    const { state } = normalizeBookLessons([row({ branch: "grammar", slot: 3, title: "", questions: [] })]);
    const lessons = lessonsFor(state, "grammar", 1);
    expect(lessons.some((l) => l.title === "Grammar Lesson 3")).toBe(false);
  });

  it("keeps the page a word was printed on, and its sense", () => {
    const { state } = normalizeBookLessons([
      row({
        questions: [],
        words: [{ word: "bias", senses: [{ pos: "n", meaning: "تحيّز" }], source: "p.15 · Key Vocabulary" }],
      }),
    ]);
    const words = state.vocabulary["1"]["lesson-1"].words;
    expect(words[0].source).toBe("p.15 · Key Vocabulary");
    expect(words[0].senses[0].meaning).toBe("تحيّز");
  });

  it("carries the family, collocations and the Arabic antonyms with the word", () => {
    const { state } = normalizeBookLessons([
      row({
        questions: [],
        words: [{
          word: "bias",
          senses: [{
            pos: "n",
            meaning: "تحيّز",
            definition: "a strong opinion",
            synonyms: ["prejudice"],
            antonyms: ["fairness"],
            antonyms_arabic: ["إنصاف"],
          }],
          collocations: ["show bias — يُظهر تحيّزًا"],
          family: [{ word: "biased", pos: "adj", meaning: "متحيز" }],
          source: "p.15 · Key Vocabulary",
        }],
      }),
    ]);
    const w = state.vocabulary["1"]["lesson-1"].words[0];
    expect(w.senses[0].synonyms).toEqual(["prejudice"]);
    expect(w.senses[0].antonyms).toEqual(["fairness"]);
    expect(w.senses[0].antonyms_arabic).toEqual(["إنصاف"]);
    expect(w.collocations).toEqual(["show bias — يُظهر تحيّزًا"]);
    expect(w.family).toEqual([{ word: "biased", pos: "adj", meaning: "متحيز" }]);
  });

  it("takes an older flat word as one sense", () => {
    const w = toHeadword({ word: "bias", pos: "n", meaning: "تحيّز" });
    expect(w.senses).toEqual([{ pos: "n", meaning: "تحيّز", definition: "", synonyms: [], antonyms: [], antonyms_arabic: [] }]);
  });

  it("loads a typed question and hands it to the runner without options", () => {
    const typed = {
      stem: "Dr Sama, (1) ............ (she) runs a nearby clinic.",
      options: [],
      correct: "who",
      type: "typed",
      passage: "",
      explanation: "p.35 · relative clause",
      source: "p.35 · Q A1",
    };
    const { state, problems } = normalizeBookLessons([row({ questions: [typed] })]);
    expect(problems).toEqual([]);
    const lessons = lessonsFor(state, "vocabulary", 1);
    expect(lessons[0].count).toBe(1);
    const [q] = pickQuestions(state, { branch: "vocabulary", units: [1], lessonIds: [], count: 1 });
    const shaped = toQuizQuestion(q);
    expect(shaped.mode).toBe("typing");
    expect(shaped.type).toBe("elmoasser_typed");
    expect(shaped.options).toEqual([]);
    expect(shaped.correctAnswer).toBe("who");
    expect(shaped.strictCheck).toBe(true);
    expect(shaped.explanation).toBe("p.35 · relative clause");
  });

  it("skips a typed question with no answer and keeps the lesson", () => {
    const { state, problems } = normalizeBookLessons([
      row({
        questions: [
          { stem: "something", options: [], correct: "", type: "typed" },
          { stem: "fine", options: [], correct: "who", type: "typed" },
        ],
      }),
    ]);
    expect(problems).toHaveLength(1);
    // The good question still loads: one bad row must not empty a lesson.
    expect(lessonsFor(state, "vocabulary", 1)[0].count).toBe(1);
  });

  it("reports a broken row instead of loading half of it", () => {
    const { state, problems } = normalizeBookLessons([
      row({ questions: [{ stem: "no options", options: ["a"], correct: "a" }] }),
      row({ branch: "reading" }),
      row({ unit: 9 }),
    ]);
    // The bad question is reported, and the two rows that are not lessons at all
    // are reported too; the good row still loads with no questions in it.
    expect(problems.length).toBeGreaterThanOrEqual(3);
    expect(lessonsFor(state, "vocabulary", 1)[0].count).toBe(0);
  });

  it("is empty until the data arrives", () => {
    const { state, problems } = normalizeBookLessons([]);
    expect(problems).toEqual([]);
    expect(lessonsFor(state, "vocabulary", 1).every((l) => l.count === 0)).toBe(true);
  });
});

describe("book content and his own imports together", () => {
  it("shows the book lesson with its own title and both sets of questions", () => {
    const book = normalizeBookLessons([row()]).state;
    const personal = normalizeBookLessons([
      row({ title: "My own name", questions: [q("A question I added.")] }),
    ]).state;
    const merged = mergeBookAndPersonal(book, personal);
    const lesson = merged.vocabulary["1"]["lesson-1"];
    expect(lesson.title).toBe("Lesson 1 — Social Media and Self-Image");
    expect(lesson.questions).toHaveLength(2);
  });

  it("does not duplicate a question that is in both", () => {
    const book = normalizeBookLessons([row()]).state;
    const personal = normalizeBookLessons([row()]).state;
    const merged = mergeBookAndPersonal(book, personal);
    expect(merged.vocabulary["1"]["lesson-1"].questions).toHaveLength(1);
  });

  it("keeps an import in a lesson the book does not have", () => {
    const book = normalizeBookLessons([]).state;
    const personal = normalizeBookLessons([row({ unit: 3, slot: 4, title: "Mine" })]).state;
    const merged = mergeBookAndPersonal(book, personal);
    expect(merged.vocabulary["3"]["lesson-4"].title).toBe("Mine");
    expect(merged.vocabulary["3"]["lesson-4"].questions).toHaveLength(1);
  });

  it("holds two senses of one spelling in one entry", () => {
    const book = normalizeBookLessons([
      row({
        questions: [],
        words: [
          { word: "highlight", senses: [{ pos: "v", meaning: "يبرز" }], source: "p.24" },
          { word: "highlight", senses: [{ pos: "n", meaning: "لقطة بارزة" }], source: "p.24" },
        ],
      }),
    ]).state;
    const merged = mergeBookAndPersonal(book, {});
    const words = merged.vocabulary["1"]["lesson-1"].words;
    expect(words).toHaveLength(1);
    expect(words[0].senses).toHaveLength(2);
    expect(words[0].senses.map((s) => s.pos)).toEqual(["v", "n"]);
  });

  it("still treats one word written twice as one sense", () => {
    const book = normalizeBookLessons([
      row({ questions: [], words: [{ word: "bias", senses: [{ pos: "n", meaning: "تحيّز" }] }] }),
    ]).state;
    const personal = normalizeBookLessons([
      row({ questions: [], words: [{ word: "bias", senses: [{ pos: "n", meaning: "تحيّز" }] }] }),
    ]).state;
    const merged = mergeBookAndPersonal(book, personal);
    expect(merged.vocabulary["1"]["lesson-1"].words).toHaveLength(1);
    expect(merged.vocabulary["1"]["lesson-1"].words[0].senses).toHaveLength(1);
  });

  it("draws from several units at once, keeping the slots apart", () => {
    const book = normalizeBookLessons([
      row({ unit: 2, slot: 1, questions: [q("unit two, slot one")] }),
      row({ unit: 4, slot: 3, questions: [q("unit four, slot three")] }),
    ]).state;
    const merged = mergeBookAndPersonal(book, {});
    const picked = pickQuestions(merged, {
      branch: "vocabulary",
      units: [2, 4],
      lessonIds: ["2:lesson-1", "4:lesson-3"],
      count: 10,
    });
    const stems = picked.map((p) => p.stem).sort();
    expect(stems).toEqual(["unit four, slot three", "unit two, slot one"]);
  });

  it("takes a whole unit when no lesson is ticked", () => {
    const book = normalizeBookLessons([
      row({ unit: 2, slot: 1, questions: [q("a")] }),
      row({ unit: 2, slot: 2, questions: [q("b")] }),
      row({ unit: 3, slot: 1, questions: [q("c")] }),
    ]).state;
    const merged = mergeBookAndPersonal(book, {});
    const picked = pickQuestions(merged, { branch: "vocabulary", units: [2], lessonIds: [], count: 10 });
    expect(picked).toHaveLength(2);
  });
});
