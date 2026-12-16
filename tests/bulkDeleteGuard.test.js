import { describe, it, expect } from "vitest";
import { planBulkDelete, MAX_BULK_DELETE, SMALL_DELETE_MAX } from "../src/lib/state/entryFlushPlan.js";
import { diffEntries } from "../src/lib/state/partialSave.js";

/**
 * The failure these pin down, seen on production on 2026-12-16: the shared
 * dictionary went from 53 rows to 0 in one request.
 *
 * The path: a device boots, the dictionary load fails, the local list is empty,
 * `lastSyncedEntriesRef` still holds the last synced 53 words, so the diff says
 * "all 53 were removed" and one entriesDeleteMany empties the table for
 * everyone. A delete must therefore require a load that actually succeeded, and
 * one request must never be able to carry an unbounded list.
 */

const baseline = Array.from({ length: 53 }, (_, i) => ({
  id: `mxpdj57m${i}`,
  word: `w${i}`,
  section: "en-ar",
}));

describe("planBulkDelete", () => {
  it("refuses every id when the dictionary was never loaded from the server", () => {
    // The exact production shape: full baseline, empty local list.
    const diffed = diffEntries(baseline, []);
    expect(diffed.removed).toHaveLength(53);

    const plan = planBulkDelete({ loaded: false, ids: diffed.removed });
    expect(plan.refused).toBe("dictionary-not-loaded");
    expect(plan.ids).toEqual([]);
  });

  it("allows the same list once a real load has happened", () => {
    const diffed = diffEntries(baseline, []);
    const plan = planBulkDelete({ loaded: true, ids: diffed.removed });
    expect(plan.refused).toBeNull();
    expect(plan.ids).toHaveLength(53);
  });

  it("refuses a list above the cap instead of splitting or trimming it", () => {
    const ids = Array.from({ length: MAX_BULK_DELETE + 1 }, (_, i) => `w${i}`);
    const plan = planBulkDelete({ loaded: true, ids });
    expect(plan.refused).toBe("over-cap");
    expect(plan.ids).toEqual([]);
  });

  it("allows exactly the cap", () => {
    const ids = Array.from({ length: MAX_BULK_DELETE }, (_, i) => `w${i}`);
    const plan = planBulkDelete({ loaded: true, ids });
    expect(plan.refused).toBeNull();
    expect(plan.ids).toHaveLength(MAX_BULK_DELETE);
  });

  it("sends nothing for an empty list, and reports no refusal", () => {
    const plan = planBulkDelete({ loaded: false, ids: [] });
    expect(plan.ids).toEqual([]);
    expect(plan.refused).toBeNull();
  });

  it("drops blanks, nulls and duplicates before counting against the cap", () => {
    const plan = planBulkDelete({ loaded: true, ids: ["a", "a", "", null, "b"] });
    expect(plan.ids).toEqual(["a", "b"]);
  });

  it("treats a missing ids argument as an empty list", () => {
    expect(planBulkDelete({ loaded: true }).ids).toEqual([]);
    expect(planBulkDelete().ids).toEqual([]);
  });
});

describe("small deletes do not need a loaded dictionary", () => {
  it("lets one word go even when the load never happened", () => {
    const plan = planBulkDelete({ loaded: false, ids: ["w1"] });
    expect(plan.refused).toBeNull();
    expect(plan.ids).toEqual(["w1"]);
  });

  it("lets a handful go, up to the small-delete limit", () => {
    const ids = Array.from({ length: SMALL_DELETE_MAX }, (_, i) => `w${i}`);
    const plan = planBulkDelete({ loaded: false, ids });
    expect(plan.refused).toBeNull();
    expect(plan.ids).toHaveLength(SMALL_DELETE_MAX);
  });

  it("still refuses one past the small-delete limit without a load", () => {
    const ids = Array.from({ length: SMALL_DELETE_MAX + 1 }, (_, i) => `w${i}`);
    const plan = planBulkDelete({ loaded: false, ids });
    expect(plan.refused).toBe("dictionary-not-loaded");
    expect(plan.ids).toEqual([]);
  });

  it("keeps the cap above the small-delete limit", () => {
    const ids = Array.from({ length: MAX_BULK_DELETE + 1 }, (_, i) => `w${i}`);
    const plan = planBulkDelete({ loaded: true, ids });
    expect(plan.refused).toBe("over-cap");
  });
});

/**
 * The other half of the 2026-12-16 report: a person with 216 words pressed
 * delete-all and nothing was deleted, because the cap above refused the list
 * outright. A delete they asked for on screen is not the same thing as the
 * diff the client works out by itself, and neither guard may touch it.
 */
describe("a delete the person asked for", () => {
  it("sends the whole 216-word delete-all, with no cap and no load", () => {
    const ids = Array.from({ length: 216 }, (_, i) => `w${i}`);
    const plan = planBulkDelete({ loaded: false, ids, explicit: true });
    expect(plan.refused).toBeNull();
    expect(plan.ids).toHaveLength(216);
  });

  it("has no ceiling at any size", () => {
    const ids = Array.from({ length: 5000 }, (_, i) => `w${i}`);
    const plan = planBulkDelete({ loaded: false, ids, explicit: true });
    expect(plan.refused).toBeNull();
    expect(plan.ids).toHaveLength(5000);
  });

  it("still drops blanks, nulls and duplicates", () => {
    const plan = planBulkDelete({ loaded: false, ids: ["a", "a", "", null, "b"], explicit: true });
    expect(plan.ids).toEqual(["a", "b"]);
  });

  it("sends nothing for an empty list", () => {
    const plan = planBulkDelete({ loaded: false, ids: [], explicit: true });
    expect(plan.ids).toEqual([]);
    expect(plan.refused).toBeNull();
  });

  it("leaves the diff-computed delete guarded: no load, no send", () => {
    const diffed = diffEntries(baseline, []);
    const plan = planBulkDelete({ loaded: false, ids: diffed.removed, explicit: false });
    expect(plan.refused).toBe("dictionary-not-loaded");
    expect(plan.ids).toEqual([]);
  });
});
