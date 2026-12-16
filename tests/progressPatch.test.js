import { describe, it, expect, beforeEach } from "vitest";
import {
  progressPatchFromAccount,
  noteProgressConfirmed,
  forgetProgressBaseline,
} from "../src/lib/state/progressPatch.js";

/**
 * A studied toggle used to send the whole studied array and studiedAt map on
 * every press (5.8 KB for 65 studied words). Once the server state is known,
 * only the ids that changed should travel.
 */

const account = (over = {}) => ({
  code: "c1",
  studied: ["a", "b"],
  favorites: ["a"],
  studiedAt: { a: 1, b: 2 },
  xp: 10,
  ...over,
});

beforeEach(() => {
  forgetProgressBaseline("c1");
});

describe("progress patch without a baseline", () => {
  it("sends the lists as a replace, which the server already understands", () => {
    const patch = progressPatchFromAccount(account(), "c1");
    expect(patch.studied).toEqual(["a", "b"]);
    expect(patch.studiedReplace).toBe(true);
    expect(patch.favorites).toEqual(["a"]);
    expect(patch.favoritesReplace).toBe(true);
    expect(patch.studiedAt).toEqual({ a: 1, b: 2 });
  });
});

describe("progress patch once the server state is known", () => {
  it("sends only the added and removed ids", () => {
    noteProgressConfirmed("c1", account());
    const patch = progressPatchFromAccount(
      account({ studied: ["a", "c"], studiedAt: { a: 1, c: 9 } }),
      "c1"
    );
    expect(patch.studied).toBeUndefined();
    expect(patch.studiedReplace).toBeUndefined();
    expect(patch.studiedAdd).toEqual(["c"]);
    expect(patch.studiedRemove).toEqual(["b"]);
    expect(patch.studiedAtSet).toEqual({ c: 9 });
    // A cleared stamp is not sent: studiedAt records the days studied, and the
    // streak reads it, so un-marking must not erase the day.
    expect(patch.studiedAtUnset).toBeUndefined();
  });

  it("carries no studied keys at all when nothing changed", () => {
    noteProgressConfirmed("c1", account());
    const patch = progressPatchFromAccount(account(), "c1");
    expect(patch.studied).toBeUndefined();
    expect(patch.studiedAdd).toBeUndefined();
    expect(patch.studiedRemove).toBeUndefined();
    expect(patch.studiedAt).toBeUndefined();
    expect(patch.xp).toBe(10);
  });

  it("diffs favorites the same way", () => {
    noteProgressConfirmed("c1", account());
    const patch = progressPatchFromAccount(account({ favorites: [] }), "c1");
    expect(patch.favoritesRemove).toEqual(["a"]);
    expect(patch.favoritesAdd).toBeUndefined();
  });

  it("falls back to a replace after the baseline is dropped", () => {
    noteProgressConfirmed("c1", account());
    forgetProgressBaseline("c1");
    const patch = progressPatchFromAccount(account({ studied: ["a"] }), "c1");
    expect(patch.studied).toEqual(["a"]);
    expect(patch.studiedReplace).toBe(true);
  });
});
