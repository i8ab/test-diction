import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * The promise this pins down: a word only this device has must survive a load.
 *
 * The load path is runAppBoot itself, not a helper, because the bug being
 * chased is in how it combines the device's copy with the server's. Three of
 * the device rows are copies of server rows under old ids (what a restore
 * leaves behind); one is a word the server has never seen.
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

const serverRows = Array.from({ length: 216 }, (_, i) => ({
  id: `s${i}`,
  section: "en-ar",
  word: `word${i}`,
  meaning: `معنى${i}`,
  pos: "noun",
}));

const deviceOnly = {
  id: "deviceonly1",
  section: "en-ar",
  word: "zzz device only word",
  meaning: "كلمة على الجهاز بس",
  pos: "unclassified",
};

const clones = [0, 1, 2].map((n) => ({
  ...serverRows[n],
  id: `oldcopy${n}`,
}));

vi.mock("../src/lib/state/cloudApi.js", () => ({
  fetchBootstrap: async () => ({ version: 7, siteBanner: null, examConfig: null, academicUnits: null }),
  fetchMyAccount: async () => ({ code: "acc-1", name: "Tester", role: "user" }),
  fetchAccountsOnly: async () => [],
  fetchEntriesOnly: async () => serverRows.map((r) => ({ ...r })),
  fetchLogsOnly: async () => [],
  saveAccountsOnly: async () => ({}),
  patchAccountFields: async () => ({}),
  fetchVersionOnly: async () => 7,
  SaveConflictError: class SaveConflictError extends Error {},
  patchEntry: vi.fn(async () => ({ version: 8, skipped: "" })),
  deleteEntryRemote: async () => 8,
  deleteEntriesBulk: async () => ({ version: 8, deleted: 0, missing: [], refusedNotMine: [] }),
  invalidateScopedCaches: () => {},
}));

function makeCtx(overrides = {}) {
  const ref = (v) => ({ current: v });
  const setter = () => vi.fn();
  return {
    entriesRef: ref([...serverRows, ...clones, deviceOnly]),
    accountsRef: ref([]),
    loadedSectionsRef: ref(new Set()),
    lastSyncedEntriesRef: ref(null),
    pendingRemoveCodesRef: ref([]),
    pendingApprovedCodesRef: ref([]),
    academicUnitsRef: ref(null),
    migrationDoneRef: ref(false),
    savedPersonalCode: "acc-1",
    setEntries: setter(),
    setEntriesLoaded: setter(),
    setAccounts: setter(),
    setAccountsLoaded: setter(),
    setLogs: setter(),
    setLogsLoaded: setter(),
    setSiteBanner: setter(),
    setExamConfig: setter(),
    setAcademicUnits: setter(),
    setIsOffline: setter(),
    setOfflineCachedAt: setter(),
    setLoadError: setter(),
    setName: setter(),
    setIsAdmin: setter(),
    setIsTeacher: setter(),
    setAccountCode: setter(),
    setAuthStage: setter(),
    setVaultAccounts: setter(),
    setMainAccountCodeState: setter(),
    commitRecordVersion: vi.fn(),
    // The real one lives in App.jsx: the loaded section comes from the server,
    // other sections keep what the device has.
    mergeSectionEntries: (local, server, section) => {
      const fromServer = (server || []).filter((e) => e && e.section === section);
      const others = (local || []).filter((e) => e && e.section !== section);
      return [...fromServer, ...others];
    },
    syncBaseHistory: vi.fn(),
    setAuthError: vi.fn(),
    sessionExpiredNotice: "expired",
    ...overrides,
  };
}

beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k];
  store["twoTongues.section"] = "en-ar";
  store["twoTongues.personalCode"] = "acc-1";
});

describe("runAppBoot keeps a word only this device has", () => {
  it("keeps the device-only row, drops the old-id copies, and queues the row", async () => {
    const { runAppBoot } = await import("../src/lib/state/cloudBootstrap.js");
    const ctx = makeCtx();
    await runAppBoot(ctx, { current: false });

    const lastSet = ctx.setEntries.mock.calls.map((c) => c[0]).filter(Array.isArray).pop() || [];
    const ids = lastSet.map((e) => String(e.id));
    const words = lastSet.map((e) => e.word);

    // The server's 216 rows are there, exactly once each.
    expect(ids.filter((id) => id.startsWith("s"))).toHaveLength(216);
    expect(words.filter((w) => w === serverRows[0].word)).toHaveLength(1);
    // The old-id copies are gone.
    expect(ids.some((id) => id.startsWith("oldcopy"))).toBe(false);
    // The device-only word survived and is on screen.
    expect(words).toContain(deviceOnly.word);
    expect(lastSet).toHaveLength(217);

    // And it reached the wire: the boot queues it and drains the queue at
    // once, so the proof is the upsert itself, not a leftover op.
    const api = await import("../src/lib/state/cloudApi.js");
    const sentIds = api.patchEntry.mock.calls.map((c) => String(c[0] && c[0].id));
    expect(sentIds).toContain(deviceOnly.id);
    const { entryOps } = await import("../src/lib/state/opQueue.js");
    expect(entryOps()).toHaveLength(0);
  });
});
