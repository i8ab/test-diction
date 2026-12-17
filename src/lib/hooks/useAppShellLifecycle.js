import { useEffect } from "react";
import {
  isRefreshInFlight,
  beginRefreshLock,
  endRefreshLock,
} from "../app/refreshLock";
import { recoverFromStaleChunk, markAppHealthy, HEALTHY_AFTER_MS } from "../app/staleChunk";
import { WHISPER_CACHE_NAME } from "../utils/speechCache";

/**
 * PWA display-mode attribute, force-refresh helper, and service worker registration.
 * Extracted from App.jsx (Phase A lifecycle).
 */
export function useAppShellLifecycle() {
  // Mark installed-PWA on <html> for CSS
  useEffect(() => {
    const apply = () => {
      try {
        const pwa = !!(
          window.navigator.standalone ||
          window.matchMedia("(display-mode: standalone)").matches
        );
        document.documentElement.setAttribute(
          "data-pwa-standalone",
          pwa ? "1" : "0"
        );
      } catch (_) {}
    };
    apply();
    let mq;
    try {
      mq = window.matchMedia(
        "(display-mode: standalone), (display-mode: fullscreen), (display-mode: minimal-ui)"
      );
      mq.addEventListener?.("change", apply);
      return () => mq.removeEventListener?.("change", apply);
    } catch (_) {}
  }, []);

  // window.__forceAppRefresh
  useEffect(() => {
    window.__forceAppRefresh = async () => {
      if (isRefreshInFlight()) return;
      beginRefreshLock();
      try {
        window.dispatchEvent(new CustomEvent("tt-force-refresh-start"));
      } catch (_) {}
      await new Promise((r) => setTimeout(r, 80));
      try {
        if ("serviceWorker" in navigator) {
          const regs = await navigator.serviceWorker.getRegistrations();
          await Promise.all(regs.map((r) => r.unregister()));
        }
      } catch (_) {}
      try {
        if (window.caches) {
          const keys = await caches.keys();
          // A hard refresh is about the app shell. The speech model is 43 MB
          // of somebody's mobile data in its own bucket, so keep it.
          await Promise.all(
            keys.filter((k) => k !== WHISPER_CACHE_NAME).map((k) => caches.delete(k))
          );
        }
      } catch (_) {}
      try {
        const u = new URL(window.location.href);
        u.searchParams.set("_r", String(Date.now()));
        window.location.replace(u.toString());
      } catch (_) {
        try {
          window.location.reload();
        } catch (__) {
          endRefreshLock();
          try {
            window.dispatchEvent(new CustomEvent("tt-force-refresh-end"));
          } catch (___) {}
        }
      }
    };
    return () => {
      try {
        delete window.__forceAppRefresh;
      } catch (_) {}
    };
  }, []);

  // Service worker register + single reload on controllerchange.
  //
  // PERF FIX (deep): on a *first-ever* visit there is no pre-existing
  // controller, so the browser activates the newly installed worker
  // immediately (no waiting phase needed). That activation still fires
  // `controllerchange`, which this code used to treat as "an update just
  // landed" and reacted to with a full `location.reload()`. The result:
  // every brand-new visitor loaded the entire app twice back-to-back
  // (two full navigations, JS parsed/executed twice, fonts/CSS re-applied
  // twice) — this alone was responsible for most of the Total Blocking
  // Time / Time-to-Interactive cost in the Lighthouse trace.
  //
  // Fix: only treat `controllerchange` as "a genuine update happened" when
  // this tab already had an active controller *before* registering (i.e.
  // the user was already using a previously-installed SW and a newer one
  // just took over). First-ever installs are left alone — the page just
  // loaded from the network a moment ago, so there is nothing stale to
  // recover from and no reload is needed.
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    let cancelled = false;
    const hadControllerBeforeRegister = !!navigator.serviceWorker.controller;
    navigator.serviceWorker
      .register("/sw.js", { updateViaCache: "none" })
      .then((reg) => {
        if (cancelled) return;
        try {
          reg.update();
        } catch (_) {}
        const kick = () => {
          if (reg.waiting) {
            reg.waiting.postMessage({ type: "SKIP_WAITING" });
          }
        };
        if (reg.waiting) kick();
        reg.addEventListener("updatefound", () => {
          const nw = reg.installing;
          if (!nw) return;
          nw.addEventListener("statechange", () => {
            if (nw.state === "installed" && navigator.serviceWorker.controller) {
              kick();
            }
          });
        });
      })
      .catch(() => {});
    const onControllerChange = () => {
      // A new worker taking over used to reload the page on the spot. Every
      // deploy therefore pulled the app out from under whoever was using it -
      // mid-quiz, mid-dialog, mid-sentence. The new worker is now left in
      // control for the next navigation, and the existing "update" affordance
      // is what tells the user a new build is ready.
      if (!hadControllerBeforeRegister) return;
      try {
        window.dispatchEvent(new CustomEvent("tt-update-ready"));
      } catch (_) {}
    };
    navigator.serviceWorker.addEventListener(
      "controllerchange",
      onControllerChange
    );
    return () => {
      cancelled = true;
      navigator.serviceWorker.removeEventListener(
        "controllerchange",
        onControllerChange
      );
    };
  }, []);
  // A deploy that lands while the app is open leaves the running page asking
  // for chunk files that no longer exist on the server. The first lazy tool
  // opened after that fails to load, and the page snaps to "Updating..." and
  // reloads. To the person holding the phone that is the app refreshing
  // itself at random, usually right after they tap something new.
  //
  // So when the new worker reports that a build landed, take the reload once
  // at a moment the user is not in the middle of anything: while the app is
  // backgrounded, or after a couple of seconds with no tapping, typing or
  // scrolling and no dialog or full-screen page open. The swap then happens
  // between actions instead of interrupting one.
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    let armed = false;
    let done = false;
    let idleTimer = null;
    let lastActivity = Date.now();

    // A closed dialog stays mounted, so ask whether an overlay is actually on
    // screen rather than whether one exists in the tree.
    const overlayOnScreen = () =>
      [...document.querySelectorAll('[role="dialog"], [role="menu"], [role="region"][aria-label]')].some((el) => {
        const cs = getComputedStyle(el);
        if (cs.display === "none" || cs.visibility === "hidden" || cs.opacity === "0") return false;
        const box = el.getBoundingClientRect();
        return box.width > 0 && box.height > 0;
      });

    const quietEnough = () => {
      if (document.visibilityState === "hidden") return true;
      const active = document.activeElement;
      if (active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) return false;
      if (overlayOnScreen()) return false;
      return true;
    };

    const go = () => {
      if (!armed || done) return;
      if (!quietEnough()) {
        idleTimer = window.setTimeout(go, 3000);
        return;
      }
      // Someone who refreshed by hand a second ago still holds the lock. Wait
      // for it to clear instead of giving up: abandoning the update here would
      // leave this page on the old build with chunk names that no longer exist.
      let locked = false;
      try {
        locked = isRefreshInFlight();
      } catch (_) {}
      if (locked) {
        idleTimer = window.setTimeout(go, 2000);
        return;
      }
      done = true;
      try {
        beginRefreshLock();
      } catch (_) {}
      try {
        window.location.reload();
      } catch (_) {}
    };

    const schedule = () => {
      if (!armed || done) return;
      window.clearTimeout(idleTimer);
      if (document.visibilityState === "hidden") {
        go();
        return;
      }
      const idleFor = Date.now() - lastActivity;
      idleTimer = window.setTimeout(go, Math.max(1200, 2500 - idleFor));
    };

    const onActivity = () => {
      lastActivity = Date.now();
      schedule();
    };
    const onUpdateReady = () => {
      armed = true;
      schedule();
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") go();
      else schedule();
    };

    window.addEventListener("tt-update-ready", onUpdateReady);
    document.addEventListener("visibilitychange", onVisibility);
    const ACTIVITY = ["pointerdown", "keydown", "wheel", "touchstart", "scroll"];
    for (const ev of ACTIVITY) window.addEventListener(ev, onActivity, { passive: true });

    return () => {
      window.clearTimeout(idleTimer);
      window.removeEventListener("tt-update-ready", onUpdateReady);
      document.removeEventListener("visibilitychange", onVisibility);
      for (const ev of ACTIVITY) window.removeEventListener(ev, onActivity);
    };
  }, []);


  // Second net for a chunk that fails to load: Vite announces it, and the same
  // guarded recovery runs. The first net is the lazy loader's own catch.
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const onPreloadError = (e) => {
      try {
        e.preventDefault();
      } catch (_) {}
      recoverFromStaleChunk();
    };
    window.addEventListener("vite:preloadError", onPreloadError);
    return () => window.removeEventListener("vite:preloadError", onPreloadError);
  }, []);

  // A page that has been running this long is on a build whose chunks exist.
  // Clearing the marker here is what lets the next deploy recover this tab.
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const t = window.setTimeout(() => markAppHealthy(), HEALTHY_AFTER_MS);
    return () => window.clearTimeout(t);
  }, []);
}
