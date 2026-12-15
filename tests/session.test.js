import { describe, it, expect, beforeEach } from "vitest";
import {
  signSession,
  verifySession,
  sessionCookie,
  clearedSessionCookie,
  readCookie,
  sessionFromRequest,
  SESSION_COOKIE,
} from "../lib/session.js";

const SECRET = "test-secret-that-is-long-enough";

beforeEach(() => {
  process.env.SESSION_SECRET = SECRET;
});

describe("session tokens", () => {
  it("round-trips a signed payload", () => {
    const token = signSession({ sub: "ABCD2345", role: "admin" });
    const data = verifySession(token);
    expect(data).not.toBeNull();
    expect(data.sub).toBe("ABCD2345");
    expect(data.role).toBe("admin");
    expect(data.exp).toBeGreaterThan(Date.now());
  });

  it("rejects a tampered payload", () => {
    const token = signSession({ sub: "ABCD2345" });
    const [body, sig] = token.split(".");
    const forgedBody = Buffer.from(JSON.stringify({ sub: "OTHER999", exp: Date.now() + 1000 })).toString("base64url");
    expect(verifySession(`${forgedBody}.${sig}`)).toBeNull();
    expect(verifySession(`${body}.${sig.slice(0, -2)}xx`)).toBeNull();
  });

  it("rejects a token signed with a different secret", () => {
    const token = signSession({ sub: "ABCD2345" });
    process.env.SESSION_SECRET = "a-completely-different-secret";
    expect(verifySession(token)).toBeNull();
  });

  it("keeps the session lifetime short, since a token cannot be revoked", async () => {
    const mod = await import("../lib/session.js");
    expect(mod.SESSION_MAX_AGE_SECONDS).toBeLessThanOrEqual(60 * 60 * 12);
    const token = mod.signSession({ sub: "ABCD1234" });
    const data = mod.verifySession(token);
    const lifetime = data.exp - data.iat;
    expect(lifetime).toBe(mod.SESSION_MAX_AGE_SECONDS * 1000);
  });

  it("rejects an expired token", () => {
    const past = Date.now() - 40 * 24 * 60 * 60 * 1000;
    const token = signSession({ sub: "ABCD2345" }, past);
    expect(verifySession(token)).toBeNull();
  });

  it("fails closed when no secret is configured", () => {
    delete process.env.SESSION_SECRET;
    expect(() => signSession({ sub: "ABCD2345" })).toThrow();
    const token = `${Buffer.from(JSON.stringify({ sub: "A", exp: Date.now() + 1e6 })).toString("base64url")}.sig`;
    expect(verifySession(token)).toBeNull();
  });

  it("refuses to sign an empty subject", () => {
    expect(() => signSession({ sub: "" })).toThrow();
  });
});

describe("session cookies", () => {
  it("marks the cookie HttpOnly, Secure and SameSite", () => {
    const cookie = sessionCookie("abc.def");
    expect(cookie).toContain(`${SESSION_COOKIE}=abc.def`);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("SameSite=Lax");
  });

  it("clears with an expired cookie", () => {
    expect(clearedSessionCookie()).toContain("Max-Age=0");
  });

  it("reads one cookie out of a header without matching prefixes", () => {
    const header = "theme=dark; tt_session=abc.def; other=1";
    expect(readCookie(header, SESSION_COOKIE)).toBe("abc.def");
    expect(readCookie("tt_session_old=zzz", SESSION_COOKIE)).toBe("");
    expect(readCookie("", SESSION_COOKIE)).toBe("");
  });

  it("resolves a session from a request", () => {
    const token = signSession({ sub: "ABCD2345" });
    const req = { headers: { cookie: `a=1; ${SESSION_COOKIE}=${token}` } };
    expect(sessionFromRequest(req).sub).toBe("ABCD2345");
    expect(sessionFromRequest({ headers: {} })).toBeNull();
    expect(sessionFromRequest({})).toBeNull();
  });
});
