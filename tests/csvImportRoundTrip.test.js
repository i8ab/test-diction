import { describe, it, expect } from "vitest";
import { exportEntriesAsCsv } from "../src/lib/utils/csvUtils.js";
import { importEntriesFromCsv } from "../src/lib/state/entryMutations.js";

/**
 * What broke: parseCsv returns one object per row, keyed by the file's own
 * header names, while the import read each row as a positional array. r[0] was
 * undefined for every row, so every row looked like a word with no meaning and
 * the screen said "No valid rows found in that file." The app's own export
 * could not be imported back into the app.
 */

const exported = [
  {
    id: "e1",
    section: "en-ar",
    word: "apple",
    meaning: "تفاحة",
    pos: "noun",
    definition: "a fruit",
    example: "I ate an apple",
    examples: ["an apple a day"],
    synonyms: [{ word: "pome", meaning: "" }],
    antonyms: [{ word: "orange", meaning: "" }],
    addedAt: 1,
  },
  {
    id: "e2",
    section: "en-ar",
    word: "run",
    meaning: "يجري",
    pos: "verb",
    definition: "",
    example: "",
    examples: [],
    synonyms: [],
    antonyms: [],
    addedAt: 2,
  },
  {
    id: "e3",
    section: "en-ar",
    word: "quick, fast",
    meaning: 'سريع "جداً"',
    pos: "adjective",
    examples: [],
    synonyms: [],
    antonyms: [],
    addedAt: 3,
  },
];

async function runImport(text, { sectionEntries = [] } = {}) {
  let saved = null;
  const toasts = [];
  await importEntriesFromCsv({
    file: { text: async () => text },
    section: "en-ar",
    sectionEntries,
    accountCode: "acc-1",
    name: "Tester",
    cfg: { shortLabel: "EN", wordFont: "", wordDir: "ltr" },
    isAr: false,
    persistEntries: async (fn) => {
      saved = fn(sectionEntries);
    },
    showToast: (m) => toasts.push(String(m)),
    setImporting: () => {},
  });
  return { saved, toasts };
}

describe("CSV import reads the file this app exports", () => {
  it("imports every row of an exported file", async () => {
    const { saved, toasts } = await runImport(exportEntriesAsCsv(exported));
    expect(saved).toHaveLength(3);
    const apple = saved.find((e) => e.word === "apple");
    expect(apple.meaning).toBe("تفاحة");
    expect(apple.pos).toBe("noun");
    expect(apple.definition).toBe("a fruit");
    expect(apple.example).toBe("I ate an apple");
    expect(apple.examples).toEqual(["an apple a day"]);
    expect(apple.synonyms.map((p) => p.word)).toEqual(["pome"]);
    expect(apple.antonyms.map((p) => p.word)).toEqual(["orange"]);
    expect(toasts[0]).toContain("Imported 3");
  });

  it("keeps commas and quotes inside a field", async () => {
    const { saved } = await runImport(
      exportEntriesAsCsv([exported[2]])
    );
    expect(saved).toHaveLength(1);
    expect(saved[0].word).toBe("quick, fast");
    expect(saved[0].meaning).toBe('سريع "جداً"');
  });

  it("gives every imported row a fresh id instead of the exported one", async () => {
    const { saved } = await runImport(exportEntriesAsCsv(exported));
    expect(saved.map((e) => e.id)).not.toContain("e1");
    expect(new Set(saved.map((e) => e.id)).size).toBe(3);
  });

  it("skips a word the section already has", async () => {
    const { saved, toasts } = await runImport(exportEntriesAsCsv([exported[0]]), {
      sectionEntries: [{ id: "old", word: "apple", meaning: "x", section: "en-ar" }],
    });
    expect(saved).toBeNull();
    expect(toasts[0]).toContain("already in your dictionary");
  });

  it("reads a file with no header line by position", async () => {
    const { saved } = await runImport("banana,موزة\ncherry,كرزة\n");
    expect(saved.map((e) => e.word)).toEqual(["banana", "cherry"]);
    expect(saved[0].meaning).toBe("موزة");
    expect(saved[0].pos).toBe("unclassified");
  });

  it("records an unknown part of speech as unclassified instead of dropping the row", async () => {
    const { saved } = await runImport("word,meaning,pos\nbook,كتاب,Martian\n");
    expect(saved).toHaveLength(1);
    expect(saved[0].pos).toBe("unclassified");
  });

  it("still refuses a row with no meaning", async () => {
    const { saved, toasts } = await runImport("word,meaning\napple,\nbanana,موزة\n");
    expect(saved.map((e) => e.word)).toEqual(["banana"]);
    expect(toasts[0]).toContain("Imported 1");
  });
});
