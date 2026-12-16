import { describe, it, expect } from "vitest";
import { planEntryFlush } from "../src/lib/state/entryFlushPlan.js";

/**
 * The rule these pin down: a delete wins over an add for the same word, in the
 * same pass. Getting this wrong is what put deleted words back on the server.
 */
describe("planEntryFlush", () => {
  it("drops an upsert whose id is also being removed", () => {
    const plan = planEntryFlush({
      added: [{ id: "w1", word: "rtl" }],
      updated: [{ id: "w2", word: "meta" }],
      removed: ["w1"],
    });
    expect(plan.removed).toEqual(["w1"]);
    expect(plan.upserts.map((e) => e.id)).toEqual(["w2"]);
  });

  it("keeps the last body when the same id is upserted twice", () => {
    const plan = planEntryFlush({
      added: [{ id: "w1", word: "old" }],
      updated: [{ id: "w1", word: "new" }],
    });
    expect(plan.upserts).toHaveLength(1);
    expect(plan.upserts[0].word).toBe("new");
  });

  it("dedupes removals and compares ids as strings", () => {
    const plan = planEntryFlush({
      added: [{ id: 7, word: "seven" }],
      removed: [7, "7", "7"],
    });
    expect(plan.removed).toEqual(["7"]);
    expect(plan.upserts).toEqual([]);
  });

  it("ignores junk and returns empty lists for an empty pass", () => {
    const plan = planEntryFlush({ added: [null, { word: "no id" }], updated: undefined, removed: [""] });
    expect(plan.upserts).toEqual([]);
    expect(plan.removed).toEqual([]);
  });
});
