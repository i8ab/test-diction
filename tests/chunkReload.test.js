import { describe, it, expect } from "vitest";
import { shouldReload, RELOAD_WINDOW_MS } from "../src/lib/utils/chunkReload.js";

describe("chunk reload guard", () => {
  it("reloads the first time a chunk fails", () => {
    expect(shouldReload(null, 1000)).toBe(true);
    expect(shouldReload("", 1000)).toBe(true);
  });

  it("does not reload again straight after a reload", () => {
    const now = 100000;
    expect(shouldReload(String(now - 1000), now)).toBe(false);
    expect(shouldReload(String(now - RELOAD_WINDOW_MS + 1), now)).toBe(false);
  });

  it("allows another reload once the window has passed", () => {
    const now = 100000;
    expect(shouldReload(String(now - RELOAD_WINDOW_MS - 1), now)).toBe(true);
  });

  it("treats a junk stored value as no previous reload", () => {
    expect(shouldReload("not-a-time", 1000)).toBe(true);
  });
});
