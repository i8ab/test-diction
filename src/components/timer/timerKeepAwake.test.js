import { describe, it, expect, vi } from "vitest";
import {
  keepAliveToneBytes,
  sessionTitleText,
  sessionRemainingText,
  startSessionMedia,
  updateSessionMedia,
  stopSessionMedia,
  isMediaHeld,
  keepAliveLabel,
  getKeepAliveState,
  clearSessionNotification,
  sessionZeroText,
  finishSessionCountdown,
} from "./timerKeepAwake.js";

describe("the keep-alive tone", () => {
  const bytes = keepAliveToneBytes();
  const view = new DataView(bytes);

  const text = (offset, len) => {
    let out = "";
    for (let i = 0; i < len; i++) out += String.fromCharCode(view.getUint8(offset + i));
    return out;
  };

  it("is a valid mono 16-bit 48 kHz WAV", () => {
    expect(text(0, 4)).toBe("RIFF");
    expect(text(8, 4)).toBe("WAVE");
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(48000);
    expect(view.getUint16(34, true)).toBe(16);
  });

  it("carries a real signal, never digital silence", () => {
    const samples = (bytes.byteLength - 44) / 2;
    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < samples; i++) {
      const s = view.getInt16(44 + i * 2, true);
      if (s < min) min = s;
      if (s > max) max = s;
    }
    expect(max).toBeGreaterThan(500);
    expect(min).toBeLessThan(-500);
    expect(max).toBeLessThan(6000);
  });

  it("loops seamlessly: a whole number of cycles in one second", () => {
    const samples = (bytes.byteLength - 44) / 2;
    const first = view.getInt16(44, true);
    const last = view.getInt16(44 + (samples - 1) * 2, true);
    const step = Math.abs(first - view.getInt16(46, true));
    expect(samples).toBe(48000);
    expect(Math.abs(last - first)).toBeLessThanOrEqual(step + 1);
  });
});

describe("what the notification shade says", () => {
  it("names the session length in the section's language", () => {
    expect(sessionTitleText(20, false)).toBe("20 min session");
    expect(sessionTitleText(20, true)).toBe("جلسة 20 دقيقة");
    expect(sessionTitleText(0, false)).toBe("1 min session");
    // one rule for both lines: 23.4 minutes is "24 min session" and
    // "24 min left", never 23 against 24
    expect(sessionTitleText(23.4, false)).toBe("24 min session");
    expect(sessionRemainingText(23.4 * 60000, false)).toBe("23:24 left");
  });

  it("counts down to the second, so the line changes every tick", () => {
    expect(sessionRemainingText(20 * 60000, false)).toBe("20:00 left");
    expect(sessionRemainingText(20 * 60000 - 1000, false)).toBe("19:59 left");
    expect(sessionRemainingText(61000, false)).toBe("1:01 left");
    expect(sessionRemainingText(3725000, false)).toBe("1:02:05 left");
    expect(sessionRemainingText(30000, true)).toBe("باقي 0:30");
    expect(sessionRemainingText(0, false)).toBe("almost done");
    expect(sessionRemainingText(-5000, false)).toBe("almost done");
  });
});

describe("media lifecycle outside a browser", () => {
  it("never throws when there is no document, media session or wake lock", () => {
    expect(() => startSessionMedia({ durationMs: 20 * 60000, isAr: false })).not.toThrow();
    expect(() => updateSessionMedia({ remainingMs: 60000, durationMs: 1200000 })).not.toThrow();
    expect(() => stopSessionMedia()).not.toThrow();
    expect(isMediaHeld()).toBe(false);
    expect(getKeepAliveState().mode).toBe("off");
  });
});

describe("the state line he reads off the screen", () => {
  it("says media-only when there is no permission for the countdown", () => {
    expect(keepAliveLabel({ mode: "media" }, false)).toBe("Notification: active (media only)");
    expect(keepAliveLabel({ mode: "media" }, true)).toBe("الإشعار: شغّال (وسائط)");
  });

  it("says active when the service-worker countdown carries it", () => {
    expect(keepAliveLabel({ mode: "countdown" }, false)).toBe("Notification: active");
    expect(keepAliveLabel({ mode: "countdown" }, true)).toBe("الإشعار: شغّال");
  });

  it("names the reason when it is blocked", () => {
    expect(keepAliveLabel({ mode: "blocked", reason: "autoplay" }, false)).toBe(
      "Notification: blocked (browser refused audio)"
    );
    expect(keepAliveLabel({ mode: "blocked", reason: "permission" }, true)).toBe("الإشعار: الإذن مقفول");
    expect(keepAliveLabel({ mode: "blocked", reason: "no_session" }, false)).toBe(
      "Notification: not supported here"
    );
  });

  it("carries the reason a notification attempt failed", () => {
    const label = keepAliveLabel({ mode: "blocked", reason: "show_failed", detail: "showNotification failed" }, false);
    expect(label).toBe("Notification: blocked — showNotification failed");
    const ar = keepAliveLabel({ mode: "blocked", reason: "show_failed", detail: "Illegal constructor" }, true);
    expect(ar).toContain("Illegal constructor");
  });

  it("says off when nothing is running", () => {
    expect(keepAliveLabel({ mode: "off" }, false)).toBe("Notification: off");
    expect(keepAliveLabel(null, true)).toBe("الإشعار: متوقف");
  });
});

describe("clearing the counter", () => {
  it("is safe to call with no service worker at all", () => {
    expect(() => clearSessionNotification()).not.toThrow();
  });
});

describe("the last frame of a session", () => {
  it("says 0:00, not 'almost done'", () => {
    expect(sessionZeroText(false)).toBe("0:00 left");
    expect(sessionZeroText(true)).toBe("باقي 0:00");
  });

  it("is safe to call with no service worker at all", () => {
    expect(() => finishSessionCountdown({ isAr: false, holdMs: 1500 })).not.toThrow();
  });
});

describe("the counter in the shade, end to end", () => {
  /**
   * A service worker with a real shade: one live notification per tag, shown
   * when the page asks and gone once something closes it. A fake that always
   * returns a notification would record closes for a shade that is empty.
   */
  function fakeWorker() {
    const shown = [];
    const closed = [];
    let live = null;
    const reg = {
      showNotification: async (title, options) => {
        shown.push({ title, body: options.body, tag: options.tag, at: Date.now() });
        live = { tag: options.tag, close: () => { live = null; closed.push(Date.now()); } };
      },
      getNotifications: async (filter = {}) =>
        live && (!filter.tag || live.tag === filter.tag) ? [live] : [],
    };
    Object.defineProperty(globalThis.navigator, "serviceWorker", {
      configurable: true,
      value: { getRegistration: async () => reg },
    });
    return { shown, closed };
  }

  it("holds 0:00 for a beat, then leaves the shade", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("Notification", { permission: "granted" });
    const { shown, closed } = fakeWorker();

    startSessionMedia({ durationMs: 60000, isAr: false });
    await vi.advanceTimersByTimeAsync(50);
    expect(shown[0].body).toBe("1:00 left");

    // A running session is never cleared: the delayed re-closes belong to the
    // end of a session, and firing one now would take the counter away.
    await vi.advanceTimersByTimeAsync(4000);
    expect(closed.length).toBe(0);

    stopSessionMedia({ holdFinalFrameMs: 1500, isAr: false });
    await vi.advanceTimersByTimeAsync(50);
    const last = shown[shown.length - 1];
    expect(last.body).toBe("0:00 left");
    expect(last.tag).toBe("bacaloria-session");

    // Still on screen during the beat.
    await vi.advanceTimersByTimeAsync(1000);
    expect(closed.length).toBe(0);

    // Gone once the beat is over.
    await vi.advanceTimersByTimeAsync(1000);
    expect(closed.length).toBeGreaterThan(0);

    vi.useRealTimers();
    vi.unstubAllGlobals();
    stopSessionMedia();
  });
});
