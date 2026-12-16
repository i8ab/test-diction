import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * The question this answers: after a restore, a phone still holds its words
 * under the old ids while the server has the same words under new ids. When
 * the person presses delete-all with EN-AR active, does the delete name ids the
 * server really has, or does it name the old ones and leave the server's rows
 * to come back on the next load?
 *
 * Everything here is the real path: runAppBoot for the load, the real
 * deleteAllWordsInScope for the ids, the real flushPendingEntries for the
 * request. Only the network is a fake server that behaves like the real one:
 * a delete of an id it does not hold comes back as `missing`, and a row it
 * still holds stays there.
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

const server = {
  rows: [],
  failFetch: false,
  deleteCalls: [],
  patchCalls: [],
};

vi.mock("../src/lib/state/cloudApi.js", () => ({
  fetchBootstrap: async () => ({
    version: 7,
    siteBanner: null,
    examConfig: null,
    academicUnits: null,
  }),
  fetchMyAccount: async () => ({ code: "acc-1", name: "Tester", role: "user" }),
  fetchAccountsOnly: async () => [],
  fetchEntriesOnly: async () => {
    if (server.failFetch) throw new Error("network down");
    return server.rows.map((r) => ({ ...r }));
  },
  fetchLogsOnly: async () => [],
  saveAccountsOnly: async () => ({}),
  patchAccountFields: async () => ({}),
  fetchVersionOnly: async () => 7,
  SaveConflictError: class SaveConflictError extends Error {},
  patchEntry: async (e) => {
    server.patchCalls.push(String(e && e.id));
    return { version: 8, skipped: "" };
  },
  deleteEntryRemote: async () => 8,
  deleteEntriesBulk: async (ids) => {
    const missing = [];
    let deleted = 0;
    for (const id of ids) {
      const at = server.rows.findIndex((r) => String(r.id) === String(id));
      if (at >= 0) {
        server.rows.splice(at, 1);
        deleted += 1;
      } else {
        missing.push(String(id));
      }
    }
    server.deleteCalls.push(ids.map(String));
    return { version: 8, deleted, missing, refusedNotMine: [] };
  },
  invalidateScopedCaches: () => {},
}));

const WORDS = [
  { word: "apple", meaning: "تفاحة" },
  { word: "book", meaning: "كتاب" },
  { word: "car", meaning: "عربية" },
];

// What the server holds after a restore: the same three words, new ids.
const serverRows = () =>
  WORDS.map((w, i) => ({ id: `srv${i}`, section: "en-ar", pos: "noun", ...w }));
// What the phone still holds: the same three words under the ids it had before.
const deviceRows = () =>
  WORDS.map((w, i) => ({ id: `old${i}`, section: "en-ar", pos: "noun", ...w }));

function makeBootCtx(entries) {
  const ref = (v) => ({ current: v });
  const setter = () => vi.fn();
  return {
    entriesRef: ref(entries),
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
    mergeSectionEntries: (local, fromServer, section) => {
      const serverSide = (fromServer || []).filter((e) => e && e.section === section);
      const others = (local || []).filter((e) => e && e.section !== section);
      return [...serverSide, ...others];
    },
    syncBaseHistory: vi.fn(),
    setAuthError: vi.fn(),
    sessionExpiredNotice: "expired",
  };
}

function makeFlushCtx(boot) {
  const ref = (v) => ({ current: v });
  let chain = Promise.resolve();
  return {
    ...boot,
    enqueueSave: (fn) => {
      const next = chain.then(fn);
      chain = next.catch(() => {});
      return next;
    },
    pendingEntryOpsRef: ref([]),
    logsRef: ref([]),
    siteBannerRef: ref(null),
    examConfigRef: ref(null),
    recordVersionRef: ref(7),
    setSaveError: vi.fn(),
  };
}

/** The entries half of persistEntries, the way useCloudPersist does it. */
function makePersistEntries(ctx) {
  const { diffEntries } = requirePartialSave;
  const { enqueueEntryOps } = requireOpQueue;
  const { flushPendingEntries } = requireFlush;
  const { rowIdentity } = requireLocalOnly;
  return async (entriesFn, logFn, opts = {}) => {
    const explicitDelete = !!(opts && opts.explicitDelete === true);
    const base = ctx.entriesRef.current;
    const optimistic = entriesFn(base);
    ctx.setEntries(optimistic);
    ctx.entriesRef.current = optimistic;
    const { added, updated, removed } = diffEntries(base || [], optimistic);
    let identityKeys = [];
    if (explicitDelete && removed.length) {
      const gone = new Set(removed.map(String));
      identityKeys = (base || [])
        .filter((e) => e && e.id != null && gone.has(String(e.id)))
        .map((e) => rowIdentity(e));
    }
    if (added.length || updated.length || removed.length) {
      enqueueEntryOps({
        upserts: [...added, ...updated],
        removes: removed,
        explicitDelete,
        identityKeys,
      });
    }
    ctx.pendingEntryOpsRef.current.push({
      fn: entriesFn,
      logFn: logFn || null,
      removes: removed,
      explicitDelete,
      identityKeys,
    });
    await flushPendingEntries(ctx);
  };
}

let requirePartialSave;
let requireOpQueue;
let requireFlush;
let requireLocalOnly;

beforeEach(() => {
  for (const k of Object.keys(store)) delete store[k];
  store["twoTongues.section"] = "en-ar";
  store["twoTongues.personalCode"] = "acc-1";
  server.rows = serverRows();
  server.failFetch = false;
  server.deleteCalls = [];
  server.patchCalls = [];
});

async function loadModules() {
  requireLocalOnly = await import("../src/lib/state/localOnlyEntries.js");
  requirePartialSave = await import("../src/lib/state/partialSave.js");
  requireOpQueue = await import("../src/lib/state/opQueue.js");
  requireFlush = await import("../src/lib/state/cloudFlush.js");
  const boot = await import("../src/lib/state/cloudBootstrap.js");
  const mutations = await import("../src/lib/state/entryMutations.js");
  return { boot, mutations };
}

describe("delete-all after a restore", () => {
  it("a load first, then delete-all: the delete names the server ids and the words are gone", async () => {
    const { boot, mutations } = await loadModules();
    const bootCtx = makeBootCtx(deviceRows());
    await boot.runAppBoot(bootCtx, { current: false });

    // The load adopted the server's rows: same three words, server ids, once each.
    const loaded = bootCtx.entriesRef.current;
    expect(loaded.map((e) => String(e.id))).toEqual(["srv0", "srv1", "srv2"]);

    const ctx = makeFlushCtx(bootCtx);
    const persistEntries = makePersistEntries(ctx);
    const result = await mutations.deleteAllWordsInScope({
      section: "en-ar",
      entries: ctx.entriesRef.current,
      persistEntries,
      name: "Tester",
      accountCode: "acc-1",
    });

    expect(result.removed).toBe(3);
    expect(server.deleteCalls).toHaveLength(1);
    expect(server.deleteCalls[0].sort()).toEqual(["srv0", "srv1", "srv2"]);
    expect(server.rows).toHaveLength(0);

    // A fresh load finds nothing, which is what "deleted" has to mean.
    const after = makeBootCtx([]);
    await boot.runAppBoot(after, { current: false });
    expect(after.entriesRef.current.filter((e) => e.section === "en-ar")).toHaveLength(0);
  });

  it("a load that could not reach the server: the delete names the old ids and the words come back", async () => {
    const { boot, mutations } = await loadModules();
    server.failFetch = true;
    const bootCtx = makeBootCtx(deviceRows());
    await boot.runAppBoot(bootCtx, { current: false });

    // Offline: the phone kept its own rows, old ids and all.
    expect(bootCtx.entriesRef.current.map((e) => String(e.id))).toEqual([
      "old0",
      "old1",
      "old2",
    ]);

    const ctx = makeFlushCtx(bootCtx);
    const persistEntries = makePersistEntries(ctx);
    await mutations.deleteAllWordsInScope({
      section: "en-ar",
      entries: ctx.entriesRef.current,
      persistEntries,
      name: "Tester",
      accountCode: "acc-1",
    });

    // The screen is empty and nothing was reported as failed...
    expect(ctx.entriesRef.current).toHaveLength(0);
    expect(server.deleteCalls[0].sort()).toEqual(["old0", "old1", "old2"]);
    // ...but the server still holds all three under its own ids.
    expect(server.rows.map((r) => String(r.id)).sort()).toEqual([
      "srv0",
      "srv1",
      "srv2",
    ]);

    // And the next load puts them back.
    server.failFetch = false;
    const after = makeBootCtx([]);
    await boot.runAppBoot(after, { current: false });
    expect(after.entriesRef.current.filter((e) => e.section === "en-ar")).toHaveLength(3);
  });

  it("a delete the person asked for kills the words even when the load never ran", async () => {
    const { boot, mutations } = await loadModules();
    // The app could not read the dictionary when it started...
    server.failFetch = true;
    const bootCtx = makeBootCtx(deviceRows());
    await boot.runAppBoot(bootCtx, { current: false });
    expect(bootCtx.entriesRef.current.map((e) => String(e.id))).toEqual([
      "old0",
      "old1",
      "old2",
    ]);

    // ...and the connection is back by the time the person deletes.
    server.failFetch = false;
    const ctx = makeFlushCtx(bootCtx);
    const persistEntries = makePersistEntries(ctx);
    await mutations.deleteAllWordsInScope({
      section: "en-ar",
      entries: ctx.entriesRef.current,
      persistEntries,
      name: "Tester",
      accountCode: "acc-1",
    });

    // The old ids were not on the server, so the delete found the words by
    // word, meaning and section and removed the rows that really carry them.
    expect(server.deleteCalls).toHaveLength(2);
    expect(server.deleteCalls[0].sort()).toEqual(["old0", "old1", "old2"]);
    expect(server.deleteCalls[1].sort()).toEqual(["srv0", "srv1", "srv2"]);
    expect(server.rows).toHaveLength(0);

    // Nothing came back.
    const after = makeBootCtx([]);
    await boot.runAppBoot(after, { current: false });
    expect(after.entriesRef.current.filter((e) => e.section === "en-ar")).toHaveLength(0);
  });
});
