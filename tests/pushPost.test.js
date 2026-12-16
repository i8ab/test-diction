import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { pushFingerprint, pushAlreadyPosted, shouldSkipPushPost, markPushPosted } from "../src/lib/state/push.js";
import { probeCloudReachable } from "../src/lib/state/connectivity.js";

const store = new Map();
const sub = {
  endpoint: "https://push.example/abc",
  toJSON: () => ({ endpoint: "https://push.example/abc", keys: { p256dh: "k", auth: "a" } }),
  unsubscribe: async () => true,
};

beforeEach(() => {
  store.clear();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };
  const def = (name, value) =>
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  def("Notification", { permission: "granted", requestPermission: async () => "granted" });
  const reg = {
    pushManager: { getSubscription: async () => sub, subscribe: async () => sub },
    showNotification: async () => {},
  };
  def("navigator", {
    onLine: true,
    serviceWorker: { ready: Promise.resolve(reg), getRegistration: async () => reg, addEventListener: () => {} },
  });
  def("caches", {
    open: async () => ({ put: async () => {}, match: async () => null, delete: async () => true }),
    keys: async () => [],
  });
  global.fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ prefs: {}, deviceCount: 1 }) }));
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("an unchanged subscription is not posted again", () => {
  it("describes the same subscription and prefs with the same fingerprint", () => {
    expect(pushFingerprint(sub, { messages: ["a"] })).toBe(
      pushFingerprint(sub, { messages: ["a"] })
    );
    expect(pushFingerprint(sub, { messages: ["a"] })).not.toBe(
      pushFingerprint(sub, { messages: ["b"] })
    );
    expect(pushFingerprint(sub, { messages: ["a"] })).not.toBe(
      pushFingerprint({ endpoint: "https://push.example/other" }, { messages: ["a"] })
    );
  });

  it("posts on the first load and skips the second", () => {
    const fp = pushFingerprint(sub, { messages: ["a"] });
    expect(shouldSkipPushPost("acct", fp)).toBe(false);
    markPushPosted("acct", fp);
    expect(shouldSkipPushPost("acct", fp)).toBe(true);
  });

  it("posts again when the prefs changed", () => {
    markPushPosted("acct", pushFingerprint(sub, { messages: ["a"] }));
    expect(shouldSkipPushPost("acct", pushFingerprint(sub, { messages: ["b"] }))).toBe(false);
  });

  it("always posts when forced", () => {
    const fp = pushFingerprint(sub, { messages: ["a"] });
    markPushPosted("acct", fp);
    expect(shouldSkipPushPost("acct", fp, true)).toBe(false);
  });

  it("does not let one account's post cover another account", () => {
    const fp = pushFingerprint(sub, { messages: ["a"] });
    markPushPosted("acct", fp);
    expect(shouldSkipPushPost("other", fp)).toBe(false);
  });
});

describe("the reachability probe reuses the boot answer", () => {
  it("does not ask the version route when the boot answers", async () => {
    global.fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ version: 3 }) }));
    const { invalidateScopedCaches } = await import("../src/lib/state/cloudApi.js");
    invalidateScopedCaches();
    expect(await probeCloudReachable()).toBe(true);
    const urls = global.fetch.mock.calls.map((c) => String(c[0]));
    expect(urls.some((u) => u.includes("scope=bootstrap"))).toBe(true);
    expect(urls.some((u) => u.includes("scope=version"))).toBe(false);
  });

  it("falls back to the plain probe when the boot request fails", async () => {
    global.fetch = vi.fn(async (url) => {
      if (String(url).includes("scope=bootstrap")) throw new Error("network");
      return { ok: false, status: 500, json: async () => ({}) };
    });
    const { invalidateScopedCaches } = await import("../src/lib/state/cloudApi.js");
    invalidateScopedCaches();
    expect(await probeCloudReachable()).toBe(true);
    const urls = global.fetch.mock.calls.map((c) => String(c[0]));
    expect(urls.some((u) => u.includes("scope=version"))).toBe(true);
  });
});
