import { describe, it, expect } from "vitest";
import { isBlockActiveNow } from "../src/lib/state/schedule.js";

const block = (start, end) => ({ id: "b", title: "t", type: "study", start, end });

describe("isBlockActiveNow", () => {
  it("is not active after the block has ended", () => {
    expect(isBlockActiveNow(block("08:00", "09:00"), 10 * 60, true)).toBe(false);
  });
  it("is active inside the block", () => {
    expect(isBlockActiveNow(block("08:00", "09:00"), 8 * 60 + 30, true)).toBe(true);
  });
  it("is active on the last minute, not on the end minute", () => {
    expect(isBlockActiveNow(block("08:00", "09:00"), 8 * 60 + 59, true)).toBe(true);
    expect(isBlockActiveNow(block("08:00", "09:00"), 9 * 60, true)).toBe(false);
  });
  it("never marks a zero-length block as now", () => {
    expect(isBlockActiveNow(block("07:00", "07:00"), 7 * 60, true)).toBe(false);
    expect(isBlockActiveNow(block("07:00", "07:00"), 12 * 60, true)).toBe(false);
  });
  it("treats a block that crosses midnight as running only before midnight", () => {
    expect(isBlockActiveNow(block("23:00", "00:30"), 23 * 60 + 30, true)).toBe(true);
    expect(isBlockActiveNow(block("23:00", "00:30"), 10, true)).toBe(false);
  });
  it("is never active on another day", () => {
    expect(isBlockActiveNow(block("08:00", "09:00"), 8 * 60 + 30, false)).toBe(false);
  });
  it("ignores blocks without a time", () => {
    expect(isBlockActiveNow({ id: "b", title: "t", type: "study" }, 8 * 60, true)).toBe(false);
  });
});
