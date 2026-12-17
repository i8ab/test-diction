import { describe, it, expect, beforeEach, vi } from "vitest";
import { importLesson, parseImport } from "../src/lib/state/elMoasser.js";
import {
  flattenState,
  rebuildState,
  mergeElMoasserState,
  hydrateElMoasserFromCloud,
  attachElMoasserToAccounts,
  elMoasserDiffersFromCloud,
  addElMoasserTombstone,
  loadLocalElMoasser,
} from "../src/lib/state/elMoasserSync.js";

const lesson = (over = {}) => ({
  branch: "vocabulary",
  unit: 1,
  lesson: "Lesson 1 — Work",
  questions: [
    { stem: "He is known for his ____.", options: ["resilience", "resilient", "resiliently", "resiling"], correct: "resilience", explanation: "noun", source: "p.12", type: "mcq" },
    { stem: "She answered ____.", options: ["resilience", "resilient", "resiliently", "resilientness"], correct: "resiliently", explanation: "adverb", source: "p.12", type: "complete" },
  ],
  ...over,
});

function seed(code = "acc") {
  const parsed = parseImport(JSON.stringify(lesson())).payload;
  const { state } = importLesson({}, parsed);
  return state;
}

beforeEach(() => {
  vi.stubGlobal("localStorage", {
    _d: {},
    getItem(k) { return this._d[k] ?? null; },
    setItem(k, v) { this._d[k] = String(v); },
    removeItem(k) { delete this._d[k]; },
  });
});

describe("flatten and rebuild", () => {
  it("round-trips the screen state without losing a question", () => {
    const state = seed();
    const items = flattenState(state);
    expect(items).toHaveLength(2);
    const back = rebuildState(items);
    const qs = back.vocabulary["1"]["lesson-1"].questions;
    expect(qs).toHaveLength(2);
    expect(qs[0].correct).toBe("resilience");
    expect(qs[1].type).toBe("complete");
  });
});

describe("merging two copies", () => {
  it("keeps a question that only the server has", () => {
    const local = { items: flattenState(seed()).slice(0, 1), deleted: [] };
    const remote = { items: flattenState(seed()), deleted: [] };
    const merged = mergeElMoasserState(local, remote);
    expect(merged.items).toHaveLength(2);
  });

  it("takes the later edit of the same question", () => {
    const items = flattenState(seed());
    const edited = { ...items[0], explanation: "later", updatedAt: (items[0].updatedAt || 0) + 5000 };
    const merged = mergeElMoasserState({ items, deleted: [] }, { items: [edited], deleted: [] });
    expect(merged.items.find((i) => i.id === edited.id).explanation).toBe("later");
  });

  it("a tombstone removes the question and stops it coming back", () => {
    const items = flattenState(seed());
    const id = items[0].id;
    const deleted = [{ id, at: Date.now() + 1000 }];
    const merged = mergeElMoasserState({ items, deleted }, { items, deleted: [] });
    expect(merged.items.some((i) => i.id === id)).toBe(false);
  });

  it("an edit after the delete keeps the question", () => {
    const items = flattenState(seed());
    const id = items[0].id;
    const edited = { ...items[0], updatedAt: Date.now() + 5000 };
    const merged = mergeElMoasserState(
      { items: [edited], deleted: [] },
      { items, deleted: [{ id, at: Date.now() }] }
    );
    expect(merged.items.some((i) => i.id === id)).toBe(true);
  });
});

describe("device to device", () => {
  it("a lesson imported on one device appears on another", () => {
    // Device A imports and attaches to the account.
    const state = seed();
    const items = flattenState(state);
    const accounts = attachElMoasserToAccounts([{ code: "acc" }], "acc");
    expect(accounts[0].elMoasser).toHaveLength(0); // nothing local yet on A
    // A's local copy is what it sends.
    const localA = { items, deleted: [] };
    // Device B has nothing.
    vi.stubGlobal("localStorage", {
      _d: {},
      getItem(k) { return this._d[k] ?? null; },
      setItem(k, v) { this._d[k] = String(v); },
      removeItem(k) { delete this._d[k]; },
    });
    expect(loadLocalElMoasser("acc").items).toHaveLength(0);
    hydrateElMoasserFromCloud("acc", localA.items, []);
    expect(loadLocalElMoasser("acc").items).toHaveLength(2);
  });

  it("reports whether this device holds something the account does not", () => {
    const state = seed();
    const items = flattenState(state);
    hydrateElMoasserFromCloud("acc", [], []);
    // Nothing local yet.
    expect(elMoasserDiffersFromCloud("acc", [], [])).toBe(false);
    // Import locally, then the account copy is behind.
    const { state: after } = importLesson(state, parseImport(JSON.stringify(lesson({ lesson: "Lesson 2 — More" }))).payload);
    // Write it the way the screen does.
    const merged = mergeElMoasserState(loadLocalElMoasser("acc"), { items: flattenState(after), deleted: [] });
    hydrateElMoasserFromCloud("acc", merged.items, []);
    expect(elMoasserDiffersFromCloud("acc", items, [])).toBe(true);
  });

  it("records a delete as a tombstone", () => {
    const items = flattenState(seed());
    hydrateElMoasserFromCloud("acc", items, []);
    addElMoasserTombstone("acc", items[0].id);
    expect(loadLocalElMoasser("acc").deleted).toHaveLength(1);
  });
});
