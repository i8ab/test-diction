import { describe, it, expect, beforeEach } from "vitest";
import {
  enqueueProgressOp,
  enqueueEntryOps,
  latestOpsByCode,
  opToPatch,
  clearOps,
  readOps,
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
