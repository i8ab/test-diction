import { describe, it, expect, beforeEach } from "vitest";
import {
  applySm2,
  srsCardLevel,
  SRS_DEFAULT_EASE,
} from "../src/lib/utils/quizHelpers.js";
import { grantQuizCorrect, grantSrsPromote, loadXp } from "../src/lib/state/xp.js";
import { ACHIEVEMENT_SECTIONS, evaluateAchievements } from "../src/lib/state/achievements.js";
import { recordSrsAnswer, applyProgressAchievements } from "../src/lib/state/entryProgress.js";

const PREFS = { learningMinutes: 10, graduatingDays: 1, easyBonus: 1.3, hardFactor: 1.2 };

beforeEach(() => {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };
});

describe("a correct answer promotes, a wrong one demotes", () => {
  it("starts a new word in relearning and graduates it to one day", () => {
    const first = applySm2(null, 2, PREFS);
    expect(first.card.reps).toBe(1);
    expect(first.card.interval).toBe(1);
    expect(first.card.lapses).toBe(0);
    expect(first.boxLevel).toBe(2);
  });

  it("grows the interval on each further correct answer", () => {
    let card = null;
    const intervals = [];
    for (let i = 0; i < 4; i++) {
      const r = applySm2(card, 2, PREFS);
      card = r.card;
      intervals.push(card.interval);
    }
    expect(intervals).toEqual([...intervals].sort((a, b) => a - b));
    expect(new Set(intervals).size).toBe(intervals.length);
    expect(intervals[intervals.length - 1]).toBeGreaterThan(intervals[0]);
  });

  it("never shortens the interval on a correct answer", () => {
    let card = { ease: SRS_DEFAULT_EASE, interval: 21, reps: 5, lapses: 0, dueAt: 0 };
    for (const q of [1, 2, 3]) {
      const r = applySm2(card, q, PREFS);
      expect(r.card.interval).toBeGreaterThanOrEqual(card.interval);
      card = r.card;
    }
  });

  it("drops a lapsed word back to relearning and counts the lapse", () => {
    const card = { ease: 2.5, interval: 21, reps: 6, lapses: 2, dueAt: 0 };
    const r = applySm2(card, 0, PREFS);
    expect(r.card.interval).toBe(0);
    expect(r.card.reps).toBe(0);
    expect(r.card.lapses).toBe(3);
    expect(r.boxLevel).toBe(0);
    expect(srsCardLevel(r.card)).toBe(0);
    const dueIn = r.dueAt - Date.now();
    expect(dueIn).toBeGreaterThan(9 * 60 * 1000);
    expect(dueIn).toBeLessThanOrEqual(10 * 60 * 1000 + 1000);
  });

  it("does not lower ease below the floor", () => {
    let card = null;
    for (let i = 0; i < 12; i++) card = applySm2(card, 0, PREFS).card;
    expect(card.ease).toBeGreaterThanOrEqual(1.3);
  });
});

describe("XP for a word is earned once", () => {
  it("grants quiz XP for a word once, even across days", () => {
    const first = grantQuizCorrect("acct", "w1");
    expect(first.granted).toBe(true);
    const second = grantQuizCorrect("acct", "w1");
    expect(second.granted).toBe(false);
    expect(loadXp("acct").total).toBe(first.amount);
  });

  it("grants a promote reward once per box, not on every return to it", () => {
    expect(grantSrsPromote("acct", "w1", 2)[0].granted).toBe(true);
    expect(grantSrsPromote("acct", "w1", 2)[0].granted).toBe(false);
    expect(grantSrsPromote("acct", "w1", 3)[0].granted).toBe(true);
  });
});

describe("achievements fire once at their threshold", () => {
  const studySec = ACHIEVEMENT_SECTIONS.find((s) => s.metric === "studied");

  it("does not re-fire a level already in the account", () => {
    const threshold = studySec.levels[0].threshold;
    const account = {
      studied: Array.from({ length: threshold }, (_, i) => `w${i}`),
      achievements: [studySec.levels[0].id],
      quizHistory: [],
      favorites: [],
    };
    const newly = evaluateAchievements(account);
    expect(newly).not.toContain(studySec.levels[0].id);
  });

  it("fires the next level when its threshold is crossed", () => {
    const lv1 = studySec.levels[0];
    const lv2 = studySec.levels[1];
    const account = {
      studied: Array.from({ length: lv2.threshold }, (_, i) => `w${i}`),
      achievements: [lv1.id],
      quizHistory: [],
      favorites: [],
    };
    expect(evaluateAchievements(account)).toEqual([lv2.id]);
  });
});

describe("the box that moves is the box the person sees", () => {
  const masteredSec = ACHIEVEMENT_SECTIONS.find((s) => s.metric === "mastered");

  it("counts mastery from the scheduler card, not the accuracy counter", () => {
    const lapsed = {
      code: "acct",
      studied: [],
      quizHistory: [],
      favorites: [],
      achievements: [],
      studiedAt: {},
      srsStats: { w1: { correct: 12, total: 12 } },
      srsCards: { w1: { ease: 1.3, interval: 0, reps: 0, lapses: 3, dueAt: 0 } },
    };
    const afterLapse = applyProgressAchievements(lapsed, "acct");
    expect(afterLapse.achievements || []).not.toContain(masteredSec.levels[0].id);

    const mastered = {
      ...lapsed,
      achievements: [],
      srsCards: { w1: { ease: 2.5, interval: 30, reps: 6, lapses: 0, dueAt: 0 } },
    };
    const afterMastery = applyProgressAchievements(mastered, "acct");
    expect(afterMastery.achievements).toContain(masteredSec.levels[0].id);
  });

  it("records an SRS answer on the card and pays the promote once", async () => {
    let accounts = [
      { code: "acct", srsStats: {}, srsDueAt: {}, srsCards: {}, achievements: [], studiedAt: {}, studied: [], quizHistory: [], favorites: [] },
    ];
    const persistAccounts = async (fn) => {
      accounts = fn(accounts);
    };
    await recordSrsAnswer({ entryId: "w1", correct: true, accountCode: "acct", persistAccounts });
    const card = accounts[0].srsCards.w1;
    expect(card.reps).toBe(1);
    expect(accounts[0].srsDueAt.w1).toBeGreaterThan(Date.now());
    expect(loadXp("acct").claimed["srsUp:2:w1"]).toBeTruthy();

    // Same word, same box again after a lapse: no second reward.
    const xpAfterFirst = loadXp("acct").total;
    await recordSrsAnswer({ entryId: "w1", correct: false, accountCode: "acct", persistAccounts });
    await recordSrsAnswer({ entryId: "w1", correct: true, accountCode: "acct", persistAccounts });
    expect(loadXp("acct").claimed["srsUp:2:w1"]).toBeTruthy();
    expect(loadXp("acct").total).toBe(xpAfterFirst);
  });
});
