import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  pad,
  formatMs,
  parseHms,
  loadPrefs,
  savePrefs,
  loadLiveState,
  saveLiveState,
  clearLiveState,
  DEFAULT_PREFS,
  TIMER_PREFS_KEY,
  TIMER_STATE_KEY,
} from "../src/components/timer/timerConstants.js";
import { readPersistedTimer } from "../src/components/timer/timerPersist.js";
import { nextPomodoroStep, owedMinutes, timerWeekSeries } from "../src/components/timer/timerLogic.js";
import { dayKey } from "../src/lib/state/goals.js";

/**
 * These tests pin the timer's existing behavior. They exist so the page can be
 * split up without guessing: nothing here asserts an opinion, only what the
 * shipped code does today.
 */

// timerConstants/timerPersist read localStorage directly. Node has none, so
// give the suite the smallest storage the code actually uses.
function installStorage() {
  const store = new Map();
  const storage = {
    getItem: (k) => (store.has(String(k)) ? store.get(String(k)) : null),
    setItem: (k, v) => store.set(String(k), String(v)),
    removeItem: (k) => store.delete(String(k)),
    clear: () => store.clear(),
  };
  vi.stubGlobal("localStorage", storage);
  return store;
}

describe("timer formatting", () => {
  it("pads to two digits and never goes negative", () => {
    expect(pad(0)).toBe("00");
    expect(pad(7)).toBe("07");
    expect(pad(59)).toBe("59");
    expect(pad(-4)).toBe("00");
    expect(pad(7.9)).toBe("07");
  });

  it("formats minutes and seconds under an hour", () => {
    expect(formatMs(0)).toBe("00:00");
    expect(formatMs(1000)).toBe("00:01");
    expect(formatMs(25 * 60 * 1000)).toBe("25:00");
    expect(formatMs(59 * 60 * 1000 + 59000)).toBe("59:59");
  });

  it("adds an hours field once the duration reaches an hour", () => {
    expect(formatMs(60 * 60 * 1000)).toBe("01:00:00");
    expect(formatMs(2 * 60 * 60 * 1000 + 3 * 60 * 1000 + 4000)).toBe("02:03:04");
  });

  it("treats negative and fractional input as zero", () => {
    expect(formatMs(-5000)).toBe("00:00");
    expect(formatMs(999)).toBe("00:00");
  });

  it("parses hours, minutes and seconds into milliseconds", () => {
    expect(parseHms(0, 25, 0)).toBe(25 * 60 * 1000);
    expect(parseHms(1, 2, 3)).toBe((3600 + 120 + 3) * 1000);
    expect(parseHms("", "", "")).toBe(0);
    expect(parseHms("2", "5", "9")).toBe((2 * 3600 + 5 * 60 + 9) * 1000);
  });

  it("clamps out-of-range fields instead of producing a huge duration", () => {
    expect(parseHms(0, 75, 0)).toBe(59 * 60 * 1000); // minutes clamp to 59
    expect(parseHms(0, 0, 90)).toBe(59 * 1000); // seconds clamp to 59
    expect(parseHms(-3, -3, -3)).toBe(0);
    expect(parseHms(5000, 0, 0)).toBe(999 * 3600 * 1000); // hours clamp to 999
  });
});

describe("timer preferences", () => {
  beforeEach(() => {
    installStorage();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns defaults when nothing is stored", () => {
    expect(loadPrefs()).toEqual(DEFAULT_PREFS);
  });

  it("merges stored values over the defaults", () => {
    savePrefs({ ...DEFAULT_PREFS, mode: "pomodoro", pomoWorkMin: 50 });
    const prefs = loadPrefs();
    expect(prefs.mode).toBe("pomodoro");
    expect(prefs.pomoWorkMin).toBe(50);
    expect(prefs.fontSize).toBe(DEFAULT_PREFS.fontSize);
  });

  it("keeps working when the stored JSON is corrupt", () => {
    localStorage.setItem(TIMER_PREFS_KEY, "{not json");
    expect(loadPrefs()).toEqual(DEFAULT_PREFS);
  });

  it("round-trips live state and clears it", () => {
    expect(loadLiveState()).toBeNull();
    saveLiveState({ running: true, remainingMs: 1000 });
    expect(loadLiveState()).toEqual({ running: true, remainingMs: 1000 });
    clearLiveState();
    expect(loadLiveState()).toBeNull();
    expect(localStorage.getItem(TIMER_STATE_KEY)).toBeNull();
  });
});

describe("readPersistedTimer", () => {
  const NOW = new Date("2026-05-13T10:00:00Z").getTime();

  beforeEach(() => {
    installStorage();
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("starts at 25:00, stopped, with nothing stored", () => {
    const boot = readPersistedTimer();
    expect(boot.remainingMs).toBe(25 * 60 * 1000);
    expect(boot.running).toBe(false);
    expect(boot.hours).toBe(0);
    expect(boot.mins).toBe(25);
    expect(boot.secs).toBe(0);
  });

  it("resumes a countdown that has not reached its end time", () => {
    saveLiveState({ mode: "countdown", running: true, endAt: NOW + 90 * 1000 });
    const boot = readPersistedTimer();
    expect(boot.running).toBe(true);
    expect(boot.remainingMs).toBe(90 * 1000);
    expect(boot.endAt).toBe(NOW + 90 * 1000);
    expect(boot.mins).toBe(1);
    expect(boot.secs).toBe(30);
  });

  it("keeps a paused countdown paused with its remaining time", () => {
    saveLiveState({ mode: "countdown", running: false, remainingMs: 90 * 1000, endAt: NOW - 1000 });
    const boot = readPersistedTimer();
    expect(boot.running).toBe(false);
    expect(boot.endAt).toBeNull();
    expect(boot.remainingMs).toBe(90 * 1000);
  });

  it("splits a long remaining time into hours", () => {
    saveLiveState({ mode: "countdown", remainingMs: 3661 * 1000 });
    const boot = readPersistedTimer();
    expect([boot.hours, boot.mins, boot.secs]).toEqual([1, 1, 1]);
  });

  it("resumes a running stopwatch from its accumulated time", () => {
    saveLiveState({ mode: "stopwatch", running: true, accumulated: 5000, startedAt: NOW - 7000 });
    const boot = readPersistedTimer();
    expect(boot.running).toBe(true);
    expect(boot.elapsedMs).toBe(12000);
    expect(boot.accumulated).toBe(5000);
  });

  it("carries pomodoro phase and cycle through a reload", () => {
    saveLiveState({ mode: "pomodoro", running: true, endAt: NOW + 60000, pomoPhase: "break", pomoCycle: 3 });
    const boot = readPersistedTimer();
    expect(boot.pomoPhase).toBe("break");
    expect(boot.pomoCycle).toBe(3);
    expect(boot.running).toBe(true);
  });

  it("ignores a pomodoro cycle of zero", () => {
    saveLiveState({ mode: "pomodoro", pomoCycle: 0 });
    expect(readPersistedTimer().pomoCycle).toBe(1);
  });
});

describe("nextPomodoroStep", () => {
  it("offers a break after a work section, without advancing the cycle", () => {
    expect(nextPomodoroStep({ phase: "work", cycle: 1, totalCycles: 4 })).toEqual({
      awaiting: "break",
      cycle: 1,
    });
  });

  it("reports done after the last work section", () => {
    expect(nextPomodoroStep({ phase: "work", cycle: 4, totalCycles: 4 })).toEqual({
      awaiting: "done",
      cycle: 4,
    });
  });

  it("reports done when the cycle count somehow exceeds the total", () => {
    expect(nextPomodoroStep({ phase: "work", cycle: 6, totalCycles: 4 }).awaiting).toBe("done");
  });

  it("advances the cycle when a break ends", () => {
    expect(nextPomodoroStep({ phase: "break", cycle: 1, totalCycles: 4 })).toEqual({
      awaiting: "work",
      cycle: 2,
    });
  });

  it("offers the last work section when the next cycle is still inside the total", () => {
    expect(nextPomodoroStep({ phase: "break", cycle: 3, totalCycles: 4 })).toEqual({
      awaiting: "work",
      cycle: 4,
    });
  });

  it("reports done when a break ends the set", () => {
    expect(nextPomodoroStep({ phase: "break", cycle: 4, totalCycles: 4 })).toEqual({
      awaiting: "done",
      cycle: 4,
    });
  });

  it("defaults to four cycles and a single cycle, as the page did", () => {
    expect(nextPomodoroStep({ phase: "work", cycle: 1 })).toEqual({ awaiting: "break", cycle: 1 });
    expect(nextPomodoroStep({ phase: "work", cycle: 4 })).toEqual({ awaiting: "done", cycle: 4 });
    // No phase at all falls into the break branch, exactly as the page did.
    expect(nextPomodoroStep({})).toEqual({ awaiting: "work", cycle: 2 });
  });

  it("never reports a cycle below one", () => {
    expect(nextPomodoroStep({ phase: "work", cycle: 0, totalCycles: 2 }).cycle).toBe(1);
  });
});

describe("a session that ends while the page is closed", () => {
  let store;
  beforeEach(() => {
    store = installStorage();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reports a finished session instead of the stale time that was left", () => {
    const now = Date.now();
    saveLiveState({
      mode: "countdown",
      running: true,
      remainingMs: 12 * 60000, // what was left at the last save
      endAt: now - 5 * 60000, // ...but it ran out five minutes ago
      sessionMs: 25 * 60000,
      creditedMs: 10 * 60000,
      pomoPhase: "work",
      pomoCycle: 1,
      updatedAt: now,
    });
    const st = readPersistedTimer();
    expect(st.finishedWhileAway).toBe(true);
    expect(st.running).toBe(false);
    expect(st.remainingMs).toBe(0);
    expect(st.plannedMs).toBe(25 * 60000);
    expect(st.creditedMs).toBe(10 * 60000);
    expect(st.finishedMode).toBe("countdown");
  });

  it("still resumes a session that has not ended yet", () => {
    const now = Date.now();
    saveLiveState({
      mode: "countdown",
      running: true,
      endAt: now + 60000,
      sessionMs: 25 * 60000,
      creditedMs: 0,
      updatedAt: now,
    });
    const st = readPersistedTimer();
    expect(st.finishedWhileAway).toBeFalsy();
    expect(st.running).toBe(true);
    expect(st.remainingMs).toBeGreaterThan(55000);
  });

  it("ignores a stale state from more than a day ago", () => {
    const now = Date.now();
    saveLiveState({
      mode: "countdown",
      running: true,
      remainingMs: 5 * 60000,
      endAt: now - 48 * 3600 * 1000,
      sessionMs: 25 * 60000,
      creditedMs: 0,
      updatedAt: now,
    });
    const st = readPersistedTimer();
    expect(st.finishedWhileAway).toBeFalsy();
    expect(st.remainingMs).toBe(5 * 60000);
  });
});

describe("owedMinutes", () => {
  it("credits only what live credit has not already logged", () => {
    expect(owedMinutes({ plannedMs: 25 * 60000, creditedMs: 10 * 60000 })).toBe(15);
    expect(owedMinutes({ plannedMs: 25 * 60000, creditedMs: 25 * 60000 })).toBe(0);
    expect(owedMinutes({ plannedMs: 25 * 60000, creditedMs: 0 })).toBe(25);
  });

  it("never returns a negative or sub-minute credit", () => {
    expect(owedMinutes({ plannedMs: 60000, creditedMs: 120000 })).toBe(0);
    expect(owedMinutes({ plannedMs: 90000, creditedMs: 0 })).toBe(1);
    expect(owedMinutes({})).toBe(0);
    expect(owedMinutes({ plannedMs: null, creditedMs: undefined })).toBe(0);
  });
});

describe("timerWeekSeries", () => {
  it("returns seven days ending today, oldest first, using the stored day keys", () => {
    const now = Date.now();
    const today = dayKey(now);
    const series = timerWeekSeries({ [today]: { minutes: 40 } }, now, 7);
    expect(series).toHaveLength(7);
    expect(series[6].key).toBe(today);
    expect(series[6].minutes).toBe(40);
    expect(series[0].minutes).toBe(0);
    expect(series[6].dow).toBe(new Date(now).getDay());
  });

  it("reads plain minute numbers as well as day-stat objects", () => {
    const now = Date.now();
    const today = dayKey(now);
    expect(timerWeekSeries({ [today]: 12 }, now, 7)[6].minutes).toBe(12);
    expect(timerWeekSeries({}, now, 7).every((d) => d.minutes === 0)).toBe(true);
  });
});
