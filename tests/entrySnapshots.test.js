import { describe, it, expect } from "vitest";
import {
  pushSnapshot,
  MAX_SNAPSHOTS,
  MAX_ENTRIES,
} from "../lib/entrySnapshots.js";

/**
 * The net that means tonight's wipe is undoable from the app's own data.
 *
 * 2026-12-16: 53 rows became 0 in one request and nothing server-side kept a
 * copy. These pin the two things that make the copies safe to keep: they are
 * bounded, and an empty dictionary is never stored (an empty copy cannot undo
 * anything and would push a useful one out).
 */
const words = (n) =>
  Array.from({ length: n }, (_, i) => ({ id: `w${i}`, word: `word${i}`, meaning: `معنى ${i}` }));

describe("pushSnapshot", () => {
  it("keeps the newest copies and drops the oldest past the cap", () => {
    let list = [];
    for (let i = 0; i < MAX_SNAPSHOTS + 2; i++) {
      list = pushSnapshot(list, words(3), { reason: "test", version: i });
    }
    expect(list).toHaveLength(MAX_SNAPSHOTS);
    // The last one in is the last one kept.
    expect(list[list.length - 1].version).toBe(MAX_SNAPSHOTS + 1);
    expect(list[0].version).toBe(2);
  });

  it("never stores an empty dictionary", () => {
    expect(pushSnapshot([], [])).toEqual([]);
    expect(pushSnapshot([], null)).toEqual([]);
  });

  it("caps the entries it copies and says it was truncated", () => {
    const snap = pushSnapshot([], words(MAX_ENTRIES + 25), { version: 7 })[0];
    expect(snap.entries).toHaveLength(MAX_ENTRIES);
    expect(snap.count).toBe(MAX_ENTRIES + 25);
    expect(snap.truncated).toBe(true);
  });

  it("does not mark a dictionary that fits as truncated", () => {
    const snap = pushSnapshot([], words(4), { version: 7 })[0];
    expect(snap.count).toBe(4);
    expect(snap.truncated).toBe(false);
  });

  it("records what the copy is for", () => {
    const snap = pushSnapshot([], words(2), { reason: "bulk-delete", version: 9, actorCode: "ABC" })[0];
    expect(snap.reason).toBe("bulk-delete");
    expect(snap.version).toBe(9);
    expect(snap.actorCode).toBe("ABC");
    expect(typeof snap.at).toBe("number");
  });

  it("keeps the entries themselves, so a row can be rebuilt", () => {
    const snap = pushSnapshot([], words(2))[0];
    expect(snap.entries[0]).toEqual({ id: "w0", word: "word0", meaning: "معنى 0" });
  });
});
