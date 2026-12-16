import { describe, it, expect, beforeEach } from "vitest";
import {
  enqueueProgressOp,
  enqueueEntryOps,
  latestOpsByCode,
  opToPatch,
  clearOps,
  readOps,
  trimToCap,
  readDroppedEntries,
  clearDroppedEntries,
} from "./opQueue";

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

beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k];
});

describe("durable op queue", () => {
  it("keeps a monotonic sequence across separate enqueues", () => {
    enqueueProgressOp("A", { studied: ["1"] });
    enqueueProgressOp("A", { studied: [] });
    const ops = readOps();
    expect(ops.map((o) => o.seq)).toEqual([1, 2]);
  });

  it("gives the newest op per account, so a later removal wins over an older mark", () => {
    enqueueProgressOp("A", { studied: ["1"] });
    enqueueProgressOp("A", { studied: [] });
    const latest = latestOpsByCode().get("A");
    expect(latest.studied).toEqual([]);
    expect(latest.seq).toBe(2);
  });

  it("sends the lists as a replace, not a union", () => {
    const op = enqueueProgressOp("A", { studied: ["2"], favorites: ["9"], studiedAt: { 2: 1 } });
    const patch = opToPatch(op);
    expect(patch.studied).toEqual(["2"]);
    expect(patch.studiedReplace).toBe(true);
    expect(patch.favoritesReplace).toBe(true);
  });

  it("drops only the ops that were confirmed", () => {
    const a = enqueueProgressOp("A", { studied: ["1"] });
    const b = enqueueProgressOp("B", { studied: ["2"] });
    clearOps([a.id]);
    const left = readOps();
    expect(left).toHaveLength(1);
    expect(left[0].id).toBe(b.id);
  });

  it("survives a reload: the record is in storage, not memory", () => {
    enqueueProgressOp("A", { studied: ["7"] });
    const reread = JSON.parse(store["twoTongues.opQueue.v1"]);
    expect(reread[0].studied).toEqual(["7"]);
  });
});

describe("durable op queue when storage is full", () => {
  it("throws instead of returning an op it could not store", () => {
    const realSet = globalThis.localStorage.setItem;
    globalThis.localStorage.setItem = () => {
      throw new Error("QuotaExceededError");
    };
    try {
      expect(() => enqueueProgressOp("A", { studied: ["1"] })).toThrow(/durable queue/i);
      expect(() => enqueueEntryOps({ upserts: [{ id: "e1", word: "x" }] })).toThrow(/durable queue/i);
    } finally {
      globalThis.localStorage.setItem = realSet;
    }
    // Nothing half-written: the queue is still empty, so a caller that retries
    // later is not fighting a broken record.
    expect(readOps()).toEqual([]);
  });
});

describe("the cap trims progress before words", () => {
  const progress = (n) => ({ id: `p${n}`, seq: n, at: 1, code: "A", studied: ["1"] });
  const word = (n) => ({ id: `e${n}`, kind: "entry", seq: n, at: 1, upserts: [{ id: `w${n}` }] });

  it("drops the oldest progress records and keeps every word write", () => {
    const list = [...Array.from({ length: 60 }, (_, i) => progress(i)), ...Array.from({ length: 10 }, (_, i) => word(i))];
    const { kept, droppedProgress, droppedEntries } = trimToCap(list);
    expect(kept.length).toBe(50);
    expect(droppedProgress).toBe(20);
    expect(droppedEntries).toBe(0);
    expect(kept.filter((o) => o.kind === "entry").length).toBe(10);
    // The newest progress records are the ones that survive.
    expect(kept[0].id).toBe("p20");
  });

  it("keeps word writes even when the queue is full of them", () => {
    const list = Array.from({ length: 70 }, (_, i) => word(i));
    const { kept, droppedEntries } = trimToCap(list);
    expect(kept.length).toBe(50);
    expect(droppedEntries).toBe(20);
    expect(kept[0].id).toBe("e20");
  });

  it("counts a dropped word write so the user can be told", () => {
    for (let i = 0; i < 52; i++) enqueueEntryOps({ upserts: [{ id: `w${i}`, word: `w${i}` }] });
    expect(readOps().length).toBe(50);
    expect(readDroppedEntries()).toBe(2);
    clearDroppedEntries();
    expect(readDroppedEntries()).toBe(0);
  });

  it("does not count anything when the queue fits", () => {
    enqueueProgressOp("A", { studied: ["1"] });
    enqueueEntryOps({ upserts: [{ id: "w1", word: "x" }] });
    expect(readDroppedEntries()).toBe(0);
    expect(readOps().length).toBe(2);
  });
});

describe("a delete and a queued upsert for the same id", () => {
  it("the delete cancels the upsert, keeping one record per id", () => {
    enqueueEntryOps({ upserts: [{ id: "a", word: "x" }, { id: "b", word: "y" }] });
    enqueueEntryOps({ removes: ["a"] });
    const ops = readOps().filter((o) => o.kind === "entry");
    expect(ops).toHaveLength(2);
    expect((ops[0].upserts || []).map((e) => e.id)).toEqual(["b"]);
    expect(ops[1].removes).toEqual(["a"]);
  });

  it("drops an op that only held the upsert the delete cancels", () => {
    enqueueEntryOps({ upserts: [{ id: "a", word: "x" }] });
    enqueueEntryOps({ removes: ["a"] });
    const ops = readOps().filter((o) => o.kind === "entry");
    expect(ops).toHaveLength(1);
    expect(ops[0].removes).toEqual(["a"]);
  });
});
