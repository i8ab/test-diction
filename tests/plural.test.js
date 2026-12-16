import { describe, it, expect } from "vitest";
import { words } from "../src/lib/utils/plural.js";

describe("word counts", () => {
  it("says one word", () => {
    expect(words(1)).toBe("1 word");
  });
  it("says many words", () => {
    expect(words(0)).toBe("0 words");
    expect(words(2)).toBe("2 words");
    expect(words(54)).toBe("54 words");
  });
  it("treats junk as zero", () => {
    expect(words(undefined)).toBe("0 words");
    expect(words("3")).toBe("3 words");
  });
});
