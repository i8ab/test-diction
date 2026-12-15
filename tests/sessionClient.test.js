import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  loginWithServer,
  fetchServerSession,
  logoutServer,
  serverSessionAvailable,
} from "../src/lib/state/sessionClient.js";

const okJson = (body, status = 200) => ({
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

describe("loginWithServer", () => {
  it("posts credentials with same-origin cookies and returns the profile", async () => {
    global.fetch.mockResolvedValue(
      okJson({ ok: true, account: { publicId: "pub1", username: "mohamed", role: "admin" } })
    );
    const out = await loginWithServer({ username: "Mohamed", password: "secret1" });
    expect(out.ok).toBe(true);
    expect(out.account.username).toBe("mohamed");

    const [url, init] = global.fetch.mock.calls[0];
    expect(url).toBe("/api/session");
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("same-origin");
    expect(JSON.parse(init.body)).toEqual({ username: "Mohamed", code: "", password: "secret1" });
  });

  it("reports the endpoint as unavailable when it is not deployed", async () => {
    global.fetch.mockResolvedValue(okJson({}, 404));
    const out = await loginWithServer({ username: "x", password: "y" });
    expect(out.ok).toBe(false);
    expect(out.unavailable).toBe(true);
  });

  it("reports unavailable on a network failure so the caller can fall back", async () => {
    global.fetch.mockRejectedValue(new Error("offline"));
    const out = await loginWithServer({ username: "x", password: "y" });
    expect(out.unavailable).toBe(true);
  });

  it("passes through a rejected sign-in without leaking which part was wrong", async () => {
    global.fetch.mockResolvedValue(okJson({ ok: false, error: "invalid_credentials" }, 401));
    const out = await loginWithServer({ username: "x", password: "y" });
    expect(out.ok).toBe(false);
    expect(out.status).toBe(401);
    expect(out.error).toBe("invalid_credentials");
    expect(out.unavailable).toBeUndefined();
  });

  it("refuses to call the API without a password", async () => {
    const out = await loginWithServer({ username: "x", password: "" });
    expect(out.ok).toBe(false);
    expect(global.fetch).not.toHaveBeenCalled();
  });
});

describe("session reads", () => {
  it("treats 401 as signed out, not as an error", async () => {
    global.fetch.mockResolvedValue(okJson({}, 401));
    const out = await fetchServerSession();
    expect(out.signedOut).toBe(true);
    expect(out.account).toBeNull();
  });

  it("returns the profile for a live session", async () => {
    global.fetch.mockResolvedValue(okJson({ ok: true, account: { username: "mohamed" } }));
    const out = await fetchServerSession();
    expect(out.ok).toBe(true);
    expect(out.account.username).toBe("mohamed");
  });

  it("detects an unavailable endpoint", async () => {
    global.fetch.mockResolvedValue(okJson({}, 501));
    expect(await serverSessionAvailable()).toBe(false);
  });

  it("clears the session", async () => {
    global.fetch.mockResolvedValue(okJson({ ok: true }));
    expect(await logoutServer()).toBe(true);
    expect(global.fetch.mock.calls[0][1].method).toBe("DELETE");
  });
});
