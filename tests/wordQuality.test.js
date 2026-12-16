import { describe, it, expect } from "vitest";
import { entryHasMeaning, hasText, wordsWithoutMeaning, looksLikeWordCandidate } from "../src/lib/utils/wordQuality.js";
import { buildQuiz, selectQuizEntries } from "../src/lib/utils/quizHelpers.js";

const bare = { id: "j1", word: "DOCTYPE", section: "en-ar", meaning: "", pos: "" };
const spaced = { id: "j2", word: "html", section: "en-ar", meaning: "   ", pos: "" };
const real = { id: "r1", word: "house", section: "en-ar", meaning: "منزل", pos: "noun" };
const senseOnly = {
  id: "r2",
  word: "run",
  section: "en-ar",
  meaning: "",
  pos: "",
  senses: [{ meaning: "يجري", pos: "verb" }],
};

describe("a word without a meaning", () => {
  it("is not treated as an entry with a meaning", () => {
    expect(entryHasMeaning(bare)).toBe(false);
    expect(entryHasMeaning(spaced)).toBe(false);
    expect(entryHasMeaning(real)).toBe(true);
    expect(entryHasMeaning(senseOnly)).toBe(true);
    expect(hasText("  ")).toBe(false);
    expect(hasText("منزل")).toBe(true);
  });

  it("never enters a quiz selection", () => {
    const entries = [bare, spaced, real, senseOnly];
    const picked = selectQuizEntries(entries, new Set(entries.map((e) => e.id)), {}, 0, "both");
    expect(picked.map((e) => e.id)).toEqual(["r1", "r2"]);
  });

  it("produces no quiz at all when every word lacks a meaning", () => {
    expect(buildQuiz([bare, spaced], [bare, spaced], "mcq")).toEqual([]);
    expect(buildQuiz([bare], [bare, real], "cloze").every((q) => q.entryId !== "j1")).toBe(true);
  });

  it("is named by the add guard", () => {
    expect(wordsWithoutMeaning([bare, real, spaced]).map((w) => w.id)).toEqual(["j1", "j2"]);
  });
});

describe("a scraped page does not become vocabulary", () => {
  const junk = [
    "lang", "dir", "charset", "UTF", "viewport", "translateY",
    "querySelectorAll", "getElementById", "classList", "forEach",
    "onclick", "playSong", "nextPage", "stylesheet", "px", "bg", "vercel",
    "jsdelivr", "Poppins",
  ];
  for (const w of junk) {
    it(`refuses ${w}`, () => {
      expect(looksLikeWordCandidate(w)).toBe(false);
    });
  }
  const words = ["content", "special", "add", "remove", "text", "alert", "hello", "الغرفة", "beautiful"];
  for (const w of words) {
    it(`still accepts ${w}`, () => {
      expect(looksLikeWordCandidate(w)).toBe(true);
    });
  }
});
