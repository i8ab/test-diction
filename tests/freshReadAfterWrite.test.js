import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * A reload right after a delete must not hand the app the list from before it.
 *
 * The entries endpoint answers with `public, max-age=10, stale-while-revalidate=30`,
 * and the app deliberately does not bust that cache on a normal boot read. So a
 * write arms a flag that makes the next read bypass the cache - but the flag
 * lived in the tab, and the reload that follows a delete is exactly when it was
 * needed and gone. The proof on production showed the deleted words back on
 * screen 8 seconds after the reload, from that cache, with no strip, because
 * the read had "succeeded".
 */

const store = {};
globalThis.localStorage = {
  getItem: (k) => (k in store ? store[k] : null),
  setItem: (k, v) => {
    store[k] = String(v);
  },
  removeItem: (k) => {
    delete store[k];
  },
  key: (i) => Object.keys(store)[i] ?? null,
  get length() {
    return Object.keys(store).length;
  },
};

const calls = [];
globalThis.fetch = vi.fn(async (url, init) => {
  calls.push({ url: String(url), init });
  return {
    ok: true,
    json: async () => ({ entries: [] }),
  };
});

beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k];
  calls.length = 0;
  vi.resetModules();
});

describe("a read after a write", () => {
  it("bypasses the entries cache, and the next one does not", async () => {
    const api = await import("../src/lib/state/cloudApi.js");
    api.invalidateScopedCaches();
    await api.fetchEntriesOnly({ section: "ar-ar" });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain("_t=");
    expect(calls[0].init && calls[0].init.cache).toBe("no-store");

    // A second read of the same section is served from the in-memory list, so
    // ask for another one: the bypass is spent, this one may use the cache.
    await api.fetchEntriesOnly({ section: "en-ar" });
    expect(calls).toHaveLength(2);
    expect(calls[1].url).not.toContain("_t=");
  });

  it("still bypasses it after a reload, which is the case that was broken", async () => {
    const first = await import("../src/lib/state/cloudApi.js");
    first.invalidateScopedCaches();
    // The page reloads: every module is new, the tab flag is gone.
    vi.resetModules();
    const second = await import("../src/lib/state/cloudApi.js");
    await second.fetchEntriesOnly({ section: "ar-ar" });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toContain("_t=");
    expect(calls[0].init && calls[0].init.cache).toBe("no-store");
    // One fresh read is enough: the marker is spent.
    expect(store["twoTongues.readFreshEntriesAt"]).toBeUndefined();
  });

  it("keeps the marker when the read fails, so the retry is fresh too", async () => {
    const api = await import("../src/lib/state/cloudApi.js");
    api.invalidateScopedCaches();
    globalThis.fetch = vi.fn(async () => ({ ok: false, json: async () => ({}) }));
    await expect(api.fetchEntriesOnly({ section: "ar-ar" })).rejects.toThrow();
    expect(store["twoTongues.readFreshEntriesAt"]).toBeTruthy();
  });
});
