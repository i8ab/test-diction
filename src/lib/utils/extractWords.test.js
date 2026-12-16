import { describe, it, expect } from "vitest";
import { extractWords, normalizeWord, tokenizeText } from "./extractWords";

const entries = [
  { word: "brave", section: "en-ar" },
  { word: "Curious", section: "en-ar" },
  { word: "مدرسة", section: "ar-ar" },
  { word: "أمل", section: "ar-ar" },
];

describe("normalizeWord", () => {
  it("lowercases Latin and strips Arabic diacritics", () => {
    expect(normalizeWord("BRAVE")).toBe("brave");
    expect(normalizeWord("مَدْرَسَة")).toBe("مدرسة");
  });
  it("treats alef variants as the same letter", () => {
    expect(normalizeWord("أمل")).toBe(normalizeWord("امل"));
  });
});

describe("tokenizeText", () => {
  it("keeps apostrophes and drops punctuation and digits", () => {
    expect(tokenizeText("Don't stop, 2026!")).toEqual(["Don't", "stop"]);
  });
  it("splits Arabic text into words", () => {
    expect(tokenizeText("ذهبت إلى المدرسة")).toEqual(["ذهبت", "إلى", "المدرسة"]);
  });
  it("drops single letters", () => {
    expect(tokenizeText("a brave b")).toEqual(["brave"]);
  });
});

describe("extractWords", () => {
  it("splits words into known and missing, in first-appearance order", () => {
    const r = extractWords("brave curious dragon brave", entries, "en-ar");
    expect(r.inDictionary).toEqual(["brave", "Curious"]);
    expect(r.missing).toEqual(["dragon"]);
    expect(r.uniqueWords).toBe(3);
    expect(r.totalWords).toBe(4);
  });
  it("matches Arabic words regardless of diacritics or alef form", () => {
    const r = extractWords("ذهبت إلى المدرسة مع أمل", entries, "ar-ar");
    expect(r.inDictionary).toEqual(["مدرسة", "أمل"]);
    // "إلى" and "مع" are function words and are dropped, not reported missing.
    expect(r.missing).toEqual(["ذهبت"]);
  });
  it("drops English function words from both groups", () => {
    const r = extractWords("the brave student was in a dragon", entries, "en-ar");
    expect(r.inDictionary).toEqual(["brave"]);
    expect(r.missing).toEqual(["student", "dragon"]);
  });
  it("returns empty groups for empty text", () => {
    const r = extractWords("", entries, "en-ar");
    expect(r.inDictionary).toEqual([]);
    expect(r.missing).toEqual([]);
    expect(r.uniqueWords).toBe(0);
  });
  it("ignores other sections when a section is given", () => {
    const r = extractWords("مدرسة brave", entries, "en-ar");
    expect(r.inDictionary).toEqual(["brave"]);
    expect(r.missing).toEqual(["مدرسة"]);
  });
});

describe("the extractor does not offer junk as vocabulary", () => {
  it("drops page markup, stylesheet names and id fragments from a page dump", () => {
    const text =
      "She stayed resilient and concise. <!DOCTYPE html> html tailwindcss mxpdj57myeu6oonp rtl meta";
    const res = extractWords(text, [], "en-ar");
    for (const junk of ["DOCTYPE", "html", "tailwindcss", "rtl", "meta", "mxpdj", "myeu", "oonp"]) {
      expect(res.missing.map((w) => w.toLowerCase())).not.toContain(junk.toLowerCase());
    }
    expect(res.missing.map((w) => w.toLowerCase())).toContain("stayed");
  });

  it("still finds ordinary words on both sides", () => {
    const res = extractWords("resilient students revise quietly مذاكرة", [], "en-ar");
    const missing = res.missing.map((w) => w.toLowerCase());
    expect(missing).toContain("resilient");
    expect(missing).toContain("students");
    expect(missing).toContain("مذاكرة");
  });
});
