import { describe, it, expect, beforeEach } from "vitest";
import { addRefusedIds, readRefusedIds, isRefusedId } from "../src/lib/state/refusedEntryIds.js";

const store = {};
globalThis.localStorage = {
  getItem: (k) => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: (k) => { delete store[k]; },
};

beforeEach(() => { for (const k of Object.keys(store)) delete store[k]; });

describe("ids the server refused", () => {
  it("remembers a refused id so it is not offered again", () => {
    expect(isRefusedId("w1")).toBe(false);
    addRefusedIds(["w1"]);
    expect(isRefusedId("w1")).toBe(true);
    expect(readRefusedIds()).toEqual(["w1"]);
  });

  it("does not duplicate an id", () => {
    addRefusedIds(["w1", "w1"]);
    addRefusedIds(["w1"]);
    expect(readRefusedIds()).toEqual(["w1"]);
  });

  it("keeps the newest ids past the cap", () => {
    const ids = Array.from({ length: 230 }, (_, i) => "id" + i);
    addRefusedIds(ids);
    const kept = readRefusedIds();
    expect(kept.length).toBe(200);
    expect(kept[kept.length - 1]).toBe("id229");
    expect(isRefusedId("id0")).toBe(false);
  });

  it("survives a missing or broken entry", () => {
    store["twoTongues.refusedEntryIds.v1"] = "not json";
    expect(readRefusedIds()).toEqual([]);
    addRefusedIds([]);
    expect(readRefusedIds()).toEqual([]);
  });
});
