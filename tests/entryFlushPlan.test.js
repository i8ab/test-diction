import { describe, it, expect } from "vitest";
import { planEntryFlush } from "../src/lib/state/entryFlushPlan.js";
import { addTombstones, partitionTombstoned } from "../lib/entryTombstones.js";

describe("a delete beats a queued add for the same word", () => {
  it("does not send back a word the same pass removed", () => {
    const plan = planEntryFlush({
      added: [{ id: "w1", word: "back" }],
      removed: ["w1"],
    });
    expect(plan.removed).toEqual(["w1"]);
    expect(plan.upserts).toEqual([]);
  });

  it("still sends the other words", () => {
    const plan = planEntryFlush({
      added: [{ id: "w1", word: "back" }, { id: "w2", word: "fine" }],
      removed: ["w1"],
    });
    expect(plan.upserts.map((e) => e.id)).toEqual(["w2"]);
  });

  it("a stale device that re-adds a deleted id is refused by the server, so it never loops", () => {
    // 1. The word was deleted somewhere; the server holds a tombstone for it.
    const tombstones = addTombstones([], ["w1"]);
    // 2. A device with a stale copy queues an add for the same id.
    const plan = planEntryFlush({ added: [{ id: "w1", word: "back" }] });
    expect(plan.upserts.map((e) => e.id)).toEqual(["w1"]);
    // 3. The server refuses it. The client drops it, so the next pass sends
    //    nothing for it instead of retrying forever.
    const { allowed, refused } = partitionTombstoned(plan.upserts, tombstones);
    expect(allowed).toEqual([]);
    expect(refused.map((e) => e.id)).toEqual(["w1"]);
    const next = planEntryFlush({ added: [] });
    expect(next.upserts).toEqual([]);
  });

  it("keeps one body per id when the same word was edited twice", () => {
    const plan = planEntryFlush({
      added: [{ id: "w1", word: "first" }],
      updated: [{ id: "w1", word: "second" }],
    });
    expect(plan.upserts).toEqual([{ id: "w1", word: "second" }]);
  });
});
