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

describe("quiz history", () => {
  it("records a finished quiz once even if it is saved twice", async () => {
    const { saveQuizResult } = await import("../src/lib/state/entryProgress.js");
    let account = { code: "c1", quizHistory: [] };
    const persist = (fn) => {
      account = fn([account])[0];
    };
    const result = { id: "q1", at: 1000, score: 1, total: 1 };
    await saveQuizResult({ result, accountCode: "c1", persistAccounts: persist });
    await saveQuizResult({ result, accountCode: "c1", persistAccounts: persist });
    expect(account.quizHistory.length).toBe(1);
  });
});

describe("data status", () => {
  it("reports stale until the failing half recovers, and pending saves drain", async () => {
    const m = await import("../src/lib/state/dataStatus.js");
    const seen = [];
    const stop = m.subscribe((s) => seen.push({ ...s }));
    m.noteFetchFailure("entries");
    expect(m.getDataStatus().staleEntries).toBe(true);
    m.noteFetchSuccess("entries");
    expect(m.getDataStatus().staleEntries).toBe(false);
    m.noteFetchFailure("account");
    expect(m.getDataStatus().staleAccount).toBe(true);
    m.noteFetchSuccess("account");
    expect(m.getDataStatus().staleAccount).toBe(false);
    m.notePendingSave(1, "your changes");
    expect(m.getDataStatus().pending).toBe(1);
    m.notePendingSave(-1);
    expect(m.getDataStatus().pending).toBe(0);
    m.noteSaveError({ status: 500, scope: "accounts" });
    expect(m.getDataStatus().lastError.status).toBe(500);
    m.clearSaveError();
    expect(m.getDataStatus().lastError).toBe(null);
    expect(seen.length).toBeGreaterThan(4);
    stop();
  });
});

describe("server merge: incremental progress", () => {
  it("applies studiedAdd and studiedRemove instead of a whole array", () => {
    const out = mergeLearningProgress(
      { studied: ["a", "b"] },
      { studiedAdd: ["c"], studiedRemove: ["b"] }
    );
    expect(out.studied).toEqual(["a", "c"]);
    expect(out.studiedAdd).toBeUndefined();
    expect(out.studiedRemove).toBeUndefined();
  });

  it("applies the studiedAt delta, including a cleared timestamp", () => {
    const out = mergeLearningProgress(
      { studied: ["a", "b"], studiedAt: { a: 1, b: 2 } },
      { studiedAdd: ["c"], studiedRemove: ["b"], studiedAtSet: { c: 9 }, studiedAtUnset: ["b"] }
    );
    expect(out.studiedAt).toEqual({ a: 1, c: 9 });
  });

  it("diffs favorites the same way", () => {
    const out = mergeLearningProgress({ favorites: ["a", "b"] }, { favoritesRemove: ["a"] });
    expect(out.favorites).toEqual(["b"]);
  });

  it("leaves the old union and replace behaviour untouched", () => {
    expect(mergeLearningProgress({ studied: ["a"] }, { studied: ["b"] }).studied).toEqual(["a", "b"]);
    expect(
      mergeLearningProgress({ studied: ["a", "b"] }, { studied: ["a"], studiedReplace: true }).studied
    ).toEqual(["a"]);
  });
});
