import { describe, it, expect } from "vitest";
import { beadIndexForAngle, signedBeadDelta } from "../src/lib/utils/tasbihDrag.js";

const TOP = -Math.PI / 2;
const STEP = (Math.PI * 2) / 33;

describe("tasbih bead ring", () => {
  it("puts bead 0 at the top in both directions", () => {
    expect(beadIndexForAngle(TOP)).toBe(0);
    expect(beadIndexForAngle(TOP, { isAr: true })).toBe(0);
  });

  it("walks clockwise in LTR and anti-clockwise in RTL", () => {
    // A quarter turn clockwise from the top is about 8 beads.
    const quarter = TOP + Math.PI / 2;
    expect(beadIndexForAngle(quarter)).toBe(8);
    // The same physical point mirrored is 33 - 8 = 25 for RTL.
    expect(beadIndexForAngle(quarter, { isAr: true })).toBe(25);
  });

  it("wraps past the last bead back to the first", () => {
    const justBeforeTop = TOP - STEP * 0.9;
    expect(beadIndexForAngle(justBeforeTop)).toBe(32);
  });

  it("measures the shortest way round the ring", () => {
    expect(signedBeadDelta(32, 0)).toBe(1);
    expect(signedBeadDelta(0, 32)).toBe(-1);
    expect(signedBeadDelta(3, 6)).toBe(3);
    expect(signedBeadDelta(6, 3)).toBe(-3);
    expect(signedBeadDelta(0, 16)).toBe(16);
  });

  it("counts a full lap as one bead per step", () => {
    let total = 0;
    let prev = beadIndexForAngle(TOP);
    for (let i = 1; i <= 33; i++) {
      const idx = beadIndexForAngle(TOP + STEP * i);
      total += signedBeadDelta(prev, idx);
      prev = idx;
    }
    expect(total).toBe(33);
    expect(prev).toBe(0);
  });
});
