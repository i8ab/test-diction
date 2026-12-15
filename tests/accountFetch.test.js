import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fetchMyAccount, NoSessionError } from "../src/lib/state/cloudApi.js";
import { sessionVerdict, SESSION_STALE, SESSION_UNKNOWN, SESSION_OK } from "../src/lib/state/sessionVerdict.js";

/**
 * The account fetch is what tells the boot path whether this browser still has
 * a session. Only a confirmed 401 may count as "stale": a cached 401, an empty
 * answer, a network failure and a server error all have to stay distinguishable,
 * because the guard that signs a stale identity out must never fire on the
 * others.
 */
const res = (status, body) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});

beforeEach(() => {
  global.fetch = vi.fn();
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("fetchMyAccount", () => {
  it("returns the caller's profile", async () => {
    global.fetch.mockResolvedValue(
      res(200, { account: { publicId: "pid-1", username: "sara", role: "student" } })
    );
    const account = await fetchMyAccount("pid-1", { fresh: true });
    expect(account.username).toBe("sara");
    // The client keys accounts by the opaque public id, never the code.
    expect(account.code).toBe("pid-1");
  });

  it("throws a typed error on a confirmed 401", async () => {
    global.fetch.mockResolvedValue(res(401, { error: "sign_in_required" }));
    await expect(fetchMyAccount("pid-1", { fresh: true })).rejects.toBeInstanceOf(NoSessionError);
    const error = await fetchMyAccount("pid-1", { fresh: true }).catch((e) => e);
    expect(error.status).toBe(401);
    expect(sessionVerdict(error)).toBe(SESSION_STALE);
  });

  it("still reports stale from cache, instead of returning null", async () => {
    global.fetch.mockResolvedValue(res(401, { error: "sign_in_required" }));
    await expect(fetchMyAccount("pid-1", { fresh: true })).rejects.toBeInstanceOf(NoSessionError);
    const callsAfterFirst = global.fetch.mock.calls.length;

    // Second call inside the cache window: no new request, and still a throw.
    const second = await fetchMyAccount("pid-1").catch((e) => e);
    expect(second).toBeInstanceOf(NoSessionError);
    expect(global.fetch.mock.calls.length).toBe(callsAfterFirst);
    expect(sessionVerdict(second)).toBe(SESSION_STALE);
  });

  it("treats an empty answer as no profile, not as a dead session", async () => {
    global.fetch.mockResolvedValue(res(200, { account: null }));
    const account = await fetchMyAccount("pid-1", { fresh: true });
    expect(account).toBeNull();
  });

  it("lets a network failure through as a network failure", async () => {
    global.fetch.mockRejectedValue(new TypeError("Failed to fetch"));
    const error = await fetchMyAccount("pid-1", { fresh: true }).catch((e) => e);
    expect(error).toBeInstanceOf(TypeError);
    expect(error).not.toBeInstanceOf(NoSessionError);
    expect(sessionVerdict(error)).toBe(SESSION_UNKNOWN);
  });

  it("lets a server error through as a server error", async () => {
    global.fetch.mockResolvedValue(res(503, { error: "unavailable" }));
    const error = await fetchMyAccount("pid-1", { fresh: true }).catch((e) => e);
    expect(error).not.toBeInstanceOf(NoSessionError);
    expect(sessionVerdict(error)).toBe(SESSION_UNKNOWN);
  });

  it("never clears anything on its own for the non-401 cases", () => {
    // The guard's contract: only a stale verdict may clear an identity.
    expect(sessionVerdict(null)).toBe(SESSION_OK);
    expect(sessionVerdict(new TypeError("Failed to fetch"))).toBe(SESSION_UNKNOWN);
    expect(sessionVerdict(Object.assign(new Error("fetchMyAccount failed"), { status: 500 }))).toBe(
      SESSION_UNKNOWN
    );
  });
});
