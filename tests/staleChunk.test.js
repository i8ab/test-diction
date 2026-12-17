import { describe, it, expect, beforeEach } from "vitest";

const store = {};
globalThis.sessionStorage = {
  getItem: (k) => (k in store ? store[k] : null),
  setItem: (k, v) => {
    store[k] = String(v);
  },
  removeItem: (k) => {
    delete store[k];
  },
};

const { shouldReloadForStaleChunk, recoverFromStaleChunk, markAppHealthy, STALE_CHUNK_WINDOW_MS } =
  await import("../src/lib/app/staleChunk.js");

let reloads = 0;
globalThis.window = {
  location: {
    reload() {
      reloads += 1;
    },
  },
};

beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k];
  reloads = 0;
});

describe("stale chunk recovery", () => {
  it("reloads when nothing has been tried yet", () => {
    expect(shouldReloadForStaleChunk(1_000_000, 0)).toBe(true);
  });

  it("refuses a second reload inside the window, so a loop cannot form", () => {
    const now = 1_000_000;
    expect(shouldReloadForStaleChunk(now, now - 1_000)).toBe(false);
    expect(shouldReloadForStaleChunk(now, now - STALE_CHUNK_WINDOW_MS + 1)).toBe(false);
  });

  it("allows a reload again once the window has passed", () => {
    const now = 1_000_000;
    expect(shouldReloadForStaleChunk(now, now - STALE_CHUNK_WINDOW_MS)).toBe(true);
  });

  it("reloads the page the first time and refuses the immediate second", () => {
    expect(recoverFromStaleChunk(5_000_000)).toBe(true);
    expect(reloads).toBe(1);
    expect(recoverFromStaleChunk(5_000_000 + 500)).toBe(false);
    expect(reloads).toBe(1);
  });

  it("reloads again after the window, which is what the old session latch broke", () => {
    expect(recoverFromStaleChunk(5_000_000)).toBe(true);
    expect(recoverFromStaleChunk(5_000_000 + STALE_CHUNK_WINDOW_MS + 1)).toBe(true);
    expect(reloads).toBe(2);
  });

  it("a healthy page clears the marker so the next deploy can recover", () => {
    recoverFromStaleChunk(5_000_000);
    expect(recoverFromStaleChunk(5_000_100)).toBe(false);
    markAppHealthy();
    expect(recoverFromStaleChunk(5_000_200)).toBe(true);
  });
});
