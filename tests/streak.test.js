/**
 * The streak counts days he studied, and a timer-only day is one of them.
 * Regression: the streak read word-study timestamps alone, so a finished
 * session credited its minutes everywhere except the streak.
 */
import { describe, it, expect, beforeEach } from "vitest";

const store = {};
globalThis.localStorage = {
  getItem: (k) => (k in store ? store[k] : null),
  setItem: (k, v) => {
    store[k] = String(v);
  },
  removeItem: (k) => {
    delete store[k];
  },
};

const { dayKey } = await import("../src/lib/state/goals.js");
const { computeStudyStreak, timerStudyDays } = await import("../src/lib/state/streak.js");
const { computeStreak } = await import("../src/lib/utils/quizHelpers.js");

const DAY = 24 * 60 * 60 * 1000;
const NOON = (() => {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  return d.getTime();
})();

function timerDay(ms, minutes) {
  const stats = JSON.parse(store["twoTongues.timerDayStats"] || "{}");
  stats[dayKey(ms)] = { minutes, sessions: 1, countdownMinutes: minutes, pomodoroMinutes: 0 };
  store["twoTongues.timerDayStats"] = JSON.stringify(stats);
}

beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k];
});

describe("computeStudyStreak", () => {
  it("counts a day that only the timer recorded", () => {
    timerDay(NOON, 50);
    expect(computeStreak({})).toBe(0); // the old rule: no words, no day
    expect(computeStudyStreak({})).toBe(1);
  });

  it("counts a run of timer days", () => {
    timerDay(NOON, 20);
    timerDay(NOON - DAY, 25);
    timerDay(NOON - 2 * DAY, 5);
    expect(computeStudyStreak({})).toBe(3);
  });

  it("counts a day with words but no timer", () => {
    expect(computeStudyStreak({ w1: NOON })).toBe(1);
  });

  it("does not double count a day that has both", () => {
    timerDay(NOON, 30);
    expect(computeStudyStreak({ w1: NOON })).toBe(1);
  });

  it("still counts a streak that ends yesterday", () => {
    timerDay(NOON - DAY, 15);
    expect(computeStudyStreak({})).toBe(1);
  });

  it("ignores a timer day with no minutes on it", () => {
    timerDay(NOON, 0);
    expect(timerStudyDays()).toEqual({});
    expect(computeStudyStreak({})).toBe(0);
  });

  it("reads nothing and returns zero with no data at all", () => {
    expect(computeStudyStreak({})).toBe(0);
    expect(computeStudyStreak(null)).toBe(0);
  });
});
