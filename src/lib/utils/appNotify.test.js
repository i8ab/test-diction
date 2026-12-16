import { describe, it, expect, afterEach, vi } from "vitest";
import { showAppNotification, notificationAllowed } from "./appNotify.js";

const g = globalThis;

afterEach(() => {
  delete g.Notification;
  delete g.navigator;
  vi.restoreAllMocks();
});

describe("showAppNotification", () => {
  it("says nothing when permission was never granted", async () => {
    g.Notification = function () {};
    g.Notification.permission = "default";
    expect(notificationAllowed()).toBe(false);
    expect(await showAppNotification("t", {})).toBe(false);
  });

  it("goes through the service worker first", async () => {
    const showNotification = vi.fn().mockResolvedValue(undefined);
    g.Notification = function () {};
    g.Notification.permission = "granted";
    g.navigator = { serviceWorker: { getRegistration: async () => ({ showNotification }) } };
    expect(await showAppNotification("جلسة 20 دقيقة", { body: "x" })).toBe(true);
    expect(showNotification).toHaveBeenCalledWith("جلسة 20 دقيقة", { body: "x" });
  });

  it("falls back to the page form only when the worker cannot", async () => {
    const PageNotification = vi.fn();
    PageNotification.permission = "granted";
    g.Notification = PageNotification;
    g.navigator = { serviceWorker: { getRegistration: async () => null } };
    expect(await showAppNotification("t", { body: "b" })).toBe(true);
    expect(PageNotification).toHaveBeenCalledTimes(1);
  });

  it("reports failure instead of throwing when the page form throws", async () => {
    const PageNotification = vi.fn(() => {
      throw new TypeError("Illegal constructor");
    });
    PageNotification.permission = "granted";
    g.Notification = PageNotification;
    g.navigator = { serviceWorker: { getRegistration: async () => null } };
    expect(await showAppNotification("t", {})).toBe(false);
  });
});
