import { describe, it, expect, beforeEach } from "vitest";

const store = {};
let failing = false;
globalThis.localStorage = {
  getItem: (k) => (k in store ? store[k] : null),
  setItem: (k, v) => {
    if (failing) throw new Error("QuotaExceededError");
    store[k] = String(v);
  },
  removeItem: (k) => {
    delete store[k];
  },
};

const { getDataStatus, clearSaveError } = await import("../src/lib/state/dataStatus.js");
const { saveTasbih } = await import("../src/lib/state/adhkar.js");
const { createLanguageNote } = await import("../src/lib/state/languageNotes.js");
const { saveCompletions } = await import("../src/lib/state/schedule.js");
const { saveGoals, addTimerMinutes } = await import("../src/lib/state/goals.js");
const { saveAdhkarTextSize } = await import("../src/lib/state/adhkar.js");

beforeEach(() => {
  failing = false;
  for (const k of Object.keys(store)) delete store[k];
  clearSaveError();
});

/**
 * Each of the four local tools writes through the shared helper now, so a device
 * that refuses the write reports it instead of losing the change quietly.
 */
describe("every local tool surfaces a failed save", () => {
  const cases = [
    ["adhkar", () => saveTasbih({ count: 3, target: 33 })],
    ["notes", () => createLanguageNote("A", { name: "Unit 3", description: "" })],
    ["schedule", () => saveCompletions("A", { byDate: {} })],
    ["goals", () => saveGoals({ dailyWords: 10, dailyMinutes: 20, weeklyWords: 60, enabled: true })],
    ["goals", () => addTimerMinutes(5)],
    ["adhkar", () => saveAdhkarTextSize(24)],
  ];

  for (const [scope, run] of cases) {
    it(`${scope}: a refused write is reported, and a good one is quiet`, () => {
      failing = true;
      run();
      const err = getDataStatus().lastError;
      expect(err && err.kind).toBe("local");
      expect(err && err.scope).toBe(scope);

      failing = false;
      clearSaveError();
      run();
      expect(getDataStatus().lastError).toBe(null);
    });
  }
});
