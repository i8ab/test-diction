import { describe, it, expect } from "vitest";
import {
  applySm2,
  entryLevel,
  getCardState,
  srsCardLevel,
  srsLevelFromStats,
} from "./quizHelpers";

const prefs = { learningMinutes: 10, graduatingDays: 1, easyBonus: 1.3, hardFactor: 1.2 };

describe("entryLevel", () => {
  it("falls back to accuracy for a word the scheduler has never seen", () => {
    const stats = { correct: 9, total: 10, streak: 4 };
    expect(entryLevel("w1", {}, { w1: stats })).toBe(srsLevelFromStats(stats));
  });

  it("treats an unknown word as level 0", () => {
    expect(entryLevel("missing", {}, {})).toBe(0);
  });

  it("follows the card, not the accuracy counter, once a card exists", () => {
    // Nine right out of ten reads as a strong word by accuracy alone.
    const stats = { correct: 9, total: 10, streak: 4 };
    const lapsed = { ease: 1.3, interval: 0, reps: 0, lapses: 4, dueAt: Date.now() };
    expect(entryLevel("w1", { w1: lapsed }, { w1: stats })).toBe(0);
  });

  it("keeps a fresh card above the accuracy floor", () => {
    // One correct answer is not enough for the accuracy model (total < 2 → 0),
    // but the scheduler already put the word a day out.
    const stats = { correct: 1, total: 1, streak: 1 };
    const card = applySm2(null, 2, prefs).card;
    expect(srsLevelFromStats(stats)).toBe(0);
    expect(entryLevel("w1", { w1: card }, { w1: stats })).toBe(2);
  });

  it("agrees with the box level applySm2 reports", () => {
    let card = null;
    for (const q of [2, 2, 2, 3, 2]) {
      const step = applySm2(card, q, prefs);
      card = step.card;
      expect(srsCardLevel(card)).toBe(step.boxLevel);
    }
  });

  it("shows a legacy word at the level getCardState would seed it from", () => {
    const stats = { correct: 6, total: 7, streak: 3 };
    const seeded = getCardState("w1", {}, { w1: stats }, {});
    const seededLevel = srsCardLevel(seeded);
    const accuracyLevel = srsLevelFromStats(stats);
    // The two models are bridged, so a legacy word cannot jump a level the
    // moment it is first quizzed through the new path.
    expect(Math.abs((seededLevel ?? 0) - accuracyLevel)).toBeLessThanOrEqual(1);
  });
});
