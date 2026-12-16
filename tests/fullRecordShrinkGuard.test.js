import { describe, it, expect } from "vitest";
import { shouldSweepOrphans } from "../lib/jsonbinDb.js";

/**
 * A full-record save deletes every row its payload leaves out. With a short
 * payload that is a wipe: a device that lost its list sends what it has, and
 * everything else goes. The guard keeps the rows instead. A delete the person
 * asked for does not come through this path.
 */
describe("shouldSweepOrphans", () => {
  it("lets a save remove a couple of rows out of a full list", () => {
    expect(shouldSweepOrphans(2, 216)).toBe(true);
    expect(shouldSweepOrphans(5, 216)).toBe(true);
  });

  it("refuses a sweep that would remove most of the dictionary", () => {
    expect(shouldSweepOrphans(216, 216)).toBe(false);
    expect(shouldSweepOrphans(11, 20)).toBe(false);
  });

  it("refuses a sweep of many rows even when the server holds few", () => {
    expect(shouldSweepOrphans(6, 6)).toBe(false);
  });

  it("does nothing when there is nothing to remove", () => {
    expect(shouldSweepOrphans(0, 0)).toBe(true);
    expect(shouldSweepOrphans(0, 216)).toBe(true);
  });
});
