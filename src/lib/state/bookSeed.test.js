import { describe, it, expect } from "vitest";
import book from "../../data/elMoasser/book.json";
import { buildBookEntries, bookLessonPlan, bookEntryId, planBookSync, bookWordKey, deriveBookEntries, planBookSeed } from "./bookSeed";

const unitIdByNumber = new Map([[1, "u1"], [2, "u2"], [3, "u3"], [4, "u4"], [5, "u5"]]);
const entries = buildBookEntries({ unitIdByNumber });

describe("the book as his own entries", () => {
  it("carries every word the book prints, one entry per headword per part of speech", () => {
    const source = book.lessons.reduce((n, l) => n + (l.words || []).length, 0);
    expect(entries.length).toBe(source);
    expect(source).toBe(1741);
    const ids = new Set(entries.map((e) => e.id));
    expect(ids.size).toBe(entries.length);
  });

  it("puts the same headword with the same part of speech in one entry, meanings inside it", () => {
    for (const l of book.lessons) {
      const seen = new Set();
      for (const w of l.words || []) {
        const key = `${w.word}|${w.part_of_speech}`;
        expect(seen.has(key)).toBe(false);
        seen.add(key);
      }
    }
    const withSeveral = entries.filter((e) => (e.senses || []).length > 1);
    expect(withSeveral.length).toBeGreaterThan(0);
  });

  it("gives every entry the book's unit and lesson and no section", () => {
    for (const e of entries) {
      expect(e.unitId).toMatch(/^u[1-5]$/);
      expect(e.lessonId).toMatch(/^book:u[1-5]:l[1-4]$/);
      expect(e.sectionId).toBeUndefined();
      expect(e.section).toBe("academic");
      expect(e.addedBy).toBe("book");
    }
  });

  it("counts per unit what the dataset says", () => {
    const per = {};
    for (const e of entries) per[e.unitId] = (per[e.unitId] || 0) + 1;
    expect(per).toEqual({ u1: 372, u2: 344, u3: 353, u4: 348, u5: 324 });
  });

  it("counts per lesson what the book prints", () => {
    for (const lesson of book.lessons.filter((l) => (l.words || []).length)) {
      const count = entries.filter((e) => e.lessonId === `book:u${lesson.unit}:l${lesson.slot}`).length;
      expect(count).toBe((lesson.words || []).length);
    }
    const plan = bookLessonPlan();
    expect(plan.length).toBe(20);
    expect(plan[0].title).toBe("1.1 Social Media and Self-Image");
  });

  it("keeps each word's derivatives inside the entry", () => {
    const withFamily = entries.filter((e) => (e.family || []).length);
    expect(withFamily.length).toBeGreaterThan(100);
    for (const e of withFamily) {
      for (const d of e.family) expect(typeof d.word).toBe("string");
    }
  });

  it("builds a stable id from where the word sits, so a re-run cannot duplicate it", () => {
    expect(bookEntryId({ unit: 1, slot: 2, word: "Bias", pos: "n" })).toBe("book:u1:l2:bias:n");
    const again = buildBookEntries({ unitIdByNumber });
    expect(again.map((e) => e.id)).toEqual(entries.map((e) => e.id));
  });

  it("carries every question with an answer that is one of its options", () => {
    const questions = book.lessons.flatMap((l) => l.questions || []);
    expect(questions.length).toBe(2115);
    for (const q of questions) {
      if (q.type === "typed") expect(q.correct).toBeTruthy();
      else expect(q.options.includes(q.correct)).toBe(true);
      expect(q.instruction).toBeTruthy();
    }
  });
});

describe("meanings with printed glosses", () => {
  it("keeps the headword's Arabic once and the glosses beside it, never the same gloss twice", () => {
    for (const e of entries) {
      for (const s of e.senses || []) {
        const glosses = Array.isArray(s.glosses) ? s.glosses : [];
        expect(glosses.includes(s.meaning)).toBe(false);
        expect(new Set(glosses).size).toBe(glosses.length);
      }
    }
  });
});

describe("adding the book to his store without doubling it", () => {
  const key = (e) => ({ unit: e.bookUnit, lessonId: e.lessonId, word: e.word, pos: e.pos });

  it("offers every word once when his store is empty", () => {
    const { add } = planBookSync({ entries: [], unitIdByNumber });
    expect(add.length).toBe(1741);
  });

  it("offers nothing when the store already holds the book, whatever ids it gave them", () => {
    const stored = buildBookEntries({ unitIdByNumber }).map((e) => ({ ...e, id: `legacy-${e.id}` }));
    const { add } = planBookSync({ entries: stored, unitIdByNumber });
    expect(add.length).toBe(0);
  });

  it("adds only what is missing from a partial store", () => {
    const all = buildBookEntries({ unitIdByNumber });
    const { add } = planBookSync({ entries: all.slice(0, 1500), unitIdByNumber });
    expect(add.length).toBe(1741 - 1500);
  });

  it("never offers a word he deleted, by its id or by its key", () => {
    const all = buildBookEntries({ unitIdByNumber });
    const first = all[0];
    const overlay = { deleted: { [first.id]: Date.now() }, edited: {} };
    const { add } = planBookSync({ entries: [], unitIdByNumber, overlay });
    expect(add.find((e) => e.id === first.id)).toBeUndefined();
    expect(add.length).toBe(1740);
    const byKey = { deleted: { [bookWordKey(key(all[1]))]: Date.now() }, edited: {} };
    const second = planBookSync({ entries: [], unitIdByNumber, overlay: byKey });
    expect(second.add.find((e) => e.word === all[1].word && e.pos === all[1].pos && e.lessonId === all[1].lessonId)).toBeUndefined();
  });
});

describe("what he did to a book word", () => {
  it("shows his edit in place of the book's own gloss", () => {
    const first = entries.find((e) => e.word === "absolute" && e.pos === "adj");
    const overlay = { edited: { [first.id]: { meaning: "بشكل بات — اختبار", __at: Date.now() } }, deleted: {} };
    const shown = deriveBookEntries({ unitIdByNumber, overlay });
    const got = shown.find((e) => e.id === first.id);
    expect(got.meaning).toBe("بشكل بات — اختبار");
    expect(got.word).toBe(first.word);
    expect(shown.length).toBe(entries.length);
  });

  it("drops a word he deleted and leaves every other word as the book prints it", () => {
    const first = entries.find((e) => e.word === "absolute" && e.pos === "adj");
    const overlay = { edited: {}, deleted: { [first.id]: Date.now() } };
    const shown = deriveBookEntries({ unitIdByNumber, overlay });
    expect(shown.find((e) => e.id === first.id)).toBeUndefined();
    expect(shown.length).toBe(entries.length - 1);
    const untouched = entries.find((e) => e.id !== first.id && e.word === "acquaintance");
    const other = shown.find((e) => e.id === untouched.id);
    expect(other.meaning).toBe(untouched.meaning);
  });

  it("keeps his edit even when a newer book file would say something else", () => {
    const first = entries.find((e) => e.word === "absolute" && e.pos === "adj");
    const overlay = { edited: { [first.id]: { meaning: "معناي أنا" } }, deleted: {} };
    const { update, add } = planBookSeed({
      entries: entries.filter((e) => e.id !== first.id),
      unitIdByNumber,
      overlay,
    });
    expect(add.find((e) => e.id === first.id)).toBeUndefined();
    expect(update.find((e) => e.id === first.id)).toBeUndefined();
  });
});
