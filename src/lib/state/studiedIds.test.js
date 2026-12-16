import { describe, it, expect } from "vitest";
import { studiedIdSet } from "./studiedIds.js";

const entries = [{ id: "a" }, { id: "b" }, { id: "c" }];

describe("studiedIdSet", () => {
  it("uses the account's list when it carries one", () => {
    expect([...studiedIdSet({ accountStudied: ["a", "c"], entries, entriesLoaded: true })]).toEqual(["a", "c"]);
  });

  it("falls back to the device backup when the row arrived without its progress", () => {
    const set = studiedIdSet({ accountStudied: undefined, backupStudied: ["a"], entries, entriesLoaded: true });
    expect([...set]).toEqual(["a"]);
  });

  it("still trusts an explicit empty list, because he may have unstudied everything", () => {
    const set = studiedIdSet({ accountStudied: [], backupStudied: ["a"], entries, entriesLoaded: true });
    expect(set.size).toBe(0);
  });

  it("drops ids of words that no longer exist, but only once the dictionary is loaded", () => {
    expect(studiedIdSet({ accountStudied: ["a", "gone"], entries, entriesLoaded: true }).has("gone")).toBe(false);
    expect(studiedIdSet({ accountStudied: ["a", "gone"], entries, entriesLoaded: false }).has("gone")).toBe(true);
  });

  it("survives a missing dictionary without throwing", () => {
    expect(studiedIdSet({ accountStudied: ["a"], entries: null, entriesLoaded: true }).has("a")).toBe(true);
    expect(studiedIdSet().size).toBe(0);
  });
});
