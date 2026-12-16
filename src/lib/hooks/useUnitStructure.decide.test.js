import { describe, it, expect } from "vitest";
import { decideMountFetch, countLessons } from "./useUnitStructure.js";

const structure = (sections) => ({ sections: sections.map((n, i) => ({ id: `S${i}`, lessons: Array.from({ length: n }, (_, j) => ({ id: `S${i}-${j}` })) })) });

describe("decideMountFetch", () => {
  it("fetches when the boot answer carried no structure", () => {
    expect(decideMountFetch({ bootValue: null, cachedValue: structure([2, 2]) })).toBe("fetch");
    expect(decideMountFetch({})).toBe("fetch");
  });

  it("seeds when the boot structure is all this device has", () => {
    expect(decideMountFetch({ bootValue: structure([2]), cachedValue: null })).toBe("seed");
    expect(decideMountFetch({ bootValue: structure([2]), cachedValue: structure([]) })).toBe("seed");
  });

  it("still seeds a value it cannot count, because the normaliser fills the defaults", () => {
    expect(decideMountFetch({ bootValue: {}, cachedValue: structure([2]) })).toBe("seed");
    expect(decideMountFetch({ bootValue: { units: [{ id: "u1" }] }, cachedValue: null })).toBe("seed");
  });

  it("seeds when the boot structure is at least as rich as the cache", () => {
    expect(decideMountFetch({ bootValue: structure([3, 3]), cachedValue: structure([2, 2]) })).toBe("seed");
    expect(decideMountFetch({ bootValue: structure([2, 2]), cachedValue: structure([2, 2]) })).toBe("seed");
  });

  it("refuses to overwrite a richer local copy with an older, poorer one", () => {
    expect(decideMountFetch({ bootValue: structure([2]), cachedValue: structure([3, 3, 3]) })).toBe("fetch");
  });

  it("counts sections and lessons together", () => {
    expect(countLessons(structure([2, 3]))).toBe(7);
    expect(countLessons(null)).toBe(0);
  });
});
