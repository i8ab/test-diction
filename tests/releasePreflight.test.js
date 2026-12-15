import { describe, expect, it } from "vitest";
import { checkReleaseEnv } from "../scripts/release/preflight.mjs";

const complete = {
  SESSION_SECRET: "0123456789abcdef0123",
  ACCOUNT_ID_HMAC_SECRET: "fedcba9876543210fedc",
  SUPABASE_URL: "https://synthetic.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "synthetic-key",
  UPSTASH_REDIS_REST_URL: "https://synthetic.upstash.io",
  UPSTASH_REDIS_REST_TOKEN: "synthetic-token",
  GOOGLE_CLIENT_ID: "synthetic.apps.googleusercontent.com",
  VITE_GOOGLE_CLIENT_ID: "synthetic.apps.googleusercontent.com",
  ALLOWED_ORIGINS: "https://test-diction.vercel.app",
  VAPID_PUBLIC_KEY: "pub",
  VAPID_PRIVATE_KEY: "priv",
  VAPID_SUBJECT: "mailto:synthetic@example.com",
};

const levelOf = (result, name) => result.findings.find((f) => f.name === name)?.level;

describe("release preflight", () => {
  it("passes when every required variable is present and consistent", () => {
    const result = checkReleaseEnv(complete, { host: "test-diction.vercel.app" });
    expect(result.ok).toBe(true);
    expect(result.failures).toBe(0);
    expect(levelOf(result, "SESSION_SECRET")).toBe("pass");
    expect(levelOf(result, "UPSTASH_REDIS")).toBe("pass");
  });

  it("blocks when SESSION_SECRET is missing, because sign-in would fail closed", () => {
    const env = { ...complete };
    delete env.SESSION_SECRET;
    const result = checkReleaseEnv(env);
    expect(result.ok).toBe(false);
    expect(levelOf(result, "SESSION_SECRET")).toBe("fail");
  });

  it("blocks a SESSION_SECRET shorter than the 16 characters lib/session.js requires", () => {
    const result = checkReleaseEnv({ ...complete, SESSION_SECRET: "short" });
    expect(result.ok).toBe(false);
    expect(levelOf(result, "SESSION_SECRET")).toBe("fail");
  });

  it("warns when the HMAC key is absent, because publicIds would follow SESSION_SECRET", () => {
    const env = { ...complete };
    delete env.ACCOUNT_ID_HMAC_SECRET;
    const result = checkReleaseEnv(env);
    expect(result.ok).toBe(true);
    expect(levelOf(result, "ACCOUNT_ID_HMAC_SECRET")).toBe("warn");
  });

  it("warns when only the legacy PUBLIC_ID_SECRET is set", () => {
    const env = { ...complete };
    delete env.ACCOUNT_ID_HMAC_SECRET;
    env.PUBLIC_ID_SECRET = "legacy-key";
    const result = checkReleaseEnv(env);
    expect(levelOf(result, "ACCOUNT_ID_HMAC_SECRET")).toBe("warn");
  });

  it("blocks a production deployment without Redis, where rate limiting fails closed", () => {
    const env = { ...complete };
    delete env.UPSTASH_REDIS_REST_URL;
    const result = checkReleaseEnv(env);
    expect(result.ok).toBe(false);
    expect(levelOf(result, "UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN")).toBe("fail");
  });

  it("blocks when the server and build Google client ids disagree", () => {
    const result = checkReleaseEnv({ ...complete, VITE_GOOGLE_CLIENT_ID: "other.apps.googleusercontent.com" });
    expect(result.ok).toBe(false);
    expect(levelOf(result, "GOOGLE_CLIENT_ID")).toBe("fail");
  });

  it("blocks when ALLOWED_ORIGINS does not cover the deployment host", () => {
    const result = checkReleaseEnv(complete, { host: "preview-abc.vercel.app" });
    expect(result.ok).toBe(false);
    expect(levelOf(result, "ALLOWED_ORIGINS")).toBe("fail");
  });

  it("blocks when the data store is unconfigured", () => {
    const env = { ...complete };
    delete env.SUPABASE_URL;
    const result = checkReleaseEnv(env);
    expect(result.ok).toBe(false);
    expect(levelOf(result, "SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY")).toBe("fail");
  });

  it("never echoes a secret value in its findings", () => {
    const result = checkReleaseEnv(complete, { host: "test-diction.vercel.app" });
    const text = JSON.stringify(result);
    expect(text).not.toContain(complete.SESSION_SECRET);
    expect(text).not.toContain(complete.ACCOUNT_ID_HMAC_SECRET);
    expect(text).not.toContain(complete.UPSTASH_REDIS_REST_TOKEN);
  });
});
