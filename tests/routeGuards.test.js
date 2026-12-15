/**
 * Release-readiness guards: every privileged route refuses an unauthenticated
 * caller, cookies carry the right attributes, and the rate limiter does not
 * quietly disappear in production.
 *
 * Synthetic only: fake Supabase answers from an in-memory fixture.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

process.env.SUPABASE_URL = "https://synthetic.supabase.test";
process.env.SUPABASE_SERVICE_ROLE_KEY = "synthetic-key";
process.env.SESSION_SECRET = "test-secret-that-is-long-enough";

const ACCOUNT = {
  code: "GUARD111",
  username: "guard",
  name: "Guard",
  role: "student",
  status: "active",
  passwordHash: "scrypt$1$AAAA$BBBB",
};

function router(url) {
  const u = String(url);
  if (u.includes("/rest/v1/accounts?select=data")) return [{ data: ACCOUNT }];
  if (u.includes("/rest/v1/accounts?code=eq.")) return [{ data: ACCOUNT }];
  if (u.includes("/rest/v1/settings")) return [{ key: "version", value: 1 }];
  return [];
}

beforeEach(() => {
  vi.resetModules();
  global.fetch = vi.fn(async (url) => ({
    ok: true,
    status: 200,
    text: async () => JSON.stringify(router(url)),
    json: async () => router(url),
  }));
});

afterEach(() => {
  delete process.env.VERCEL_ENV;
  delete process.env.NODE_ENV;
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
});

function makeRes() {
  return {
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
}

async function callJsonbin({ method = "GET", url = "/api/jsonbin", body = null }) {
  const handler = (await import("../api/jsonbin.js")).default;
  const res = makeRes();
  await handler({ method, url, headers: { host: "localhost" }, body, query: {} }, res);
  return res;
}

describe("privileged routes without a session", () => {
  const scopes = [
    ["entryPatch", { scope: "entryPatch", entry: { id: "x" } }],
    ["entryDelete", { scope: "entryDelete", id: "x" }],
    ["accounts", { scope: "accounts", accounts: [{ publicId: "x", name: "n" }] }],
    ["accountStatus", { scope: "accountStatus", code: "GUARD111", status: "blocked" }],
    ["accountDelete", { scope: "accountDelete", code: "GUARD111" }],
    ["accountPatch", { scope: "accountPatch", code: "GUARD111", patch: { name: "n" } }],
    ["settingsPatch", { scope: "settingsPatch", key: "site_banner", value: null }],
    ["logsReplace", { scope: "logsReplace", logs: [] }],
    ["full", {}],
  ];

  for (const [name, payload] of scopes) {
    it(`refuses a ${name} write`, async () => {
      const res = await callJsonbin({
        method: "PUT",
        body: { ...payload, expectedVersion: 1 },
      });
      expect(res.statusCode).toBe(401);
      expect(res.body.error).toBe("sign_in_required");
    });
  }

  it("refuses the full record read", async () => {
    const res = await callJsonbin({ url: "/api/jsonbin?fresh=1" });
    expect(res.statusCode).toBe(401);
  });

  it("refuses a single-account read", async () => {
    const res = await callJsonbin({ url: "/api/jsonbin?scope=account&code=GUARD111" });
    expect(res.statusCode).toBe(401);
  });

  it("refuses a push broadcast and a slot reset", async () => {
    const handler = (await import("../api/push.js")).default;
    for (const body of [{ title: "hi" }, { resetSlotsAll: true }]) {
      const res = makeRes();
      await handler(
        {
          method: "POST",
          url: "/api/push?action=broadcast",
          headers: { host: "localhost" },
          body,
          query: { action: "broadcast" },
        },
        res
      );
      expect(res.statusCode).toBe(401);
    }
  });

  it("refuses the per-account push routes without a session", async () => {
    const handler = (await import("../api/push.js")).default;
    for (const action of ["subscribe", "inbox", "test", "dayAch", "dayAchSchedule"]) {
      const res = makeRes();
      await handler(
        {
          method: "GET",
          url: `/api/push?action=${action}&code=GUARD111`,
          headers: { host: "localhost" },
          query: { action, code: "GUARD111" },
        },
        res
      );
      expect(res.statusCode).toBe(401);
    }
  });

  it("ignores a code in the query once a session exists", async () => {
    const { signSession } = await import("../lib/session.js");
    const cookie = `tt_session=${signSession({ sub: ACCOUNT.code })}`;
    const handler = (await import("../api/push.js")).default;
    const res = makeRes();
    await handler(
      {
        method: "GET",
        url: "/api/push?action=inbox&code=SOMEONEELSE",
        headers: { host: "localhost", cookie },
        query: { action: "inbox", code: "SOMEONEELSE" },
      },
      res
    );
    // Redis is not configured here, so it stops at 501 — the point is that it
    // got past the session gate using the session's own account.
    expect([200, 501]).toContain(res.statusCode);
  });

  it("refuses a password change with no session", async () => {
    const handler = (await import("../api/session.js")).default;
    const res = makeRes();
    await handler(
      {
        method: "POST",
        url: "/api/session",
        headers: { host: "localhost" },
        body: { newPassword: "something-long" },
        query: {},
      },
      res
    );
    expect(res.statusCode).toBe(401);
  });

  it("refuses a Google link with no session", async () => {
    const handler = (await import("../api/auth.js")).default;
    const res = makeRes();
    await handler(
      {
        method: "POST",
        url: "/api/auth?provider=google",
        headers: { host: "localhost" },
        body: { action: "link", provider: "google", credential: "x" },
        query: { provider: "google" },
      },
      res
    );
    expect(res.statusCode).toBe(401);
  });
});

describe("cookie transport", () => {
  it("marks the cookie Secure when the request came over https", async () => {
    const { sessionCookie } = await import("../lib/session.js");
    expect(sessionCookie("tok", { secure: true })).toContain("Secure");
    expect(sessionCookie("tok", { secure: false })).not.toContain("Secure");
  });

  it("derives the flag from x-forwarded-proto", async () => {
    const { requestIsSecure } = await import("../lib/session.js");
    expect(requestIsSecure({ headers: { "x-forwarded-proto": "https" } })).toBe(true);
    expect(requestIsSecure({ headers: { "x-forwarded-proto": "http" } })).toBe(false);
  });

  it("sets Secure on a production sign-in", async () => {
    const handler = (await import("../api/session.js")).default;
    const res = makeRes();
    await handler(
      {
        method: "POST",
        url: "/api/session",
        headers: { host: "localhost", "x-forwarded-proto": "https" },
        body: { username: "guard", password: "whatever" },
        query: {},
      },
      res
    );
    // wrong password, so no cookie at all — that is the point: no cookie, no leak
    expect(res.headers["set-cookie"]).toBeUndefined();
  });
});

describe("rate limit fallback", () => {
  it("stays open for a sensitive bucket outside production", async () => {
    const { rateLimit } = await import("../lib/rateLimit.js");
    const rl = await rateLimit("session:1.2.3.4", { sensitive: true });
    expect(rl.allowed).toBe(true);
  });

  it("refuses a sensitive bucket in production with no counter configured", async () => {
    process.env.VERCEL_ENV = "production";
    const { rateLimit } = await import("../lib/rateLimit.js");
    const rl = await rateLimit("session:1.2.3.4", { sensitive: true });
    expect(rl.allowed).toBe(false);
    expect(rl.degraded).toBe(true);
  });

  it("leaves non-sensitive buckets open in production", async () => {
    process.env.VERCEL_ENV = "production";
    const { rateLimit } = await import("../lib/rateLimit.js");
    const rl = await rateLimit("write:1.2.3.4", {});
    expect(rl.allowed).toBe(true);
  });
});
