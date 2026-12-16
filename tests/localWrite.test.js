import { describe, it, expect, beforeEach, vi } from "vitest";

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

const { writeLocal } = await import("../src/lib/state/localWrite.js");
const { getDataStatus, clearSaveError } = await import("../src/lib/state/dataStatus.js");

beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k];
  clearSaveError();
});

describe("writeLocal", () => {
  it("writes and stays quiet when the device accepts it", () => {
    expect(writeLocal("k", { a: 1 }, { label: "goals" })).toBe(true);
    expect(JSON.parse(store.k)).toEqual({ a: 1 });
    expect(getDataStatus().lastError).toBe(null);
  });

  it("reports a failed write instead of swallowing it", () => {
    const real = globalThis.localStorage.setItem;
    globalThis.localStorage.setItem = () => {
      throw new Error("QuotaExceededError");
    };
    try {
      expect(writeLocal("k", { a: 1 }, { label: "goals" })).toBe(false);
    } finally {
      globalThis.localStorage.setItem = real;
    }
    const err = getDataStatus().lastError;
    expect(err && err.kind).toBe("local");
    expect(err && err.scope).toBe("goals");
  });

  it("clears the notice once a later write lands", () => {
    const real = globalThis.localStorage.setItem;
    globalThis.localStorage.setItem = () => {
      throw new Error("QuotaExceededError");
    };
    writeLocal("k", { a: 1 });
    globalThis.localStorage.setItem = real;
    expect(getDataStatus().lastError).not.toBe(null);
    writeLocal("k", { a: 2 });
    expect(getDataStatus().lastError).toBe(null);
  });
});
