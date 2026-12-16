import { describe, it, expect, beforeEach, vi } from "vitest";

/**
 * The strip's job: never let a screen full of saved rows look current.
 *
 * 2026-12-16: a device displayed "53 words, 53 to learn" while the server held
 * five. The rows came from the saved copy at boot, the server's answer never
 * replaced them, and nothing on screen said so.
 */
// A fresh module per test: the state is module-level and shared otherwise.
async function fresh() {
  vi.resetModules();
  return import("../src/lib/state/dataStatus.js");
}

describe("dataStatus", () => {
  it("marks the screen stale when the page boots from the saved copy", async () => {
    const { noteCachedStart, getDataStatus } = await fresh();
    expect(getDataStatus().staleEntries).toBe(false);
    noteCachedStart("entries");
    expect(getDataStatus().staleEntries).toBe(true);
    expect(getDataStatus().staleAt).toBeGreaterThan(0);
  });

  it("clears it when the first real load answers", async () => {
    const { noteCachedStart, noteFetchSuccess, getDataStatus } = await fresh();
    noteCachedStart("entries");
    noteFetchSuccess("entries");
    expect(getDataStatus().staleEntries).toBe(false);
  });

  it("counts a cached start as not-loaded for the delete guard", async () => {
    const mod = await fresh();
    mod.noteCachedStart("entries");
    // A cached start is not a load: the guard must still refuse deletes.
    expect(mod.entriesEverLoaded()).toBe(false);
    mod.noteFetchSuccess("entries");
    expect(mod.entriesEverLoaded()).toBe(true);
  });

  it("does not touch the account flag when the dictionary boots from cache", async () => {
    const { noteCachedStart, getDataStatus } = await fresh();
    noteCachedStart("entries");
    expect(getDataStatus().staleAccount).toBe(false);
  });
});
