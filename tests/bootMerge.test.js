import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  fetchBootstrap,
  fetchVersionOnly,
  fetchSettings,
  invalidateScopedCaches,
} from "../src/lib/state/cloudApi.js";

/**
 * A signed-in load used to make four calls to /api/jsonbin, and two of them
 * asked for facts the boot response already carried. The boot response seeds
 * those caches now. These tests pin both halves: the seeding, and the old
 * behaviour when the boot call fails.
 */
const res = (status, body) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
  headers: { get: () => null },
});

const BOOT = {
  version: 42,
  siteBanner: null,
  examConfig: { enabled: false, exams: [] },
  academicUnits: [{ id: "u1", name: "Unit 1" }],
  unitStructure: { units: [{ id: "u1" }] },
};

beforeEach(() => {
  global.fetch = vi.fn();
  invalidateScopedCaches();
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("the boot response answers what the load asks for next", () => {
  it("seeds the version so the separate version call never happens", async () => {
    global.fetch.mockResolvedValue(res(200, BOOT));
    await fetchBootstrap();
    expect(global.fetch).toHaveBeenCalledTimes(1);

    const version = await fetchVersionOnly();
    expect(version).toBe(42);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it("seeds the settings keys so the separate settings call never happens", async () => {
    global.fetch.mockResolvedValue(res(200, BOOT));
    await fetchBootstrap();

    const settings = await fetchSettings("unit_structure,version");
    expect(settings.unitStructure).toEqual(BOOT.unitStructure);
    expect(settings.version).toBe(42);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it("serves every seeded settings key the load asks for", async () => {
    global.fetch.mockResolvedValue(res(200, BOOT));
    await fetchBootstrap();
    expect((await fetchSettings("exam_config,version")).examConfig).toEqual(BOOT.examConfig);
    expect((await fetchSettings("academic_units,version")).academicUnits).toEqual(
      BOOT.academicUnits
    );
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it("asks for bootstrap on the same route and scope as before", async () => {
    global.fetch.mockResolvedValue(res(200, BOOT));
    await fetchBootstrap();
    expect(String(global.fetch.mock.calls[0][0])).toContain("/api/jsonbin?scope=bootstrap");
  });
});

describe("a boot that fails changes nothing", () => {
  it("seeds nothing, so the old call path still fetches", async () => {
    global.fetch.mockRejectedValueOnce(new Error("network down"));
    await expect(fetchBootstrap()).rejects.toThrow();

    global.fetch.mockResolvedValue(res(200, { version: 7 }));
    expect(await fetchVersionOnly()).toBe(7);
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it("seeds nothing when the server answers with an error status", async () => {
    global.fetch.mockResolvedValue(res(503, { error: "unavailable" }));
    await expect(fetchBootstrap()).rejects.toThrow();

    global.fetch.mockResolvedValue(res(200, { version: 9 }));
    expect(await fetchVersionOnly()).toBe(9);
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });
});

describe("a stale boot answer never moves the client backwards", () => {
  it("keeps the newer cached version and its settings", async () => {
    global.fetch.mockResolvedValue(res(200, { version: 50 }));
    expect(await fetchVersionOnly({ fresh: true })).toBe(50);

    global.fetch.mockResolvedValue(res(200, { ...BOOT, version: 41 }));
    await fetchBootstrap({ fresh: true });

    expect(await fetchVersionOnly()).toBe(50);
  });
});

describe("a call that starts while the boot is running still costs nothing", () => {
  it("waits for the boot answer instead of asking a second time", async () => {
    let releaseBoot;
    const bootGate = new Promise((resolve) => {
      releaseBoot = resolve;
    });
    global.fetch.mockImplementation(async (url) => {
      if (String(url).includes("scope=bootstrap")) {
        await bootGate;
        return res(200, BOOT);
      }
      return res(200, { version: 99 });
    });

    const boot = fetchBootstrap();
    // These fire on mount, before the boot answer is back.
    const versionPromise = fetchVersionOnly();
    const settingsPromise = fetchSettings("unit_structure,version");
    releaseBoot();

    const [version, settings] = await Promise.all([versionPromise, settingsPromise]);
    await boot;

    expect(version).toBe(42);
    expect(settings.unitStructure).toEqual(BOOT.unitStructure);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it("falls back to its own fetch when the boot it waited for failed", async () => {
    global.fetch.mockImplementation(async (url) => {
      if (String(url).includes("scope=bootstrap")) throw new Error("boom");
      return res(200, { version: 11 });
    });

    const boot = fetchBootstrap().catch(() => null);
    const version = await fetchVersionOnly();
    await boot;

    expect(version).toBe(11);
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });
});

describe("a settings read that fires before the boot still shares it", () => {
  it("starts the boot itself and answers from it", async () => {
    global.fetch.mockResolvedValue(res(200, BOOT));
    const settings = await fetchSettings("unit_structure,version");
    expect(settings.unitStructure).toEqual(BOOT.unitStructure);
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(String(global.fetch.mock.calls[0][0])).toContain("scope=bootstrap");
  });

  it("asks the settings route for a key the boot payload does not carry", async () => {
    global.fetch.mockImplementation(async (url) => {
      if (String(url).includes("scope=bootstrap")) return res(200, BOOT);
      return res(200, { some_future_key: "hi" });
    });
    const settings = await fetchSettings("some_future_key");
    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(String(global.fetch.mock.calls[1][0])).toContain("scope=settings");
    expect(settings).toEqual({ some_future_key: "hi" });
  });

  it("answers a null setting from the boot instead of asking again", async () => {
    global.fetch.mockResolvedValue(res(200, { ...BOOT, unitStructure: null }));
    const settings = await fetchSettings("unit_structure,version");
    expect(settings.unitStructure).toBeNull();
    expect(settings.version).toBe(42);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it("a version read before the boot shares it too", async () => {
    global.fetch.mockResolvedValue(res(200, BOOT));
    expect(await fetchVersionOnly()).toBe(42);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
});
