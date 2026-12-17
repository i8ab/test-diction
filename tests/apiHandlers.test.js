/**
 * Handler-level tests for /api/jsonbin and /api/session.
 *
 * Everything here is synthetic: a fake Supabase REST layer answers from a small
 * in-memory fixture, so no real account, database or network is touched.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import crypto from "node:crypto";

const SUPABASE = "https://synthetic.supabase.test";
process.env.SUPABASE_URL = SUPABASE;
process.env.SUPABASE_SERVICE_ROLE_KEY = "synthetic-key";
process.env.SESSION_SECRET = "test-secret-that-is-long-enough";

const sha = (t) => crypto.createHash("sha256").update(t).digest("hex");

const ALICE = {
  code: "AAAA1111",
  username: "alice",
  name: "Alice",
  role: "student",
  status: "active",
  passwordHash: sha("AAAA1111::pw1"),
  progress: { srs: { w1: 2 } },
  studied: ["w1"],
};
const ADMIN = {
  code: "BBBB2222",
  username: "bob",
  name: "Bob",
  role: "admin",
  status: "active",
  passwordHash: sha("BBBB2222::pw2"),
};

function supabaseRouter(url) {
  const u = String(url);
  if (u.includes("/rest/v1/accounts?select=data")) {
    return [ALICE, ADMIN].map((data) => ({ data }));
  }
  if (u.includes("/rest/v1/accounts?code=eq.")) {
    const code = decodeURIComponent(u.split("code=eq.")[1].split("&")[0]);
    const found = [ALICE, ADMIN].find((a) => a.code === code);
    return found ? [{ data: found }] : [];
  }
  if (u.includes("/rest/v1/settings")) return [{ key: "version", value: 3 }];
  if (u.includes("/rest/v1/entries")) return [];
  return [];
}

beforeEach(() => {
  vi.resetModules();
  global.fetch = vi.fn(async (url) => ({
    ok: true,
    status: 200,
    text: async () => JSON.stringify(supabaseRouter(url)),
    json: async () => supabaseRouter(url),
  }));
});

function makeRes() {
  const res = {
    statusCode: 0,
    body: null,
    headers: {},
    setHeader(k, v) {
      this.headers[k.toLowerCase()] = v;
    },
    getHeader(k) {
      return this.headers[k.toLowerCase()];
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
    end() {
      return this;
    },
  };
  return res;
}

async function sessionCookieFor(code) {
  const { signSession } = await import("../lib/session.js");
  return `tt_session=${signSession({ sub: code })}`;
}

async function callJsonbin({ method = "GET", url = "/api/jsonbin", cookie = "", body = null }) {
  const handler = (await import("../api/jsonbin.js")).default;
  const res = makeRes();
  await handler(
    {
      method,
      url,
      headers: { host: "localhost", cookie },
      body,
      query: {},
    },
    res
  );
  return res;
}

describe("GET /api/jsonbin account responses", () => {
  it("refuses the account list without a session", async () => {
    const res = await callJsonbin({ url: "/api/jsonbin?scope=accounts&fields=full" });
    expect(res.statusCode).toBe(401);
    expect(res.body.error).toBe("sign_in_required");
  });

  it("gives a non-staff caller only their own row", async () => {
    const cookie = await sessionCookieFor(ALICE.code);
    const res = await callJsonbin({ url: "/api/jsonbin?scope=accounts&fields=full", cookie });
    expect(res.statusCode).toBe(200);
    expect(res.body.accounts).toHaveLength(1);
    expect(res.body.accounts[0].username).toBe("alice");
  });

  it("never returns password hashes in the account list", async () => {
    const cookie = await sessionCookieFor(ADMIN.code);
    const res = await callJsonbin({ url: "/api/jsonbin?scope=accounts&fields=full", cookie });
    expect(res.statusCode).toBe(200);
    const raw = JSON.stringify(res.body);
    expect(raw).not.toContain(ALICE.passwordHash);
    expect(raw).not.toContain("passwordHash");
    expect(res.body.accounts).toHaveLength(2);
    expect(res.body.accounts[0].publicId).toBeTruthy();
  });

  it("never returns the account code, only the opaque publicId", async () => {
    const cookie = await sessionCookieFor(ADMIN.code);
    const res = await callJsonbin({ url: "/api/jsonbin?scope=accounts&fields=full", cookie });
    const alice = res.body.accounts.find((a) => a.username === "alice");
    expect(alice.code).toBeUndefined();
    expect(alice.publicId).toBeTruthy();
    expect(alice.passwordHash).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toContain(ALICE.code);
  });

  it("refuses a single-account read without a session", async () => {
    const res = await callJsonbin({ url: "/api/jsonbin?scope=account&code=AAAA1111" });
    expect(res.statusCode).toBe(401);
    expect(res.body.error).toBe("sign_in_required");
  });

  it("refuses a cross-account read", async () => {
    const cookie = await sessionCookieFor(ADMIN.code);
    const res = await callJsonbin({ url: "/api/jsonbin?scope=account&code=AAAA1111", cookie });
    expect(res.statusCode).toBe(403);
  });

  it("returns the caller's own account without the credential fields", async () => {
    const cookie = await sessionCookieFor(ALICE.code);
    const res = await callJsonbin({ url: "/api/jsonbin?scope=account&code=AAAA1111", cookie });
    expect(res.statusCode).toBe(200);
    expect(res.body.account.username).toBe("alice");
    expect(res.body.account.progress).toEqual(ALICE.progress);
    expect(res.body.account.passwordHash).toBeUndefined();
  });

  it("sanitizes the legacy full-record read for a signed-in caller", async () => {
    const cookie = await sessionCookieFor(ALICE.code);
    const res = await callJsonbin({ url: "/api/jsonbin?fresh=1", cookie });
    expect(res.statusCode).toBe(200);
    const raw = JSON.stringify(res.body);
    expect(raw).not.toContain(ALICE.passwordHash);
    expect(raw).not.toContain(ADMIN.passwordHash);
    expect(raw).not.toContain(ALICE.code);
    expect(res.body.accounts[0].publicId).toBeTruthy();
  });

  it("refuses the legacy full-record read without a session", async () => {
    const res = await callJsonbin({ url: "/api/jsonbin" });
    expect(res.statusCode).toBe(401);
  });
});

describe("publicId admin paths and signup gate", () => {
  async function publicIdOf(account) {
    const { publicIdOf } = await import("../lib/accountSanitize.js");
    return publicIdOf(account);
  }

  it("lets an admin block an account addressed by publicId", async () => {
    const cookie = await sessionCookieFor(ADMIN.code);
    const res = await callJsonbin({
      method: "PUT",
      cookie,
      body: {
        scope: "accountStatus",
        publicId: await publicIdOf(ALICE),
        status: "blocked",
        expectedVersion: 3,
      },
    });
    expect(res.statusCode).toBe(200);
    const raw = JSON.stringify(res.body);
    expect(raw).not.toContain(ALICE.code);
    expect(raw).not.toContain("passwordHash");
    expect(res.body.account.publicId).toBe(await publicIdOf(ALICE));
    expect(res.body.account.status).toBe("blocked");
  });

  it("rejects an unknown publicId instead of guessing an account", async () => {
    const cookie = await sessionCookieFor(ADMIN.code);
    const res = await callJsonbin({
      method: "PUT",
      cookie,
      body: { scope: "accountStatus", publicId: "not-a-real-id", status: "blocked", expectedVersion: 3 },
    });
    expect(res.statusCode).toBe(400);
  });

  it("patches one account by publicId without leaking credentials", async () => {
    const cookie = await sessionCookieFor(ADMIN.code);
    const res = await callJsonbin({
      method: "PUT",
      cookie,
      body: {
        scope: "accountPatch",
        publicId: await publicIdOf(ALICE),
        patch: { name: "Alice Updated" },
        expectedVersion: 3,
      },
    });
    expect(res.statusCode).toBe(200);
    expect(res.body.account.name).toBe("Alice Updated");
    expect(res.body.account.code).toBeUndefined();
    expect(res.body.account.passwordHash).toBeUndefined();
  });

  it("has no anonymous account write, even when the body says signup", async () => {
    const anon = await callJsonbin({
      method: "PUT",
      body: { scope: "accounts", accounts: [{ code: "NEW999", username: "new" }], expectedVersion: 3 },
    });
    expect(anon.statusCode).toBe(401);

    const fakeSignup = await callJsonbin({
      method: "PUT",
      body: {
        scope: "accounts",
        signup: true,
        accounts: [{ code: "NEW999", username: "new", status: "pending" }],
        expectedVersion: 3,
      },
    });
    expect(fakeSignup.statusCode).toBe(401);
  });

  it("refuses a write from a code-only (must set password) session", async () => {
    const { signSession } = await import("../lib/session.js");
    const cookie = `tt_session=${signSession({ sub: ALICE.code, pwd: "code" })}`;
    const res = await callJsonbin({
      method: "PUT",
      cookie,
      body: { scope: "entryPatch", entry: { id: "x" }, expectedVersion: 3 },
    });
    expect(res.statusCode).toBe(403);
    expect(res.body.error).toBe("password_setup_required");
  });

  it("drops another account's row from a non-staff accounts write", async () => {
    const cookie = await sessionCookieFor(ALICE.code);
    const { publicIdOf } = await import("../lib/accountSanitize.js");
    await callJsonbin({
      method: "PUT",
      cookie,
      body: {
        scope: "accounts",
        accounts: [{ publicId: publicIdOf(ADMIN), name: "hijack" }],
        expectedVersion: 3,
      },
    });
    // The request is accepted, but the foreign row is never written.
    const written = String(
      (global.fetch.mock.calls || []).map((c) => (c[1] && c[1].body) || "").join(" ")
    );
    expect(written).not.toContain("hijack");
  });
});

describe("linking a Google identity to your own account", () => {
  it("writes authProvider/socialId onto the caller's row only", async () => {
    const cookie = await sessionCookieFor(ALICE.code);
    const { publicIdOf } = await import("../lib/accountSanitize.js");
    const res = await callJsonbin({
      method: "PUT",
      cookie,
      body: {
        scope: "accounts",
        accounts: [
          {
            publicId: publicIdOf(ALICE),
            authProvider: "google",
            socialId: "google-sub-alice",
            email: "alice@example.com",
          },
          // a row for someone else in the same payload must be ignored
          { publicId: publicIdOf(ADMIN), authProvider: "google", socialId: "evil" },
        ],
        expectedVersion: 3,
      },
    });
    const written = (global.fetch.mock.calls || [])
      .map((c) => (c[1] && c[1].body) || "")
      .join(" ");
    expect(written).toContain("google-sub-alice");
    expect(written).not.toContain("evil");
    expect(res.statusCode).toBe(200);
  });
});

describe("PUT /api/jsonbin authorization", () => {
  it("rejects a write with no session, whatever the body claims", async () => {
    const res = await callJsonbin({
      method: "PUT",
      body: { actorCode: ADMIN.code, scope: "entryPatch", entry: { id: "x" }, expectedVersion: 1 },
    });
    expect(res.statusCode).toBe(401);
    expect(res.body.error).toBe("sign_in_required");
  });

  it("rejects an admin-only scope for a non-admin session", async () => {
    const cookie = await sessionCookieFor(ALICE.code);
    const res = await callJsonbin({
      method: "PUT",
      cookie,
      body: { scope: "accountStatus", code: ADMIN.code, status: "blocked", expectedVersion: 1 },
    });
    expect(res.statusCode).toBe(403);
  });

  it("rejects updating someone else's account from a non-admin session", async () => {
    const cookie = await sessionCookieFor(ALICE.code);
    const res = await callJsonbin({
      method: "PUT",
      cookie,
      body: { scope: "accountPatch", code: ADMIN.code, patch: { name: "x" }, expectedVersion: 1 },
    });
    expect(res.statusCode).toBe(403);
  });

  it("ignores a body actorCode that does not match the session", async () => {
    const cookie = await sessionCookieFor(ALICE.code);
    const res = await callJsonbin({
      method: "PUT",
      cookie,
      body: {
        actorCode: ADMIN.code,
        scope: "accountStatus",
        code: ADMIN.code,
        status: "blocked",
        expectedVersion: 1,
      },
    });
    // Alice cannot borrow the admin code from the body.
    expect(res.statusCode).toBe(403);
  });
});

describe("POST /api/session", () => {
  async function login(body) {
    const handler = (await import("../api/session.js")).default;
    const res = makeRes();
    await handler({ method: "POST", headers: { host: "localhost" }, body, query: {} }, res);
    return res;
  }

  it("signs in with a username and sets an HttpOnly cookie", async () => {
    const res = await login({ username: "Alice", password: "pw1" });
    expect(res.statusCode).toBe(200);
    expect(res.headers["set-cookie"]).toContain("tt_session=");
    expect(res.headers["set-cookie"]).toContain("HttpOnly");
    expect(res.body.account.username).toBe("alice");
    expect(res.body.account.code).toBeUndefined();
    expect(res.body.account.passwordHash).toBeUndefined();
  });

  it("signs in with a code as well", async () => {
    const res = await login({ code: "AAAA1111", password: "pw1" });
    expect(res.statusCode).toBe(200);
    expect(res.headers["set-cookie"]).toContain("tt_session=");
  });

  it("rejects a wrong password without saying which part was wrong", async () => {
    const res = await login({ username: "alice", password: "nope" });
    expect(res.statusCode).toBe(401);
    expect(res.body.error).toBe("invalid_credentials");
    expect(res.headers["set-cookie"]).toBeUndefined();
  });

  it("gives the same answer for an unknown account", async () => {
    const res = await login({ username: "nobody", password: "pw1" });
    expect(res.statusCode).toBe(401);
    expect(res.body.error).toBe("invalid_credentials");
  });

  it("requires both a username and a password", async () => {
    const res = await login({ username: "alice", password: "" });
    expect(res.statusCode).toBe(400);
  });

  it("refuses to run without a session secret", async () => {
    const saved = process.env.SESSION_SECRET;
    delete process.env.SESSION_SECRET;
    const res = await login({ username: "alice", password: "pw1" });
    process.env.SESSION_SECRET = saved;
    expect(res.statusCode).toBe(503);
  });
});

describe("the activity log and the legacy full read are staff-only", () => {
  it("refuses the activity log without a session", async () => {
    const res = await callJsonbin({ url: "/api/jsonbin?scope=logs" });
    expect(res.statusCode).toBe(401);
    expect(res.body.error).toBe("sign_in_required");
  });

  it("refuses the activity log to a signed-in student", async () => {
    const cookie = await sessionCookieFor(ALICE.code);
    const res = await callJsonbin({ url: "/api/jsonbin?scope=logs", cookie });
    expect(res.statusCode).toBe(403);
    expect(res.body.error).toBe("forbidden");
  });

  it("serves the activity log to staff", async () => {
    const cookie = await sessionCookieFor(ADMIN.code);
    const res = await callJsonbin({ url: "/api/jsonbin?scope=logs", cookie });
    expect(res.statusCode).toBe(200);
    expect(Array.isArray(res.body.logs)).toBe(true);
    expect(res.headers["cache-control"]).toContain("no-store");
  });

  it("gives a student only their own row in the legacy full read, and no log", async () => {
    const cookie = await sessionCookieFor(ALICE.code);
    const res = await callJsonbin({ url: "/api/jsonbin", cookie });
    expect(res.statusCode).toBe(200);
    expect(res.body.accounts).toHaveLength(1);
    expect(res.body.accounts[0].username).toBe("alice");
    expect(res.body.logs).toEqual([]);
  });

  it("keeps the whole directory for staff in the legacy full read", async () => {
    const cookie = await sessionCookieFor(ADMIN.code);
    const res = await callJsonbin({ url: "/api/jsonbin", cookie });
    expect(res.statusCode).toBe(200);
    expect(res.body.accounts).toHaveLength(2);
    expect(Array.isArray(res.body.logs)).toBe(true);
  });

  it("still refuses the legacy full read without a session", async () => {
    const res = await callJsonbin({ url: "/api/jsonbin" });
    expect(res.statusCode).toBe(401);
  });
});
