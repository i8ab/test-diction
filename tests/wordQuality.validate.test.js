import { describe, it, expect } from "vitest";
import { validateNewWord, rejectionText } from "../src/lib/utils/wordQuality.js";

const good = { word: "achieve", meaning: "يحقق", pos: "verb" };

describe("validateNewWord", () => {
  it("accepts a real word with a meaning and a part of speech", () => {
    expect(validateNewWord(good)).toEqual({ ok: true, code: null });
  });

  it("rejects the rows that actually landed: no meaning, no pos, page tokens", () => {
    expect(validateNewWord({ word: "achieve", pos: "verb" }).code).toBe("no_meaning");
    expect(validateNewWord({ word: "achieve", meaning: "يحقق" }).code).toBe("invalid_pos");
    expect(validateNewWord({ word: "DOCTYPE", meaning: "x", pos: "other" }).code).toBe("markup");
    expect(validateNewWord({ word: "html", meaning: "x", pos: "other" }).code).toBe("markup");
    expect(validateNewWord({ word: "tailwindcss", meaning: "x", pos: "other" }).code).toBe("markup");
    expect(validateNewWord({ word: "mxpdj57myeu6oonp", meaning: "x", pos: "other" }).code).toBe("random_id");
  });

  it("rejects non-words", () => {
    expect(validateNewWord({ ...good, word: "" }).code).toBe("empty_word");
    expect(validateNewWord({ ...good, word: "   " }).code).toBe("empty_word");
    expect(validateNewWord({ ...good, word: "7" }).code).toBe("digits_only");
    expect(validateNewWord({ ...good, word: "1234" }).code).toBe("digits_only");
    expect(validateNewWord({ ...good, word: "؟" }).code).toBe("no_letters");
    expect(validateNewWord({ ...good, word: "!!!" }).code).toBe("no_letters");
    expect(validateNewWord({ ...good, word: "١٢٣" }).code).toBe("digits_only");
    expect(validateNewWord({ ...good, word: "a" }).code).toBe("too_short");
    expect(validateNewWord({ ...good, word: "<div>" }).code).toBe("markup");
    expect(validateNewWord({ ...good, word: "&nbsp;" }).code).toBe("markup");
    expect(validateNewWord({ ...good, word: "https://x.co" }).code).toBe("url");
  });

  it("rejects a meaning that is the word again, and a duplicate headword", () => {
    expect(validateNewWord({ ...good, meaning: "Achieve" }).code).toBe("meaning_is_word");
    const existing = new Set(["achieve"]);
    expect(validateNewWord({ ...good, existingWords: existing }).code).toBe("duplicate");
  });

  it("accepts Arabic headwords and every known part of speech", () => {
    expect(validateNewWord({ word: "مذاكرة", meaning: "studying", pos: "noun" })).toEqual({ ok: true, code: null });
    for (const pos of ["noun", "verb", "adjective", "adverb", "preposition", "conjunction", "pronoun", "interjection", "phrase", "other", "unclassified"]) {
      expect(validateNewWord({ ...good, pos }).ok).toBe(true);
    }
  });

  it("gives every rejection a sentence the screen can show", () => {
    for (const code of ["empty_word", "too_short", "digits_only", "no_letters", "markup", "url", "random_id", "duplicate", "no_meaning", "meaning_is_word", "invalid_pos"]) {
      expect(rejectionText(code, false).length).toBeGreaterThan(5);
      expect(rejectionText(code, true).length).toBeGreaterThan(3);
    }
  });
});
