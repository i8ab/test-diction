import { describe, it, expect } from "vitest";
import {
  addTombstones,
  isTombstoned,
  partitionTombstoned,
  pruneTombstones,
  TOMBSTONE_LIMIT,
} from "../lib/entryTombstones.js";

describe("entry tombstones", () => {
  it("refuses to re-add a deleted id and allows a different one", () => {
    const list = addTombstones([], ["w1"]);
    const { allowed, refused } = partitionTombstoned(
      [{ id: "w1", word: "back" }, { id: "w2", word: "new" }],
      list
    );
    expect(refused.map((e) => e.id)).toEqual(["w1"]);
    expect(allowed.map((e) => e.id)).toEqual(["w2"]);
    expect(isTombstoned("w1", list)).toBe(true);
    expect(isTombstoned("w2", list)).toBe(false);
  });

  it("keeps the newest ids and drops the oldest past the cap", () => {
    let list = [];
    for (let i = 0; i < TOMBSTONE_LIMIT + 20; i++) {
      list = addTombstones(list, ["id" + i], 1000 + i);
    }
    expect(list.length).toBe(TOMBSTONE_LIMIT);
    expect(isTombstoned("id0", list)).toBe(false);
    expect(isTombstoned("id" + (TOMBSTONE_LIMIT + 19), list)).toBe(true);
  });

  it("does not duplicate an id that is deleted twice", () => {
    let list = addTombstones([], ["w1"], 1);
    list = addTombstones(list, ["w1"], 2);
    expect(list.filter((t) => t.id === "w1").length).toBe(1);
  });

  it("ignores empty input", () => {
    expect(pruneTombstones(null)).toEqual([]);
    expect(addTombstones([], [])).toEqual([]);
  });
});
