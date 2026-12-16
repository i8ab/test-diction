import { describe, it, expect } from "vitest";
import { pruneByIds } from "../src/lib/state/pruneEntries.js";

describe("dropping refused rows", () => {
  it("removes the refused ids and counts them", () => {
    const { kept, removed } = pruneByIds([{ id: "a" }, { id: "b" }, { id: "c" }], ["b"]);
    expect(kept.map((e) => e.id)).toEqual(["a", "c"]);
    expect(removed).toBe(1);
  });

  it("removes several and ignores ids that are not there", () => {
    const { kept, removed } = pruneByIds([{ id: 1 }, { id: 2 }], ["2", "9"]);
    expect(kept.map((e) => e.id)).toEqual([1]);
    expect(removed).toBe(1);
  });

  it("changes nothing without ids", () => {
    const list = [{ id: "a" }];
    expect(pruneByIds(list, []).kept).toBe(list);
    expect(pruneByIds(null, ["a"])).toEqual({ kept: [], removed: 0 });
  });
});
