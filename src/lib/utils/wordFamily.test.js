import { describe, it, expect } from "vitest";
import { familyStem, familyMembers, cleanFamily, familySuggestions } from "./wordFamily.js";

describe("the root a word is built on", () => {
  it("puts the three forms of resilience on one root", () => {
    expect(familyStem("resilience")).toBe("resili");
    expect(familyStem("resilient")).toBe("resili");
    expect(familyStem("resiliently")).toBe("resili");
  });

  it("handles a y that turns into i", () => {
    expect(familyStem("happy")).toBe(familyStem("happiness"));
    expect(familyStem("study")).toBe(familyStem("studies"));
    expect(familyStem("studied")).toBe(familyStem("study"));
  });

  it("leaves a short word alone", () => {
    expect(familyStem("go")).toBe("go");
    expect(familyStem("")).toBe("");
  });
});

describe("the family stored on an entry", () => {
  it("is empty for a word that has none", () => {
    expect(familyMembers({ word: "resilience" })).toEqual([]);
    expect(familyMembers(null)).toEqual([]);
  });

  it("drops blanks, duplicates and the word itself", () => {
    const entry = {
      word: "resilience",
      family: [
        { id: "a", word: "resilient", pos: "adjective", meaning: "مرن" },
        { id: "b", word: " Resilient ", pos: "adjective" },
        { id: "c", word: "   ", pos: "noun" },
        { id: "d", word: "resilience", pos: "noun" },
        { id: "e", word: "resiliently", pos: "adverb" },
      ],
    };
    expect(familyMembers(entry)).toEqual([
      { id: "a", word: "resilient", pos: "adjective", meaning: "مرن" },
      { id: "e", word: "resiliently", pos: "adverb", meaning: "" },
    ]);
  });

  it("cleans what the form hands to the save", () => {
    expect(cleanFamily([{ word: " resilient ", pos: "adjective", meaning: " مرن " }, { word: "" }])).toEqual([
      { id: "", word: "resilient", pos: "adjective", meaning: "مرن" },
    ]);
  });
});

describe("suggesting family members he already has", () => {
  const entries = [
    { word: "resilient", pos: "adjective", section: "en-ar" },
    { word: "resiliently", pos: "adverb", section: "en-ar" },
    { word: "resilience", pos: "noun", section: "en-ar" },
    { word: "busy", pos: "adjective", section: "en-ar" },
    { word: "business", pos: "noun", section: "en-ar" },
    { word: "resilient", pos: "adjective", section: "ar-ar" },
  ];

  it("offers the forms of the same root that he already holds", () => {
    const out = familySuggestions("resilience", entries, { section: "en-ar" }).map((s) => s.word);
    expect(out).toEqual(["resilient", "resiliently"]);
  });

  it("does not offer the word itself", () => {
    const out = familySuggestions("resilient", entries, { section: "en-ar" }).map((s) => s.word);
    expect(out).not.toContain("resilient");
  });

  it("keeps business away from busy", () => {
    const out = familySuggestions("business", entries, { section: "en-ar" }).map((s) => s.word);
    expect(out).not.toContain("busy");
  });

  it("stays inside the section", () => {
    const out = familySuggestions("resilience", entries, { section: "ar-ar" }).map((s) => s.word);
    expect(out).toEqual(["resilient"]);
    expect(out).not.toContain("resiliently");
  });
});
