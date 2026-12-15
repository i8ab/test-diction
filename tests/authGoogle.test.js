/**
 * Handler tests for /api/auth (Google sign-in).
 *
 * The Google token check is stubbed: a fake fetch answers the tokeninfo call
 * with a synthetic payload, so nothing leaves the process and no real Google
 * project is involved.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

process.env.SUPABASE_URL = "https://synthetic.supabase.test";
process.env.SUPABASE_SERVICE_ROLE_KEY = "synthetic-key";
process.env.SESSION_SECRET = "test-secret-that-is-long-enough";
process.env.GOOGLE_CLIENT_ID = "synthetic-client.apps.googleusercontent.com";

const GOOGLE_ACCOUNT = {
  code: "GOOG1234",
  username: "goog",
  name: "Goog User",
  role: "student",
  status: "active",
  authProvider: "google",
  socialId: "google-sub-1",
  email: "goog@example.com",
};

let table;
let tokenInfo;

function router(url) {
  const u = String(url);
  if (u.includes("oauth2.googleapis.com/tokeninfo")) return tokenInfo;
  if (u.includes("/rest/v1/accounts?select=data")) return table.map((data) => ({ data }));
  if (u.includes("/rest/v1/accounts?code=eq.")) {
    const code = decodeURIComponent(u.split("code=eq.")[1].split("&")[0]);
    const found = table.find((a) => a.code === code);
    return found ? [{ data: found }] : [];
  }
  return [];
}

beforeEach(() => {
  vi.resetModules();
  table = [{ ...GOOGLE_ACCOUNT }];
  tokenInfo = {
    aud: process.env.GOOGLE_CLIENT_ID,
    sub: "google-sub-1",
    email: "goog@example.com",
    email_verified: "true",
    name: "Goog User",
    picture: "https://example.test/a.png",
  };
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
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify(router(url)),
      json: async () => router(url),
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

async function callAuth({ credential = "synthetic-token", provider = "google" } = {}) {
  const handler = (await import("../api/auth.js")).default;
  const res = makeRes();
  await handler(
    {
      method: "POST",
      url: `/api/auth?provider=${provider}`,
      headers: { host: "localhost", "x-forwarded-for": "10.0.0.7" },
      body: { provider, credential },
      query: { provider },
    },
    res
  );
  return res;
}

async function callAuthLink({ cookie = "", extra = {}, credential = "synthetic-token" } = {}) {
  const handler = (await import("../api/auth.js")).default;
  const res = makeRes();
  await handler(
    {
      method: "POST",
      url: "/api/auth?provider=google",
      headers: { host: "localhost", "x-forwarded-for": "10.0.0.7", cookie },
      body: { action: "link", provider: "google", credential, ...extra },
      query: { provider: "google" },
    },
    res
  );
  return res;
}

describe("POST /api/auth google", () => {
  it("opens a server session for a known Google identity and never returns the code", async () => {
    const res = await callAuth();
    expect(res.statusCode).toBe(200);
    expect(res.body.account.username).toBe("goog");
    expect(res.body.account.code).toBeUndefined();
    expect(res.body.account.passwordHash).toBeUndefined();
    expect(res.body.deviceToken).toBeTruthy();
    expect(res.body.identityAssertion).toBeTruthy();
    const cookie = res.headers["set-cookie"] || "";
    expect(cookie).toContain("tt_session=");
    expect(JSON.stringify(res.body)).not.toContain(GOOGLE_ACCOUNT.code);
  });

  it("asks an unknown Google identity to finish signup instead of signing it in", async () => {
    table = [];
    const res = await callAuth();
    expect(res.statusCode).toBe(200);
    expect(res.body.needsSignup).toBe(true);
    expect(res.body.account).toBeUndefined();
    expect(res.headers["set-cookie"]).toBeUndefined();
    expect(res.body.profile.email).toBe("goog@example.com");
  });

  it("refuses a token issued for another client", async () => {
    tokenInfo = { ...tokenInfo, aud: "someone-elses-client" };
    const res = await callAuth();
    expect(res.statusCode).toBe(401);
  });

  it("refuses an unverified email", async () => {
    tokenInfo = { ...tokenInfo, email_verified: "false" };
    const res = await callAuth();
    expect(res.statusCode).toBe(401);
  });

  it("refuses a pending Google account", async () => {
    table = [{ ...GOOGLE_ACCOUNT, status: "pending" }];
    const res = await callAuth();
    expect(res.statusCode).toBe(403);
    expect(res.body.error).toBe("pending");
  });

  it("no longer offers Facebook", async () => {
    const res = await callAuth({ provider: "facebook" });
    expect(res.statusCode).toBe(410);
  });

  it("issues a signed identity assertion for an unknown identity", async () => {
    table = [];
    const res = await callAuth();
    expect(res.body.identityAssertion).toBeTruthy();
    const { verifyIdentityAssertion } = await import("../lib/session.js");
    const identity = verifyIdentityAssertion(res.body.identityAssertion);
    expect(identity.provider).toBe("google");
    expect(identity.providerId).toBe("google-sub-1");
  });
});

describe("POST /api/auth link", () => {
  async function signedInCookie(code) {
    const { signSession } = await import("../lib/session.js");
    return `tt_session=${signSession({ sub: code })}`;
  }

  it("binds the verified Google identity to the signed-in account", async () => {
    table = [{ ...GOOGLE_ACCOUNT, socialId: "", authProvider: "" }];
    const cookie = await signedInCookie(GOOGLE_ACCOUNT.code);
    const res = await callAuthLink({ cookie });
    expect(res.statusCode).toBe(200);
    const stored = table.find((a) => a.code === GOOGLE_ACCOUNT.code);
    expect(stored.authProvider).toBe("google");
    expect(stored.socialId).toBe("google-sub-1");
    expect(res.body.account.code).toBeUndefined();
  });

  it("ignores identity fields the caller supplies", async () => {
    table = [{ ...GOOGLE_ACCOUNT, socialId: "", authProvider: "" }];
    const cookie = await signedInCookie(GOOGLE_ACCOUNT.code);
    await callAuthLink({
      cookie,
      extra: { providerId: "attacker-sub", socialId: "attacker-sub", email: "x@evil.test" },
    });
    const stored = table.find((a) => a.code === GOOGLE_ACCOUNT.code);
    expect(stored.socialId).toBe("google-sub-1");
    expect(stored.email).toBe("goog@example.com");
  });

  it("refuses to link without a session", async () => {
    const res = await callAuthLink({ cookie: "" });
    expect(res.statusCode).toBe(401);
  });

  it("refuses an identity already bound to another account", async () => {
    table = [
      { ...GOOGLE_ACCOUNT, socialId: "", authProvider: "" },
      { ...GOOGLE_ACCOUNT, code: "OTHER111", username: "other", socialId: "google-sub-1", authProvider: "google" },
    ];
    const cookie = await signedInCookie(GOOGLE_ACCOUNT.code);
    const res = await callAuthLink({ cookie });
    expect(res.statusCode).toBe(409);
    expect(res.body.error).toBe("identity_in_use");
  });
});

describe("Google verifier endpoint selection", () => {
  it("always uses Google's endpoint in a deployed build", async () => {
    const { resolveTokenInfoUrl } = await import("../api/auth.js");
    const override = "http://127.0.0.1:9999/tokeninfo";
    expect(
      resolveTokenInfoUrl({
        GOOGLE_TOKENINFO_URL: override,
        ALLOW_FAKE_GOOGLE: "1",
        VERCEL_ENV: "production",
      })
    ).toBe("https://oauth2.googleapis.com/tokeninfo");
    expect(
      resolveTokenInfoUrl({
        GOOGLE_TOKENINFO_URL: override,
        ALLOW_FAKE_GOOGLE: "1",
        NODE_ENV: "production",
      })
    ).toBe("https://oauth2.googleapis.com/tokeninfo");
  });

  it("ignores the override without the explicit test flag", async () => {
    const { resolveTokenInfoUrl } = await import("../api/auth.js");
    expect(
      resolveTokenInfoUrl({ GOOGLE_TOKENINFO_URL: "http://127.0.0.1:9999/tokeninfo" })
    ).toBe("https://oauth2.googleapis.com/tokeninfo");
  });

  it("honours the override only in a local run that opts in", async () => {
    const { resolveTokenInfoUrl } = await import("../api/auth.js");
    expect(
      resolveTokenInfoUrl({
        GOOGLE_TOKENINFO_URL: "http://127.0.0.1:9999/tokeninfo",
        ALLOW_FAKE_GOOGLE: "1",
        NODE_ENV: "development",
      })
    ).toBe("http://127.0.0.1:9999/tokeninfo");
  });
});

describe("provider detection from the request path", () => {
  it("treats /api/auth-google as google even without a provider query", async () => {
    const handler = (await import("../api/auth.js")).default;
    const res = {
      statusCode: 0,
      body: null,
      headers: {},
      setHeader() {},
      getHeader() {
        return undefined;
      },
      status(c) {
        this.statusCode = c;
        return this;
      },
      json(p) {
        this.body = p;
        return this;
      },
      end() {
        return this;
      },
    };
    await handler(
      {
        method: "POST",
        url: "/api/auth-google",
        headers: { host: "localhost" },
        body: { credential: "synthetic-token" },
        query: {},
      },
      res
    );
    expect(res.statusCode).toBe(200);
    expect(res.body.account.username).toBe("goog");
  });
});
