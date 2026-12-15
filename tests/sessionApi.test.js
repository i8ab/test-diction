/**
 * Handler tests for /api/session and /api/signup.
 *
 * Synthetic only: a fake Supabase REST layer answers from an in-memory fixture,
 * so no real account, database or network is involved.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import crypto from "node:crypto";

process.env.SUPABASE_URL = "https://synthetic.supabase.test";
process.env.SUPABASE_SERVICE_ROLE_KEY = "synthetic-key";
process.env.SESSION_SECRET = "test-secret-that-is-long-enough";
delete process.env.VERCEL_ENV;
delete process.env.NODE_ENV;

const sha = (t) => crypto.createHash("sha256").update(t).digest("hex");

const ALICE = {
  code: "AAAA1111",
  username: "alice",
  name: "Alice",
  role: "student",
  status: "active",
  passwordHash: sha("AAAA1111::realpass"),
};
// A legacy row whose stored verifier is the code itself.
const LEGACY = {
  code: "LEGACY99",
  username: "legacy",
  name: "Legacy",
  role: "student",
  status: "active",
  passwordHash: sha("LEGACY99"),
};
const NOHASH = {
  code: "NOHASH77",
  username: "nohash",
  name: "NoHash",
  role: "student",
  status: "active",
};
const ADMIN = {
  code: "ADMIN555",
  username: "admin",
  name: "Admin",
  role: "admin",
  status: "active",
  passwordHash: sha("ADMIN555::adminpass"),
};

let table;

function supabaseRouter(url) {
  const u = String(url);
  if (u.includes("/rest/v1/accounts?select=data")) return table.map((data) => ({ data }));
  if (u.includes("/rest/v1/accounts?code=eq.")) {
    const code = decodeURIComponent(u.split("code=eq.")[1].split("&")[0]);
    const found = table.find((a) => a.code === code);
    return found ? [{ data: found }] : [];
  }
  if (u.includes("/rest/v1/settings")) return [{ key: "version", value: 5 }];
  return [];
}

beforeEach(() => {
  vi.resetModules();
  table = [ALICE, LEGACY, NOHASH, ADMIN].map((a) => ({ ...a }));
  global.fetch = vi.fn(async (url, init = {}) => {
    const method = init.method || "GET";
    if (method !== "GET") {
      try {
        const rows = JSON.parse(init.body || "[]");
        if (Array.isArray(rows) && rows[0] && rows[0].code && rows[0].data) {
          const idx = table.findIndex((a) => a.code === rows[0].code);
          if (idx >= 0) table[idx] = rows[0].data;
          else table.push(rows[0].data);
        }
      } catch {
        /* ignore */
      }
    }
    const payload = supabaseRouter(url);
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify(payload),
      json: async () => payload,
    };
  });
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

async function callSession({ method = "POST", body = {}, cookie = "", origin = "" }) {
  const handler = (await import("../api/session.js")).default;
  const res = makeRes();
  const headers = { host: "localhost", cookie };
  if (origin) headers.origin = origin;
  await handler({ method, url: "/api/session", headers, body, query: {} }, res);
  return res;
}

async function callSignup(body, headers = {}) {
  const handler = (await import("../api/signup.js")).default;
  const res = makeRes();
  await handler(
    {
      method: "POST",
      url: "/api/signup",
      headers: { host: "localhost", "x-forwarded-for": "10.0.0.9", ...headers },
      body,
      query: {},
    },
    res
  );
  return res;
}

function cookieValue(res) {
  const raw = res.headers["set-cookie"] || "";
  const m = raw.match(/tt_session=([^;]+)/);
  return m ? m[1] : "";
}

describe("POST /api/session sign-in", () => {
  it("signs in with a real password and never returns the code", async () => {
    const res = await callSession({ body: { username: "alice", password: "realpass" } });
    expect(res.statusCode).toBe(200);
    expect(res.body.account.username).toBe("alice");
    expect(res.body.account.code).toBeUndefined();
    expect(res.body.account.passwordHash).toBeUndefined();
    expect(cookieValue(res)).toBeTruthy();
    expect(res.body.deviceToken).toBeTruthy();
    expect(JSON.stringify(res.body)).not.toContain(ALICE.code);
  });

  it("sets an HttpOnly, SameSite cookie", async () => {
    const res = await callSession({ body: { username: "alice", password: "realpass" } });
    const cookie = res.headers["set-cookie"];
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).toContain("Path=/");
  });

  it("refuses a wrong password", async () => {
    const res = await callSession({ body: { username: "alice", password: "nope" } });
    expect(res.statusCode).toBe(401);
    expect(res.body.error).toBe("invalid_credentials");
    expect(cookieValue(res)).toBe("");
  });

  it("refuses an unknown account with the same shape", async () => {
    const res = await callSession({ body: { username: "ghost", password: "whatever" } });
    expect(res.statusCode).toBe(401);
    expect(res.body.error).toBe("invalid_credentials");
  });

  it("refuses a password equal to the account code and opens nothing", async () => {
    const res = await callSession({ body: { username: "legacy", password: "legacy99" } });
    expect(res.statusCode).toBe(403);
    expect(res.body.error).toBe("recovery_required");
    expect(cookieValue(res)).toBe("");
    expect(res.body.deviceToken).toBeUndefined();
    expect(res.body.account).toBeUndefined();
  });

  it("refuses a pre-hash account even when the code is typed in the right case", async () => {
    const res = await callSession({ body: { username: "nohash", password: "NOHASH77" } });
    expect(res.statusCode).toBe(403);
    expect(res.body.error).toBe("recovery_required");
    expect(cookieValue(res)).toBe("");
  });

  it("refuses a pending account", async () => {
    table = table.map((a) => (a.code === ALICE.code ? { ...a, status: "pending" } : a));
    const res = await callSession({ body: { username: "alice", password: "realpass" } });
    expect(res.statusCode).toBe(403);
    expect(res.body.error).toBe("pending");
  });

  it("upgrades a legacy verifier to scrypt on a successful sign-in", async () => {
    const legacyRow = {
      ...ALICE,
      passwordHash: sha(`${ALICE.code}::realpass`),
    };
    table = table.map((a) => (a.code === ALICE.code ? legacyRow : a));
    const res = await callSession({ body: { username: "alice", password: "realpass" } });
    expect(res.statusCode).toBe(200);
    const stored = table.find((a) => a.code === ALICE.code);
    expect(stored.passwordHash.startsWith("scrypt$1$")).toBe(true);
    expect(stored.passwordHash).not.toBe(legacyRow.passwordHash);
    // and the new verifier still accepts the same password
    const again = await callSession({ body: { username: "alice", password: "realpass" } });
    expect(again.statusCode).toBe(200);
  });

  it("refuses a cross-site POST", async () => {
    const res = await callSession({
      body: { username: "alice", password: "realpass" },
      origin: "https://evil.example",
    });
    expect(res.statusCode).toBe(403);
    expect(res.body.error).toBe("bad_origin");
    expect(cookieValue(res)).toBe("");
  });
});

describe("POST /api/session device token and password change", () => {
  it("resumes a session from a device token without a password", async () => {
    const first = await callSession({ body: { username: "alice", password: "realpass" } });
    const deviceToken = first.body.deviceToken;
    const res = await callSession({ body: { deviceToken } });
    expect(res.statusCode).toBe(200);
    expect(res.body.account.username).toBe("alice");
    expect(res.body.deviceToken).not.toBe(deviceToken);
  });

  it("refuses a forged device token", async () => {
    const res = await callSession({ body: { deviceToken: "aaa.bbb" } });
    expect(res.statusCode).toBe(401);
  });

  it("never issues a device token to a refused code-only attempt", async () => {
    const res = await callSession({ body: { username: "legacy", password: "LEGACY99" } });
    expect(res.body.deviceToken).toBeUndefined();
  });

  it("requires the current password to change one", async () => {
    const login = await callSession({ body: { username: "alice", password: "realpass" } });
    const cookie = `tt_session=${cookieValue(login)}`;
    const wrong = await callSession({ cookie, body: { newPassword: "another-pass" } });
    expect(wrong.statusCode).toBe(401);
    const right = await callSession({
      cookie,
      body: { currentPassword: "realpass", newPassword: "another-pass" },
    });
    expect(right.statusCode).toBe(200);
    const stored = table.find((a) => a.code === ALICE.code);
    expect(stored.passwordHash.startsWith("scrypt$1$")).toBe(true);
  });

  it("refuses a password that is the account code, or too short", async () => {
    const login = await callSession({ body: { username: "alice", password: "realpass" } });
    const cookie = `tt_session=${cookieValue(login)}`;
    const asCode = await callSession({
      cookie,
      body: { currentPassword: "realpass", newPassword: "AAAA1111" },
    });
    expect(asCode.statusCode).toBe(400);
    const short = await callSession({
      cookie,
      body: { currentPassword: "realpass", newPassword: "short" },
    });
    expect(short.statusCode).toBe(400);
  });
});

describe("admin-mediated password reset", () => {
  async function adminCookie() {
    const login = await callSession({ body: { username: "admin", password: "adminpass" } });
    expect(login.statusCode).toBe(200);
    return `tt_session=${cookieValue(login)}`;
  }

  it("lets an admin reset a legacy account, which can then sign in normally", async () => {
    const cookie = await adminCookie();
    const { publicIdOf } = await import("../lib/accountSanitize.js");
    const res = await callSession({
      cookie,
      body: { action: "admin-reset", publicId: publicIdOf(LEGACY), newPassword: "fresh-password" },
    });
    expect(res.statusCode).toBe(200);

    const signIn = await callSession({ body: { username: "legacy", password: "fresh-password" } });
    expect(signIn.statusCode).toBe(200);
    expect(cookieValue(signIn)).toBeTruthy();
    const stored = table.find((a) => a.code === LEGACY.code);
    expect(stored.passwordHash.startsWith("scrypt$1$")).toBe(true);
    expect(stored.passwordResetBy).toBeTruthy();
  });

  it("refuses a reset from a non-admin session", async () => {
    const login = await callSession({ body: { username: "alice", password: "realpass" } });
    const cookie = `tt_session=${cookieValue(login)}`;
    const { publicIdOf } = await import("../lib/accountSanitize.js");
    const res = await callSession({
      cookie,
      body: { action: "admin-reset", publicId: publicIdOf(LEGACY), newPassword: "fresh-password" },
    });
    expect(res.statusCode).toBe(403);
  });

  it("refuses a reset with no session", async () => {
    const { publicIdOf } = await import("../lib/accountSanitize.js");
    const res = await callSession({
      body: { action: "admin-reset", publicId: publicIdOf(LEGACY), newPassword: "fresh-password" },
    });
    expect(res.statusCode).toBe(401);
  });
});

describe("POST /api/signup", () => {
  it("creates a pending account without letting the client choose a code or role", async () => {
    const res = await callSignup({
      username: "newbie",
      password: "goodpassword",
      name: "Newbie",
      role: "admin",
      status: "active",
      code: "HACKED01",
    });
    expect(res.statusCode).toBe(200);
    const created = table.find((a) => a.username === "newbie");
    expect(created.role).toBe("student");
    expect(created.status).toBe("pending");
    expect(created.code).not.toBe("HACKED01");
    expect(created.passwordHash.startsWith("scrypt$1$")).toBe(true);
    expect(JSON.stringify(res.body)).not.toContain(created.code);
  });

  it("ignores identity fields the caller invents", async () => {
    const res = await callSignup({
      username: "faker",
      password: "goodpassword",
      authProvider: "google",
      socialId: "someone-elses-google-sub",
      email: "victim@example.com",
    });
    const created = table.find((a) => a.username === "faker");
    expect(created.authProvider).toBeUndefined();
    expect(created.socialId).toBeUndefined();
    expect(created.email).toBeUndefined();
    expect(res.statusCode).toBe(200);
  });

  it("binds a Google identity only from a signed assertion", async () => {
    const { signIdentityAssertion } = await import("../lib/session.js");
    const assertion = signIdentityAssertion({
      provider: "google",
      providerId: "google-sub-42",
      email: "g@example.com",
    });
    const res = await callSignup({ username: "gnewbie", identityAssertion: assertion });
    expect(res.statusCode).toBe(200);
    const created = table.find((a) => a.username === "gnewbie");
    expect(created.authProvider).toBe("google");
    expect(created.socialId).toBe("google-sub-42");
    expect(created.passwordHash).toBeUndefined();
    expect(created.status).toBe("pending");
  });

  it("rejects a forged assertion", async () => {
    const res = await callSignup({ username: "forged", identityAssertion: "abc.def" });
    expect(res.statusCode).toBe(401);
    expect(res.body.error).toBe("invalid_identity_assertion");
  });

  it("rejects an expired assertion", async () => {
    const { signIdentityAssertion } = await import("../lib/session.js");
    const assertion = signIdentityAssertion(
      { provider: "google", providerId: "google-sub-9" },
      Date.now() - 60 * 60 * 1000
    );
    const res = await callSignup({ username: "expired", identityAssertion: assertion });
    expect(res.statusCode).toBe(401);
  });

  it("rejects a taken username and a weak password", async () => {
    expect((await callSignup({ username: "alice", password: "goodpassword" })).statusCode).toBe(409);
    expect((await callSignup({ username: "someone", password: "short" })).statusCode).toBe(400);
    expect((await callSignup({ username: "a", password: "goodpassword" })).statusCode).toBe(400);
  });

  it("refuses a cross-site signup", async () => {
    const res = await callSignup(
      { username: "crosstest", password: "goodpassword" },
      { origin: "https://evil.example" }
    );
    expect(res.statusCode).toBe(403);
    expect(res.body.error).toBe("bad_origin");
  });
});

describe("session invalidation", () => {
  async function loginAs(username, password) {
    const res = await callSession({ body: { username, password } });
    expect(res.statusCode).toBe(200);
    return { cookie: `tt_session=${cookieValue(res)}`, deviceToken: res.body.deviceToken };
  }

  it("a password reset kills every session and device token the account had", async () => {
    const target = await loginAs("alice", "realpass");
    const admin = await loginAs("admin", "adminpass");
    const { publicIdOf } = await import("../lib/accountSanitize.js");

    // still alive before the reset
    expect((await callSession({ method: "GET", cookie: target.cookie })).statusCode).toBe(200);

    const reset = await callSession({
      cookie: admin.cookie,
      body: { action: "admin-reset", publicId: publicIdOf(ALICE), newPassword: "after-reset-1" },
    });
    expect(reset.statusCode).toBe(200);

    const stale = await callSession({ method: "GET", cookie: target.cookie });
    expect(stale.statusCode).toBe(401);
    expect(stale.body.error).toBe("session_revoked");

    const staleDevice = await callSession({ body: { deviceToken: target.deviceToken } });
    expect(staleDevice.statusCode).toBe(401);
    expect(staleDevice.body.error).toBe("device_token_revoked");

    // the new password works and mints a fresh pair
    const fresh = await loginAs("alice", "after-reset-1");
    expect((await callSession({ method: "GET", cookie: fresh.cookie })).statusCode).toBe(200);
  });

  it("changing your own password kills the other sessions but keeps this one", async () => {
    const first = await loginAs("alice", "realpass");
    const second = await loginAs("alice", "realpass");

    const changed = await callSession({
      cookie: first.cookie,
      body: { currentPassword: "realpass", newPassword: "brand-new-22" },
    });
    expect(changed.statusCode).toBe(200);
    const renewed = `tt_session=${cookieValue(changed)}`;

    expect((await callSession({ method: "GET", cookie: renewed })).statusCode).toBe(200);
    expect((await callSession({ method: "GET", cookie: second.cookie })).statusCode).toBe(401);
    expect((await callSession({ body: { deviceToken: second.deviceToken } })).statusCode).toBe(401);
  });

  it("a reset can hand the admin a generated password once", async () => {
    const admin = await loginAs("admin", "adminpass");
    const { publicIdOf } = await import("../lib/accountSanitize.js");
    const res = await callSession({
      cookie: admin.cookie,
      body: { action: "admin-reset", publicId: publicIdOf(LEGACY), generate: true },
    });
    expect(res.statusCode).toBe(200);
    expect(typeof res.body.temporaryPassword).toBe("string");
    expect(res.body.temporaryPassword.length).toBeGreaterThan(10);
    const signIn = await callSession({
      body: { username: "legacy", password: res.body.temporaryPassword },
    });
    expect(signIn.statusCode).toBe(200);
  });
});

describe("admin account creation", () => {
  it("creates an active account with a real password and no code in the response", async () => {
    const adminLogin = await callSession({ body: { username: "admin", password: "adminpass" } });
    const cookie = `tt_session=${cookieValue(adminLogin)}`;
    const res = await callSession({
      cookie,
      body: { action: "admin-create", username: "madebyteacher", name: "Made", role: "teacher", generate: true },
    });
    expect(res.statusCode).toBe(200);
    expect(typeof res.body.temporaryPassword).toBe("string");
    expect(JSON.stringify(res.body)).not.toMatch(/[A-F0-9]{10}/);

    const created = table.find((a) => a.username === "madebyteacher");
    expect(created.status).toBe("active");
    expect(created.role).toBe("teacher");
    expect(created.passwordHash.startsWith("scrypt$1$")).toBe(true);

    const signIn = await callSession({
      body: { username: "madebyteacher", password: res.body.temporaryPassword },
    });
    expect(signIn.statusCode).toBe(200);

    // the generated password is not the account code
    const codeSignIn = await callSession({
      body: { username: "madebyteacher", password: created.code },
    });
    expect(codeSignIn.statusCode).toBe(403);
  });

  it("refuses account creation from a non-admin", async () => {
    const login = await callSession({ body: { username: "alice", password: "realpass" } });
    const cookie = `tt_session=${cookieValue(login)}`;
    const res = await callSession({
      cookie,
      body: { action: "admin-create", username: "sneaky", password: "sneaky-pass-1" },
    });
    expect(res.statusCode).toBe(403);
  });
});
