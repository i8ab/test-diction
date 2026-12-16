import { describe, it, expect, vi, beforeEach } from "vitest";

// The retry path is what decides whether a burst converges: after a 409 the
// flush has to send the write again with the version the server just told it.
const patchAccountFields = vi.fn();
const saveAccountsOnly = vi.fn();

vi.mock("./cloudApi", async () => {
  const actual = await vi.importActual("./cloudApi");
  return {
    ...actual,
    patchAccountFields: (...a) => patchAccountFields(...a),
    saveAccountsOnly: (...a) => saveAccountsOnly(...a),
    fetchVersionOnly: async () => 0,
  };
});

const { flushPendingAccounts } = await import("./cloudFlush");
const { SaveConflictError } = await import("./cloudApi");

function makeCtx(account, ops, version) {
  const refs = {
    pendingAccountOpsRef: { current: ops },
    pendingRemoveCodesRef: { current: new Set() },
    pendingApprovedCodesRef: { current: new Set() },
    entriesRef: { current: [] },
    accountsRef: { current: [account] },
    logsRef: { current: [] },
    siteBannerRef: { current: null },
    recordVersionRef: { current: version },
  };
  return {
    ...refs,
    enqueueSave: (task) => task(),
    commitRecordVersion: (v) => {
      refs.recordVersionRef.current = v;
    },
    setAccounts: () => {},
    setLogs: () => {},
    setEntries: () => {},
    setSiteBanner: () => {},
    setSaveError: () => {},
    accountCode: "ACC",
  };
}

const account = { code: "ACC", studied: ["w1"], achievements: ["quiz_1"] };
const op = { fn: (list) => list.map((a) => (a.code === "ACC" ? { ...a, studied: ["w1", "w2"] } : a)) };

describe("a conflicted save is retried with the fresh version", () => {
  beforeEach(() => {
    patchAccountFields.mockReset();
    saveAccountsOnly.mockReset();
  });

  it("sends the write again after the server's version comes back", async () => {
    patchAccountFields
      .mockRejectedValueOnce(new SaveConflictError({ accounts: [account], version: 42 }))
      .mockResolvedValueOnce({ version: 43, account: { ...account, studied: ["w1", "w2"] } });

    const ctx = makeCtx(account, [op], 41);
    await flushPendingAccounts(ctx);

    expect(patchAccountFields).toHaveBeenCalledTimes(2);
    // second attempt carries the version from the conflict, not the stale 41
    expect(patchAccountFields.mock.calls[1][2]).toBe(42);
    expect(ctx.recordVersionRef.current).toBe(43);
    expect(ctx.pendingAccountOpsRef.current).toHaveLength(0);
  });
});
