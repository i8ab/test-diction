import { describe, it, expect, beforeEach } from "vitest";
import { localISODate, dayKeyValue, compareDayKeys } from "../src/lib/utils/localDate.js";
import { computeStreak } from "../src/lib/utils/quizHelpers.js";
import { saveXp, loadXp } from "../src/lib/state/xp.js";

// Minimal localStorage for the node environment.
beforeEach(() => {
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };
});

function appDayKey(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

describe("localISODate", () => {
  it("formats the local calendar day, zero padded", () => {
    const ms = new Date(2026, 0, 5, 23, 30).getTime();
    expect(localISODate(ms)).toBe("2026-01-05");
  });

  it("never returns the UTC day when the local day differs", () => {
    // 00:30 local on the 6th is still the 5th in UTC for any positive offset.
    const ms = new Date(2026, 0, 6, 0, 30).getTime();
    const utc = new Date(ms).toISOString().slice(0, 10);
    const local = localISODate(ms);
    const offsetMinutes = -new Date(ms).getTimezoneOffset();
    if (offsetMinutes > 30) {
      expect(local).toBe("2026-01-06");
      expect(local).not.toBe(utc);
    } else {
      expect(local).toBe("2026-01-06");
    }
  });
});

describe("app day keys sort by calendar, not by string", () => {
  it("orders October after February", () => {
    expect(compareDayKeys("2026-10-3", "2026-2-5")).toBeGreaterThan(0);
    expect(["2026-10-3", "2026-2-5", "2026-1-20"].sort(compareDayKeys)).toEqual([
      "2026-1-20",
      "2026-2-5",
      "2026-10-3",
    ]);
  });

  it("reads an unpadded key as a date", () => {
    expect(dayKeyValue("2026-9-5")).toBe(20260905);
  });
});

describe("saveXp keeps the recent daily counters", () => {
  it("prunes the oldest days, never the newest, across a month boundary", () => {
    const dailyEarned = {};
    const now = new Date();
    for (let i = 59; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      dailyEarned[appDayKey(d.getTime())] = 5;
    }
    const todayKey = appDayKey(now.getTime());
    const sixtyDaysAgoKey = appDayKey(
      new Date(now.getFullYear(), now.getMonth(), now.getDate() - 59).getTime()
    );
    expect(Object.keys(dailyEarned).length).toBe(60);

    saveXp("acct", { total: 100, history: [], claimed: {}, dailyEarned });

    const kept = loadXp("acct").dailyEarned;
    expect(Object.keys(kept).length).toBe(45);
    expect(kept[todayKey]).toBe(5);
    expect(kept[sixtyDaysAgoKey]).toBeUndefined();
  });
});

describe("computeStreak across local midnights", () => {
  const at = (y, m, d, hh = 12, mm = 0) => new Date(y, m - 1, d, hh, mm).getTime();

  it("counts today and yesterday", () => {
    const now = at(2026, 3, 10, 9);
    const studiedAt = { a: at(2026, 3, 10, 8), b: at(2026, 3, 9, 22), c: at(2026, 3, 8, 1) };
    expect(computeStreak(studiedAt, now)).toBe(3);
  });

  it("still counts a streak whose last day was yesterday, one minute after midnight", () => {
    const now = at(2026, 3, 10, 0, 1);
    const studiedAt = { a: at(2026, 3, 9, 23, 59) };
    expect(computeStreak(studiedAt, now)).toBe(1);
  });

  it("is zero once a whole day is missed", () => {
    const now = at(2026, 3, 10, 9);
    const studiedAt = { a: at(2026, 3, 8, 23, 59) };
    expect(computeStreak(studiedAt, now)).toBe(0);
  });

  it("walks across a month boundary", () => {
    const now = at(2026, 3, 1, 7);
    const studiedAt = { a: at(2026, 3, 1, 6), b: at(2026, 2, 28, 20), c: at(2026, 2, 27, 9) };
    expect(computeStreak(studiedAt, now)).toBe(3);
  });

  it("treats two studies in one day as one day", () => {
    const now = at(2026, 3, 10, 20);
    const studiedAt = { a: at(2026, 3, 10, 8), b: at(2026, 3, 10, 19) };
    expect(computeStreak(studiedAt, now)).toBe(1);
  });
});
