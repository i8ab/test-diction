import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { getTotalTimerMinutes, getTodayTimerMinutes, dayKey } from "./goals.js";

function installStorage() {
  const store = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (k) => (store.has(String(k)) ? store.get(String(k)) : null),
    setItem: (k, v) => store.set(String(k), String(v)),
    removeItem: (k) => store.delete(String(k)),
    clear: () => store.clear(),
  });
  return store;
}

describe("timer totals", () => {
  beforeEach(() => installStorage());
  afterEach(() => vi.unstubAllGlobals());

  it("adds up every recorded day for the achievement ladder", () => {
    localStorage.setItem("twoTongues.timerDayStats", JSON.stringify({
      "2026-11-15": { minutes: 25 },
      "2026-11-16": { minutes: 30 },
      "2026-11-17": { minutes: 5 },
    }));
    expect(getTotalTimerMinutes()).toBe(60);
  });

  it("still reports only today for the daily goal", () => {
    const today = dayKey();
    localStorage.setItem("twoTongues.goalProgress", JSON.stringify({
      days: {}, weeks: {}, timerMinutesByDay: { "2026-11-15": 25, [today]: 7 },
    }));
    expect(getTodayTimerMinutes()).toBe(7);
  });

  it("ignores junk rows instead of throwing", () => {
    localStorage.setItem("twoTongues.timerDayStats", JSON.stringify({ a: null, b: { minutes: "x" }, c: { minutes: 10 } }));
    expect(getTotalTimerMinutes()).toBe(10);
    expect(getTotalTimerMinutes()).toBeGreaterThanOrEqual(0);
  });

  it("is zero with nothing recorded", () => {
    expect(getTotalTimerMinutes()).toBe(0);
  });
});
