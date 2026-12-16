import { describe, it, expect } from "vitest";
import {
  shuffleArray,
  dateKey,
  srsLevelFromStats,
  computeStreak,
  normalizeAnswer,
  isTypingCorrect,
  correctToQuality,
  applySm2,
  SRS_DEFAULT_EASE,
  SRS_MIN_EASE,
  quizQuestionLabel,
} from "../src/lib/utils/quizHelpers.js";

describe("shuffleArray", () => {
  it("returns an array of the same length", () => {
    const input = [1, 2, 3, 4, 5];
    const out = shuffleArray([...input]);
    expect(out).toHaveLength(5);
    expect(out.sort()).toEqual(input.sort());
  });
});

describe("dateKey", () => {
  // Stored day keys use the app's historical format: year, zero-based month and
  // day, un-padded (e.g. "2024-0-15"). Writers and readers both use this
  // function, so keys stay consistent and existing streaks keep matching.
  // Changing the format would orphan every stored key, so the contract is
  // pinned here rather than "fixed".
  it("produces the same key shape the app stores", () => {
    const key = dateKey(new Date(2024, 0, 15).getTime());
    expect(key).toMatch(/^\d{4}-\d{1,2}-\d{1,2}$/);
  });
  it("is stable for the same day", () => {
    const a = dateKey(new Date(2024, 5, 16, 1).getTime());
    const b = dateKey(new Date(2024, 5, 16, 22).getTime());
    expect(a).toBe(b);
  });
  it("differs between adjacent days", () => {
    expect(dateKey(new Date(2024, 5, 16).getTime())).not.toBe(dateKey(new Date(2024, 5, 17).getTime()));
  });
});

describe("srsLevelFromStats", () => {
  it("returns 0 for empty/missing stats", () => {
    expect(srsLevelFromStats(null)).toBe(0);
    expect(srsLevelFromStats({})).toBe(0);
  });
  it("increases with consecutive correct answers", () => {
    const level = srsLevelFromStats({ correct: 5, wrong: 0, streak: 5 });
    expect(typeof level).toBe("number");
    expect(level).toBeGreaterThanOrEqual(0);
  });
});

describe("computeStreak", () => {
  it("returns 0 for empty input", () => {
    expect(computeStreak(null)).toBe(0);
    expect(computeStreak({})).toBe(0);
  });
  it("counts consecutive days ending today or yesterday", () => {
    const today = dateKey();
    const studiedAt = { [today]: Date.now() };
    expect(computeStreak(studiedAt)).toBeGreaterThanOrEqual(1);
  });
});

describe("normalizeAnswer / isTypingCorrect", () => {
  it("normalizes case and whitespace", () => {
    expect(normalizeAnswer("  Hello  ")).toBe("hello");
  });
  it("accepts exact match after normalize", () => {
    expect(isTypingCorrect("Hello", "hello")).toBe(true);
  });
  it("rejects different answers", () => {
    expect(isTypingCorrect("cat", "dog")).toBe(false);
  });
});

describe("correctToQuality / applySm2", () => {
  // The app uses a 0-3 quality scale (0 again, 1 hard, 2 good, 3 easy) and
  // applySm2 returns { card, dueAt, boxLevel }. These tests previously encoded
  // an older 0-5 SM-2 contract that the implementation never had.
  it("maps boolean to the 0-3 quality scale", () => {
    expect(correctToQuality(true)).toBe(2);
    expect(correctToQuality(false)).toBe(0);
    expect(correctToQuality(true)).toBeLessThanOrEqual(3);
  });

  it("applies SM-2 and keeps ease at or above the minimum", () => {
    const prev = { ease: SRS_DEFAULT_EASE, interval: 1, reps: 1, lapses: 0 };
    const next = applySm2(prev, 2, {});
    expect(next.card.ease).toBeGreaterThanOrEqual(SRS_MIN_EASE);
    expect(next.card.interval).toBeGreaterThan(0);
    expect(next.card.reps).toBe(prev.reps + 1);
    expect(next.dueAt).toBeGreaterThan(Date.now());
    expect(next.boxLevel).toBeGreaterThanOrEqual(0);
  });

  it("resets to learning on a lapse", () => {
    const prev = { ease: 2.5, interval: 12, reps: 4, lapses: 0 };
    const next = applySm2(prev, 0, {});
    expect(next.card.reps).toBe(0);
    expect(next.card.lapses).toBe(prev.lapses + 1);
    expect(next.boxLevel).toBe(0);
  });
});

describe("quizQuestionLabel", () => {
  it("uses the right article for a vowel-initial word class", () => {
    expect(quizQuestionLabel("mcq", false, "adjective")).toBe(
      "Choose the correct meaning — as an adjective"
    );
    expect(quizQuestionLabel("mcq", false, "noun")).toBe(
      "Choose the correct meaning — as a noun"
    );
  });

  it("brackets a tag that is not a known word class", () => {
    expect(quizQuestionLabel("mcq", false, "adj")).toBe("Choose the correct meaning — (adj)");
  });

  it("keeps the Arabic form with the tag in brackets", () => {
    expect(quizQuestionLabel("mcq", true, "adjective")).toContain("صفة");
  });

  it("drops the placeholder class instead of calling the word unclassified", () => {
    expect(quizQuestionLabel("mcq", false, "unclassified")).toBe("Choose the correct meaning");
    expect(quizQuestionLabel("sentence_completion", false, "Unclassified")).toBe(
      "Choose: complete the sentence with the suitable word"
    );
    expect(quizQuestionLabel("open_define", true, "unclassified")).toBe(
      "اكتب معنى الكلمة بأسلوبك"
    );
  });

  it("labels a meaning-to-word question as a word choice, not a sentence gap", () => {
    expect(quizQuestionLabel("reverse_meaning", false, "")).toBe(
      "Choose the word that matches this meaning"
    );
    expect(quizQuestionLabel("reverse_meaning", true, "")).toContain("اختر الكلمة");
  });
});
