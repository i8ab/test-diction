import { describe, it, expect, beforeEach } from "vitest";
import {
  noteBootPayload,
  noteBootFailure,
  getBootUnitStructure,
  isBootSettled,
  subscribeBoot,
  resetBootPayload,
} from "../src/lib/state/bootPayload.js";
import { decideMountFetch } from "../src/lib/hooks/useUnitStructure.js";

beforeEach(() => resetBootPayload());

describe("the boot answer is handed over", () => {
  it("starts unsettled, so nothing is decided before the boot answers", () => {
    expect(isBootSettled()).toBe(false);
    expect(getBootUnitStructure()).toBeNull();
    expect(decideMountFetch({ bootValue: getBootUnitStructure() })).toBe("fetch");
  });

  it("carries the unit structure when the boot sent one", () => {
    noteBootPayload({ version: 9, unitStructure: { units: [{ id: "u1" }] } });
    expect(isBootSettled()).toBe(true);
    expect(getBootUnitStructure()).toEqual({ units: [{ id: "u1" }] });
    expect(decideMountFetch({ bootValue: getBootUnitStructure() })).toBe("seed");
  });

  it("settles with nothing when the boot sent no structure", () => {
    noteBootPayload({ version: 9, unitStructure: null });
    expect(isBootSettled()).toBe(true);
    expect(getBootUnitStructure()).toBeNull();
    expect(decideMountFetch({ bootValue: getBootUnitStructure() })).toBe("fetch");
  });

  it("settles on failure so a device that could not reach the server still fetches", () => {
    noteBootFailure();
    expect(isBootSettled()).toBe(true);
    expect(getBootUnitStructure()).toBeNull();
    expect(decideMountFetch({ bootValue: getBootUnitStructure() })).toBe("fetch");
  });

  it("tells subscribers once, and they can unsubscribe", () => {
    let calls = 0;
    const off = subscribeBoot(() => { calls += 1; });
    noteBootPayload({ unitStructure: { units: [] } });
    expect(calls).toBe(1);
    off();
    noteBootPayload({ unitStructure: { units: [] } });
    expect(calls).toBe(1);
  });
});
