import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  loadAdhkarProgress,
  saveAdhkarProgress,
  bumpAdhkarItem,
  resetAllAdhkar,
  adhkarDayKey,
  adhkarWeek,
} from "./adhkar.js";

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

const at = (iso) => new Date(iso).getTime();
const TODAY = at("2026-12-17T09:00:00");
const TOMORROW = at("2026-12-18T09:00:00");

describe("adhkar counts belong to a day", () => {
  beforeEach(() => installStorage());
  afterEach(() => vi.unstubAllGlobals());

  it("does not show yesterday's completed dhikr as done today", () => {
    saveAdhkarProgress({ morning: 3 }, TODAY);
    expect(loadAdhkarProgress(TODAY)).toEqual({ morning: 3 });
    expect(loadAdhkarProgress(TOMORROW)).toEqual({});
  });

  it("keeps yesterday's counts in the store after the day turns", () => {
    saveAdhkarProgress({ morning: 3 }, TODAY);
    bumpAdhkarItem(loadAdhkarProgress(TOMORROW), "evening", 3, TOMORROW);
    const week = adhkarWeek(TOMORROW);
    const yesterday = week[week.length - 2];
    expect(yesterday.total).toBe(3);
    expect(week[week.length - 1].total).toBe(1);
  });

  it("reads a stored flat map as today's, so nothing on the device is lost", () => {
    localStorage.setItem("twoTongues.adhkarProgress", JSON.stringify({ morning: 2 }));
    expect(loadAdhkarProgress(TODAY)).toEqual({ morning: 2 });
  });

  it("never lets one dhikr pass its own count", () => {
    const once = bumpAdhkarItem({}, "morning", 3, TODAY);
    expect(once.morning).toBe(1);
    const full = bumpAdhkarItem(bumpAdhkarItem(once, "morning", 3, TODAY), "morning", 3, TODAY);
    expect(bumpAdhkarItem(full, "morning", 3, TODAY).morning).toBe(3);
  });

  it("clears only today when the person resets", () => {
    saveAdhkarProgress({ morning: 3 }, TODAY);
    resetAllAdhkar(loadAdhkarProgress(TODAY), TOMORROW);
    expect(loadAdhkarProgress(TOMORROW)).toEqual({});
    expect(adhkarWeek(TOMORROW)[adhkarWeek(TOMORROW).length - 2].total).toBe(3);
  });

  it("names the day padded and 1-based", () => {
    expect(adhkarDayKey(TODAY)).toBe("2026-12-17");
  });
});
