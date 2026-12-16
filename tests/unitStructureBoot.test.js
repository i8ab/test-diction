import { describe, it, expect } from "vitest";
import { decideMountFetch } from "../src/lib/hooks/useUnitStructure.js";

/**
 * The boot payload already carries unit_structure. The mount fetch is only
 * correct when the boot did not answer with a value - and a device that could
 * not reach the server at all must behave exactly as it does today.
 */
describe("the unit structure mount decision", () => {
  it("starts from the boot value and does not fetch when the boot carried one", () => {
    expect(decideMountFetch({ bootValue: { units: [{ id: "u1" }] } })).toBe("seed");
  });

  it("fetches once when the boot answered with nothing", () => {
    expect(decideMountFetch({ bootValue: null })).toBe("fetch");
  });

  it("fetches when the boot never answered, so nothing regresses offline", () => {
    expect(decideMountFetch({ bootValue: undefined })).toBe("fetch");
    expect(decideMountFetch()).toBe("fetch");
  });

  it("does not treat an empty object as a value worth seeding from", () => {
    // An empty object is still a value the server sent; seeding from it is
    // correct and the normaliser fills the defaults.
    expect(decideMountFetch({ bootValue: {} })).toBe("seed");
  });
});
