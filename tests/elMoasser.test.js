import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  parseImport,
  importLesson,
  loadElMoasser,
  saveElMoasser,
  lessonsFor,
  pickQuestions,
  toQuizQuestion,
} from "../src/lib/state/elMoasser.js";

const lessonFile = (over = {}) => ({
  branch: "vocabulary",
  unit: 1,
  lesson: "Lesson 1 — Work",
  questions: [
    { stem: "He is known for his ____.", options: ["resilience", "resilient", "resiliently", "resiling"], correct: "resilience", explanation: "After 'his' we need a noun.", source: "p.12 q3" },
    { stem: "She handled it ____.", options: ["resilience", "resilient", "resiliently", "resilientness"], correct: "resiliently", explanation: "Adverb after a verb.", source: "p.12 q4" },
  ],
  ...over,
});

describe("reading an import file", () => {
  it("accepts a well-formed lesson", () => {
    const r = parseImport(JSON.stringify(lessonFile()));
    expect(r.ok).toBe(true);
    expect(r.payload.questions).toHaveLength(2);
    expect(r.payload.questions[0].correct).toBe("resilience");
  });

  it("refuses a question whose answer is not one of its options", () => {
    const bad = lessonFile();
    bad.questions[0].correct = "resilence";
    const r = parseImport(JSON.stringify(bad));
    expect(r.ok).toBe(false);
    expect(r.error).toContain("Question 1");
  });

  it("refuses a file with the wrong number of options", () => {
    const bad = lessonFile();
    bad.questions[1].options = ["a", "b", "c"];
    expect(parseImport(JSON.stringify(bad)).ok).toBe(false);
  });

  it("refuses a unit outside 1..5 and an unknown branch", () => {
    expect(parseImport(JSON.stringify(lessonFile({ unit: 9 }))).ok).toBe(false);
    expect(parseImport(JSON.stringify(lessonFile({ branch: "reading" }))).ok).toBe(false);
  });

  it("refuses text that is not JSON at all", () => {
    expect(parseImport("Unit 1: hello").ok).toBe(false);
  });

  it("accepts an index instead of the answer text", () => {
    const byIndex = lessonFile();
    byIndex.questions = [{ stem: "Pick one", options: ["a", "b", "c", "d"], correctIndex: 2 }];
    const r = parseImport(JSON.stringify(byIndex));
    expect(r.ok).toBe(true);
    expect(r.payload.questions[0].correct).toBe("c");
  });
});

describe("importing a lesson", () => {
  it("is idempotent: the same file twice does not duplicate", () => {
    const parsed = parseImport(JSON.stringify(lessonFile())).payload;
    const once = importLesson({}, parsed);
    const twice = importLesson(once.state, parsed);
    expect(once.added).toBe(2);
    expect(twice.added).toBe(0);
    expect(twice.updated).toBe(2);
    expect(twice.total).toBe(2);
    expect(lessonsFor(twice.state, "vocabulary", 1).find((l) => l.title === "Lesson 1 — Work").count).toBe(2);
  });

  it("never touches another lesson, unit or branch", () => {
    const v1 = parseImport(JSON.stringify(lessonFile())).payload;
    const g2 = parseImport(JSON.stringify(lessonFile({ branch: "grammar", unit: 2, lesson: "Grammar 1" }))).payload;
    let state = importLesson({}, v1).state;
    state = importLesson(state, g2).state;
    const before = lessonsFor(state, "vocabulary", 1).find((l) => l.title === "Lesson 1 — Work").count;
    // Import a different lesson of the same unit.
    const v1b = parseImport(JSON.stringify(lessonFile({ lesson: "Lesson 2 — Study" }))).payload;
    state = importLesson(state, v1b).state;
    expect(lessonsFor(state, "vocabulary", 1).find((l) => l.title === "Lesson 1 — Work").count).toBe(before);
    expect(lessonsFor(state, "grammar", 2).find((l) => l.title === "Grammar 1").count).toBe(2);
  });

  it("updates a question that changed instead of adding a second copy", () => {
    const first = parseImport(JSON.stringify(lessonFile())).payload;
    const state = importLesson({}, first).state;
    const edited = parseImport(JSON.stringify(lessonFile())).payload;
    edited.questions[0].explanation = "Noun after a possessive.";
    const r = importLesson(state, edited);
    expect(r.total).toBe(2);
    const stored = lessonsFor(r.state, "vocabulary", 1).find((l) => l.title === "Lesson 1 — Work");
    expect(stored.count).toBe(2);
  });
});

describe("drawing a session", () => {
  const build = () => {
    let state = importLesson({}, parseImport(JSON.stringify(lessonFile())).payload).state;
    state = importLesson(state, parseImport(JSON.stringify(lessonFile({ lesson: "Lesson 2 — Study" }))).payload).state;
    return state;
  };

  it("draws only from the chosen lessons", () => {
    const state = build();
    const picked = pickQuestions(state, { branch: "vocabulary", unit: 1, lessonIds: ["lesson-1"], count: 10 });
    expect(picked).toHaveLength(2);
    expect(picked.every((q) => q.lessonTitle === "Lesson 1 — Work")).toBe(true);
  });

  it("takes several lessons and respects the count", () => {
    const state = build();
    const picked = pickQuestions(state, { branch: "vocabulary", unit: 1, lessonIds: ["lesson-1", "lesson-2"], count: 3 });
    expect(picked).toHaveLength(3);
  });

  it("returns nothing for a lesson with no questions", () => {
    const state = build();
    expect(pickQuestions(state, { branch: "vocabulary", unit: 5, lessonIds: [], count: 10 })).toEqual([]);
  });

  it("asks a stored question in the shape the quiz runner takes", () => {
    const state = build();
    const [q] = pickQuestions(state, { branch: "vocabulary", unit: 1, lessonIds: [], count: 1 });
    const shaped = toQuizQuestion(q);
    expect(shaped.mode).toBe("mcq");
    expect(shaped.options).toHaveLength(4);
    expect(shaped.options).toContain(shaped.correct);
    expect(shaped.type).toBe("elmoasser");
  });
});

describe("storing on the device", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", {
      _d: {},
      getItem(k) { return this._d[k] ?? null; },
      setItem(k, v) { this._d[k] = String(v); },
      removeItem(k) { delete this._d[k]; },
    });
  });

  it("survives a save and a load", () => {
    const parsed = parseImport(JSON.stringify(lessonFile())).payload;
    const { state } = importLesson({}, parsed);
    expect(saveElMoasser("abc", state)).toBe(true);
    const back = loadElMoasser("abc");
    expect(lessonsFor(back, "vocabulary", 1).find((l) => l.title === "Lesson 1 — Work").count).toBe(2);
  });

  it("reads as empty when nothing is stored or the store is broken", () => {
    expect(lessonsFor(loadElMoasser("nobody"), "vocabulary", 1).every((l) => l.count === 0)).toBe(true);
    vi.stubGlobal("localStorage", { getItem() { throw new Error("nope"); }, setItem() { throw new Error("nope"); } });
    expect(() => loadElMoasser("abc")).not.toThrow();
  });
});

describe("lesson slots and question types", () => {
  it("always shows four lessons in a unit, empty ones included", () => {
    const lessons = lessonsFor({}, "vocabulary", 3);
    expect(lessons).toHaveLength(4);
    expect(lessons.every((l) => l.count === 0 && l.title === `Lesson ${lessons.indexOf(l) + 1}`)).toBe(true);
  });

  it("puts a lesson in the slot its title names", () => {
    const parsed = parseImport(JSON.stringify(lessonFile({ lesson: "Lesson 3 — Grammar in use" }))).payload;
    const { state } = importLesson({}, parsed);
    expect(lessonsFor(state, "vocabulary", 1).find((l) => l.title === "Lesson 3 — Grammar in use").count).toBe(2);
  });

  it("keeps the book's question type and its passage", () => {
    const file = lessonFile({ questions: [
      { stem: "Choose the correct form.", options: ["a", "b", "c", "d"], correct: "a", type: "mcq", explanation: "e", source: "p.1" },
      { stem: "Complete: He ____ hard.", options: ["works", "work", "working", "worked"], correct: "works", type: "complete", explanation: "third person", source: "p.2" },
      { stem: "What does the writer suggest?", options: ["a", "b", "c", "d"], correct: "b", type: "passage", passage: "A short passage from the book.", explanation: "e", source: "p.3" },
    ] });
    const parsed = parseImport(JSON.stringify(file)).payload;
    const { state } = importLesson({}, parsed);
    const [q1, q2, q3] = pickQuestions(state, { branch: "vocabulary", unit: 1, lessonIds: ["lesson-1"], count: 10 });
    const byStem = Object.fromEntries([q1, q2, q3].map((q) => [q.stem, q]));
    expect(byStem["Complete: He ____ hard."].type).toBe("complete");
    expect(byStem["What does the writer suggest?"].type).toBe("passage");
    expect(byStem["What does the writer suggest?"].passage).toContain("short passage");
  });

  it("imports a vocabulary lesson's words with their families", () => {
    const file = { branch: "vocabulary", unit: 2, lesson: "Lesson 1 — Work", words: [
      { word: "resilience", pos: "noun", meaning: "مرونة", family: [{ word: "resilient", pos: "adjective", meaning: "مرن" }] },
    ], questions: [] };
    const parsed = parseImport(JSON.stringify(file));
    expect(parsed.ok).toBe(true);
    const { state } = importLesson({}, parsed.payload);
    const lesson = lessonsFor(state, "vocabulary", 2).find((l) => l.title === "Lesson 1 — Work");
    expect(lesson.wordCount).toBe(1);
  });

  it("combines lessons across units when asked to", () => {
    let state = importLesson({}, parseImport(JSON.stringify(lessonFile())).payload).state;
    state = importLesson(state, parseImport(JSON.stringify(lessonFile({ unit: 2, lesson: "Lesson 1 — Unit two" }))).payload).state;
    const picked = pickQuestions(state, { branch: "vocabulary", units: [1, 2], lessonIds: ["1:lesson-1", "2:lesson-1"], count: 10 });
    expect(picked).toHaveLength(4);
    expect(new Set(picked.map((q) => q.unit))).toEqual(new Set([1, 2]));
  });
});
