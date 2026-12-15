import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mergeLearningProgress } from "../lib/progressMerge.js";
import { mergeOfflineProgress } from "../src/lib/state/storage.js";

/**
 * Removing a studied mark has to survive a save and a reload. The lists used to
 * be unioned in three places, so an un-marked word came back every time.
 */

describe("server merge: studied/favorites", () => {
  it("appends by default, so an older client cannot shrink progress", () => {
    const out = mergeLearningProgress({ studied: ["a", "b"] }, { studied: ["b", "c"] });
    expect(out.studied).toEqual(["a", "b", "c"]);
  });

  it("honours studiedReplace so an un-marked word stays un-marked", () => {
    const out = mergeLearningProgress(
      { studied: ["a", "b"] },
      { studied: ["a"], studiedReplace: true }
    );
    expect(out.studied).toEqual(["a"]);
    expect(out.studiedReplace).toBeUndefined();
  });

  it("honours favoritesReplace the same way", () => {
    const out = mergeLearningProgress(
      { favorites: ["a", "b"] },
      { favorites: [], favoritesReplace: true }
    );
    expect(out.favorites).toEqual([]);
  });
});

describe("offline cache merge on boot", () => {
  const account = (studied) => ({ code: "c1", studied });

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-15T21:00:00Z"));
    const store = new Map();
    vi.stubGlobal("localStorage", {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
      clear: () => store.clear(),
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("lets the server win when nothing is pending, so a removal sticks", () => {
    const offline = { cachedAt: Date.now() - 1000, accounts: [account(["a", "b"])] };
    const { accounts } = mergeOfflineProgress([account(["a"])], offline);
    expect(accounts[0].studied).toEqual(["a"]);
  });

  it("keeps the offline list while a save is still pending", () => {
    localStorage.setItem("twoTongues.pendingCloudSync", String(Date.now() - 500));
    const offline = { cachedAt: Date.now() - 1000, accounts: [account(["a", "b"])] };
    const { accounts, merged } = mergeOfflineProgress([account(["a"])], offline);
    expect(accounts[0].studied).toEqual(["a", "b"]);
    expect(merged).toBe(true);
  });
});
