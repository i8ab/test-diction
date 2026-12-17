/**
 * Keeping a study session alive while the tab is in the background.
 *
 * A hidden tab gets its timers throttled: to about one tick a second, then one
 * a minute, and after five minutes hidden to one every five minutes. The
 * countdown itself survives that — it is driven by an absolute end time, so a
 * late tick still computes the right remaining time and still credits the
 * minutes. What does not survive is the moment: the alarm, the "done" state
 * and any notification arrive as late as the browser allows the tick.
 *
 * A page that is playing media is not treated as an idle tab, so a running
 * session holds a looping audio element. That same element carries a
 * MediaSession, which on Android puts the session in the notification shade
 * with its remaining time — the closest a web page gets to a normal timer.
 *
 * The audio is a real signal, not digital silence. Android only grants a media
 * notification to media it considers audible, and an element fed a buffer of
 * zeroes is treated as silent: the page stays alive, but nothing appears in
 * the shade. So the loop is a 40 Hz tone at a low amplitude — far below what a
 * phone speaker can reproduce and quiet enough to be inaudible — and the
 * element is never muted and never at volume 0.
 *
 * Everything here is best effort and every entry point is safe to call when
 * the browser has none of it. Nothing in this file is allowed to throw into
 * the timer.
 */

import { showAppNotification } from "../../lib/utils/appNotify";

let mediaEl = null;
let mediaUrl = null;
let wakeLock = null;
let wakeLockWanted = false;

/** What the shade is describing: the session's length, its language, its name. */
let session = { totalMin: 0, isAr: false, album: "Bacaloria" };
/** The second the metadata was last written for, so a repeated tick is skipped. */
let lastShownMinute = null;

/**
 * What the notification path is actually doing, for the line on the timer.
 *
 *   off       — no session running
 *   countdown — a tagged service-worker notification carries the countdown
 *               (the route that works on his phone; the completion
 *               notification has always gone through the same worker)
 *   media     — no notification permission, but the media session is playing
 *   blocked   — nothing can run; `reason` says why
 */
let keepAlive = { mode: "off", reason: "", detail: "" };
let fallbackTimer = null;
let fallbackTag = "bacaloria-session";
/**
 * Every start of the countdown bumps this. A showNotification that lands after
 * the session ended belongs to a dead generation, so it is closed again
 * instead of being left in the shade: that is what froze the counter at 0:01
 * beside the finished notification, because the last update was still in
 * flight when the session cleared it.
 */
let fallbackGen = 0;
/**
 * While the last frame (00:00) is being held, a late update from the session
 * that just ended must not close it. It is still closed when the hold ends.
 */
let finalHoldUntil = 0;

export function getKeepAliveState() {
  return { ...keepAlive };
}

function setKeepAlive(mode, reason = "", detail = "") {
  keepAlive = { mode, reason, detail: String(detail || "").slice(0, 90) };
}

/** One short line he can read off the screen and repeat. */
export function keepAliveLabel(state, isAr) {
  const mode = state && state.mode;
  const reason = (state && state.reason) || "";
  if (mode === "countdown") return isAr ? "الإشعار: شغّال" : "Notification: active";
  if (mode === "media") return isAr ? "الإشعار: شغّال (وسائط)" : "Notification: active (media only)";
  if (mode === "blocked" && state && state.detail) {
    const d = String(state.detail).slice(0, 70);
    return isAr ? `الإشعار: متوقف — ${d}` : `Notification: blocked — ${d}`;
  }
  if (mode === "blocked") {
    if (reason === "permission") return isAr ? "الإشعار: الإذن مقفول" : "Notification: permission off";
    if (reason === "autoplay") return isAr ? "الإشعار: المتصفح رفض التشغيل" : "Notification: blocked (browser refused audio)";
    if (reason === "no_session") return isAr ? "الإشعار: مش مدعوم هنا" : "Notification: not supported here";
    return isAr ? "الإشعار: متوقف" : "Notification: off";
  }
  return isAr ? "الإشعار: متوقف" : "Notification: off";
}

// ─── Service-worker fallback (a tagged, ongoing notification) ──────────────

async function fallbackShow(title, options) {
  const shown = await safe(async () => {
    if (typeof navigator === "undefined" || !navigator.serviceWorker) return false;
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg || typeof reg.showNotification !== "function") return false;
    await reg.showNotification(title, options);
    return true;
  }, false);
  return shown;
}

async function fallbackClose() {
  await safe(async () => {
    if (typeof navigator === "undefined" || !navigator.serviceWorker) return;
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg || typeof reg.getNotifications !== "function") return;
    const list = await reg.getNotifications({ tag: fallbackTag });
    (list || []).forEach((n) => safe(() => n.close()));
  });
}

/**
 * Close the countdown notification. Called on completion, on reset, and on
 * boot when no session is running, so the shade never keeps a counter for a
 * session that is over.
 */
export function clearSessionNotification() {
  clearSessionNotificationNow();
  // An update that was already in flight can land just after this, so close
  // again a moment later. Both calls are idempotent.
  safe(() => setTimeout(() => fallbackClose(), 1200));
  safe(() => setTimeout(() => fallbackClose(), 3500));
}

/**
 * Clear the counter once, with no delayed re-closes.
 *
 * Used when a new session starts: the delayed closes are for the moment a
 * session ends, and one of them firing a second into the next session took
 * the new counter out of the shade.
 */
function clearSessionNotificationNow() {
  fallbackGen += 1;
  fallbackClose();
}

function startCountdownNotification() {
  // Reset the previous run without scheduling the delayed re-closes that
  // clearSessionNotification() sets up: those are meant for the moment a
  // session ends, and firing them a second into a live session took the
  // counter out of the shade twice before it settled.
  stopCountdownTicker();
  const gen = ++fallbackGen;
  // Nothing to close here: the first tick replaces the same tag, so a counter
  // left by a dead session is overwritten rather than lingering.
  if (notificationPermission() !== "granted") return false;
  let inFlight = false;
  const tick = () => {
    // One update at a time: if the browser is still digesting the last one,
    // this tick is skipped rather than queued. A dropped update is invisible;
    // sixty queued ones are a stutter.
    if (inFlight) return;
    inFlight = true;
    const title = sessionTitleText(session.totalMin, session.isAr);
    const body = sessionRemainingText(session.remainingMs || 0, session.isAr);
    const options = {
      body,
      tag: fallbackTag,
      // Same tag, no re-alert: this replaces the one notification instead of
      // stacking sixty of them a minute.
      renotify: false,
      silent: true,
      requireInteraction: true,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      data: { url: "/", kind: "session" },
    };
    (async () => {
      let failure = "";
      try {
        if (typeof navigator === "undefined" || !navigator.serviceWorker) {
          throw new Error("no service worker");
        }
        const reg = await navigator.serviceWorker.getRegistration();
        if (!reg || typeof reg.showNotification !== "function") {
          throw new Error("no registration");
        }
        await reg.showNotification(title, options);
      } catch (e) {
        failure = String((e && e.message) || e || "showNotification failed");
      }
      inFlight = false;
      if (gen !== fallbackGen) {
        // This update belongs to a session that has already ended: remove it
        // rather than leaving a frozen counter behind. Unless the last frame
        // is on screen for its beat — then it stays until the hold is over.
        if (!failure && Date.now() >= finalHoldUntil) fallbackClose();
        return;
      }
      // Say what the attempt did, from the code that made it: silence is the
      // one answer he cannot act on.
      if (!failure) {
        if (keepAlive.mode !== "countdown") setKeepAlive("countdown");
      } else if (keepAlive.reason !== "show_failed" || keepAlive.detail !== failure.slice(0, 90)) {
        setKeepAlive("blocked", "show_failed", failure);
      }
    })();
  };
  tick();
  fallbackTimer = setInterval(tick, 1000);
  setKeepAlive("countdown");
  return true;
}

function stopCountdownTicker() {
  if (fallbackTimer) {
    clearInterval(fallbackTimer);
    fallbackTimer = null;
  }
}

function stopCountdownNotification() {
  stopCountdownTicker();
  clearSessionNotification();
}

function safe(fn, fallback) {
  try {
    return fn();
  } catch (_) {
    return fallback;
  }
}

/**
 * One second of a 40 Hz tone, built at runtime instead of shipping a file.
 *
 * 48 kHz with 40 cycles in the second loops seamlessly (1200 samples a cycle),
 * and 16-bit samples carry a signal this quiet without turning into a buzz.
 * Amplitude 0.08 of full scale is roughly -22 dBFS: loud enough for the
 * browser to count the stream as audio, and at 40 Hz a phone speaker cannot
 * reproduce it at all.
 */
export function keepAliveToneBytes() {
  const sampleRate = 48000;
  const samples = sampleRate;
  const bytes = samples * 2;
  const buf = new ArrayBuffer(44 + bytes);
  const v = new DataView(buf);
  const put = (offset, text) => {
    for (let i = 0; i < text.length; i++) v.setUint8(offset + i, text.charCodeAt(i));
  };
  put(0, "RIFF");
  v.setUint32(4, 36 + bytes, true);
  put(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  put(36, "data");
  v.setUint32(40, bytes, true);
  const amplitude = 0.08 * 32767;
  for (let i = 0; i < samples; i++) {
    const value = Math.round(amplitude * Math.sin((2 * Math.PI * 40 * i) / sampleRate));
    v.setInt16(44 + i * 2, value, true);
  }
  return buf;
}

function keepAliveToneUrl() {
  return URL.createObjectURL(new Blob([keepAliveToneBytes()], { type: "audio/wav" }));
}

const ARTWORK = [
  { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
  { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
];

function hasMediaSession() {
  return safe(() => typeof navigator !== "undefined" && "mediaSession" in navigator, false);
}

/**
 * The shade's title: what this session is, in the section's language.
 * It rounds up exactly like the remaining line, so the two can never show a
 * session of 23 minutes with 24 minutes left in it.
 */
export function sessionTitleText(totalMin, isAr) {
  const mins = Math.max(1, Math.ceil(Number(totalMin) || 0));
  return isAr ? `جلسة ${mins} دقيقة` : `${mins} min session`;
}

/**
 * The shade's second line: what is left, to the second.
 *
 * It reads mm:ss (or h:mm:ss past an hour) so the line actually changes every
 * second — a minute-granular line looks frozen for fifty-nine seconds out of
 * sixty, which is the complaint that started this.
 */
export function sessionRemainingText(remainingMs, isAr) {
  const total = Math.max(0, Math.ceil((Number(remainingMs) || 0) / 1000));
  if (total <= 0) return isAr ? "على وشك الخلاص" : "almost done";
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  const pad = (n) => String(n).padStart(2, "0");
  const clock = h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
  return isAr ? `باقي ${clock}` : `${clock} left`;
}

/**
 * The counter's last frame: the session is at zero.
 *
 * sessionRemainingText() deliberately says "almost done" at zero because it
 * is the live line; this is the frame written once, at the end, so the number
 * he watched counts all the way down instead of disappearing at 0:01.
 */
export function sessionZeroText(isAr) {
  return isAr ? "باقي 0:00" : "0:00 left";
}

/**
 * End the countdown properly: write 00:00, hold it for a beat so it is
 * actually seen, then take the counter out of the shade.
 *
 * The finished notification is posted by the caller before this runs, so
 * holding the last frame never delays it. Exactly one notification is left
 * when the hold ends.
 */
export function finishSessionCountdown({ isAr = false, holdMs = 1500 } = {}) {
  const wasShowing = !!fallbackTimer;
  stopCountdownTicker();
  const gen = ++fallbackGen; // anything still in the air is now stale
  if (!wasShowing) {
    clearSessionNotification();
    return;
  }
  const title = sessionTitleText(session.totalMin, session.isAr);
  const body = sessionZeroText(session.isAr);
  const options = {
    body,
    tag: fallbackTag,
    renotify: false,
    silent: true,
    requireInteraction: true,
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
    data: { url: "/", kind: "session" },
  };
  const hold = Math.max(0, Number(holdMs) || 0);
  finalHoldUntil = Date.now() + hold;
  const closeAfter = (ms) => {
    safe(() =>
      setTimeout(() => {
        if (gen === fallbackGen) fallbackClose();
      }, ms)
    );
  };
  (async () => {
    await fallbackShow(title, options);
    if (gen !== fallbackGen) return; // a new session started meanwhile
    closeAfter(hold);
    // A late update can still land after the hold; one more close catches it.
    closeAfter(hold + 2000);
  })();
}

function setSessionMetadata({ title, artist }) {
  if (!hasMediaSession()) return;
  const Meta = safe(() => window.MediaMetadata, null);
  if (!Meta) return;
  safe(() => {
    navigator.mediaSession.metadata = new Meta({
      title: String(title || ""),
      artist: String(artist || ""),
      album: session.album,
      // Built once: this metadata object is rebuilt every second while a
      // session runs, and the artwork list never changes.
      artwork: ARTWORK,
    });
  });
}

function writeMetadata(remainingMs) {
  setSessionMetadata({
    title: sessionTitleText(session.totalMin, session.isAr),
    artist: sessionRemainingText(remainingMs, session.isAr),
  });
}

/**
 * The shade's buttons. Android draws play/pause for any playing session, and
 * its pause would stop the very element that keeps the page awake and the
 * alarm on time, so both buttons keep the keep-alive running: the session
 * itself is controlled on the page, not from the shade.
 */
function wireShadeButtons() {
  if (!hasMediaSession()) return;
  const ms = navigator.mediaSession;
  if (typeof ms.setActionHandler !== "function") return;
  const resume = () => {
    safe(() => {
      if (mediaEl && mediaEl.paused) {
        const p = mediaEl.play();
        if (p && typeof p.catch === "function") p.catch(() => {});
      }
      ms.playbackState = "playing";
    });
  };
  safe(() => ms.setActionHandler("play", resume));
  safe(() => ms.setActionHandler("pause", resume));
}

function clearShadeButtons() {
  if (!hasMediaSession()) return;
  const ms = navigator.mediaSession;
  if (typeof ms.setActionHandler !== "function") return;
  safe(() => ms.setActionHandler("play", null));
  safe(() => ms.setActionHandler("pause", null));
}

/**
 * Start the loop, and if the browser refuses to start audio yet — a blocked
 * autoplay policy, which some browsers apply even to a tap — take the first
 * chance it offers to start it. A refused play() is the difference between a
 * session in the shade and nothing at all, so it is never left alone.
 */
function playKeepAlive(el) {
  const attempt = () => {
    if (!mediaEl || mediaEl !== el) return true; // session moved on
    const p = safe(() => el.play(), null);
    if (!p || typeof p.catch !== "function") return true;
    p.then(() => decidePath(el)).catch(() => {
      decidePath(el);
      const retry = () => {
        if (!mediaEl || mediaEl !== el) {
          detach();
          return;
        }
        const again = safe(() => el.play(), null);
        if (again && typeof again.then === "function") {
          again.then(() => {
            stopCountdownNotification();
            decidePath(el);
          }).catch(() => {});
        }
        detach();
      };
      const detach = () => {
        ["pointerdown", "keydown", "touchend"].forEach((t) => document.removeEventListener(t, retry, true));
        document.removeEventListener("visibilitychange", retry, true);
      };
      ["pointerdown", "keydown", "touchend"].forEach((t) => document.addEventListener(t, retry, true));
      document.addEventListener("visibilitychange", retry, true);
    });
    return true;
  };
  safe(attempt);
}

/**
 * Start the keep-alive loop and the media session for a running section.
 * Called from the Start button, so the browser's autoplay rule is satisfied
 * by the tap that started the session.
 *
 * Order matters: the session is named and marked playing *before* the audio
 * starts, so Android has something to show the moment the stream goes live.
 */
export function startSessionMedia({ durationMs, isAr, album } = {}) {
  stopSessionMedia({ delayedCloses: false });
  const total = Math.max(1, Number(durationMs) || 0);
  session = {
    totalMin: Math.max(1, Math.round(total / 60000)),
    isAr: !!isAr,
    album: album || "Bacaloria",
    remainingMs: total,
  };
  lastShownMinute = null;
  if (hasMediaSession()) {
    safe(() => {
      navigator.mediaSession.playbackState = "playing";
    });
  }
  writeMetadata(total);
  wireShadeButtons();
  safe(() => {
    if (typeof document === "undefined") return;
    if (!mediaUrl) mediaUrl = keepAliveToneUrl();
    const el = document.createElement("audio");
    el.src = mediaUrl;
    el.loop = true;
    el.preload = "auto";
    el.volume = 1; // never muted: a silent stream earns no notification
    el.setAttribute("playsinline", "");
    el.setAttribute("aria-hidden", "true");
    el.style.display = "none";
    document.body.appendChild(el);
    mediaEl = el;
    playKeepAlive(el);
  });
  updateSessionMedia({ remainingMs: total, durationMs: total, force: true });
  // The countdown he actually sees. Started here, cleared by stopSessionMedia,
  // so it can never outlive the session. Without permission there is nothing to
  // show, and the state line says that rather than pretending.
  if (!startCountdownNotification() && notificationPermission() !== "granted") {
    setKeepAlive("blocked", "permission");
  }
}

/**
 * Decide which notification path this browser will actually take, and say so
 * in the state the timer shows. Called once at start and again on the first
 * gesture, because a browser can refuse audio until it has one.
 */
function decidePath(el) {
  if (keepAlive.mode === "countdown") return; // the visible path is running
  if (keepAlive.reason === "show_failed") return; // the countdown tried and failed
  if (hasMediaSession() && el && !el.paused) {
    setKeepAlive("media");
    return;
  }
  if (!hasMediaSession()) {
    setKeepAlive("blocked", "no_session");
  } else if (notificationPermission() !== "granted") {
    setKeepAlive("blocked", "permission");
  } else {
    setKeepAlive("blocked", "autoplay");
  }
  if (notificationPermission() === "granted" && !fallbackTimer) startFallback();
}

/**
 * Keep the shade's progress and its remaining line in step with the countdown.
 *
 * The line is rewritten on every tick, with the same title every time: the
 * media notification belongs to one session, so replacing its metadata
 * replaces the text rather than stacking a second notification. The title
 * carries the session's length, which does not change, so what he reads
 * ticking is only the second line and the position bar.
 */
export function updateSessionMedia({ remainingMs, durationMs, force } = {}) {
  if (!hasMediaSession()) return;
  const total = Math.max(1, Number(durationMs) || session.totalMin * 60000 || 1);
  const left = Math.max(0, Math.min(total, Number(remainingMs) || 0));
  session.remainingMs = left;
  const second = Math.ceil(left / 1000);
  if (!force && second === lastShownMinute) return;
  lastShownMinute = second;
  safe(() => {
    navigator.mediaSession.playbackState = "playing";
    if (typeof navigator.mediaSession.setPositionState === "function") {
      navigator.mediaSession.setPositionState({
        duration: total / 1000,
        position: (total - left) / 1000,
        playbackRate: 1,
      });
    }
  });
  writeMetadata(left);
}

/**
 * Stop the session's media and its counter.
 *
 * A completed session passes holdFinalFrameMs so the counter can show 00:00
 * for a beat before it goes; every other caller (reset, pause, close) clears
 * it at once.
 */
export function stopSessionMedia({ holdFinalFrameMs = 0, isAr = false, delayedCloses = true } = {}) {
  if (holdFinalFrameMs > 0) finishSessionCountdown({ isAr, holdMs: holdFinalFrameMs });
  else if (delayedCloses) stopCountdownNotification();
  else {
    // Starting the next session: clear what is there now, and leave no timer
    // behind that would close the counter it is about to create.
    stopCountdownTicker();
    clearSessionNotificationNow();
  }
  setKeepAlive("off");
  clearShadeButtons();
  if (mediaEl) {
    safe(() => {
      mediaEl.pause();
      mediaEl.remove();
    });
    mediaEl = null;
  }
  if (hasMediaSession()) {
    safe(() => {
      navigator.mediaSession.playbackState = "none";
      navigator.mediaSession.metadata = null;
    });
  }
  lastShownMinute = null;
  releaseScreenWakeLock();
}

export function isMediaHeld() {
  return !!mediaEl;
}

// ─── Screen wake lock ───────────────────────────────────────────────────────

function hasWakeLock() {
  return safe(() => typeof navigator !== "undefined" && "wakeLock" in navigator && !!navigator.wakeLock, false);
}

export function wakeLockSupported() {
  return hasWakeLock();
}

export function isWakeLockHeld() {
  return !!wakeLock;
}

/**
 * Hold the screen on while a session runs. The browser releases the lock
 * whenever the page is hidden, so the caller re-requests it when the page
 * comes back; `wakeLockWanted` remembers that the user asked for it.
 */
export async function requestScreenWakeLock() {
  wakeLockWanted = true;
  if (!hasWakeLock() || wakeLock) return isWakeLockHeld();
  const sentinel = await safe(async () => navigator.wakeLock.request("screen"), null);
  if (!sentinel) return false;
  wakeLock = sentinel;
  safe(() => {
    sentinel.addEventListener("release", () => {
      if (wakeLock === sentinel) wakeLock = null;
    });
  });
  return true;
}

export function releaseScreenWakeLock() {
  wakeLockWanted = false;
  const held = wakeLock;
  wakeLock = null;
  if (held) safe(() => held.release());
}

/** Called when the page becomes visible again: the OS dropped the lock while hidden. */
export function reacquireScreenWakeLockIfWanted() {
  if (!wakeLockWanted || wakeLock) return Promise.resolve(isWakeLockHeld());
  return requestScreenWakeLock();
}

// ─── Completion notification ────────────────────────────────────────────────

export function notificationsSupported() {
  return safe(() => typeof Notification !== "undefined", false);
}

export function notificationPermission() {
  return safe(() => (typeof Notification === "undefined" ? "unsupported" : Notification.permission), "unsupported");
}

/**
 * Ask for notification permission. Only ever called from a tap (Start), never
 * on load: a permission prompt nobody asked for is a prompt everybody denies.
 */
export async function askNotificationPermission() {
  if (!notificationsSupported()) return "unsupported";
  const current = notificationPermission();
  if (current !== "default") return current;
  const result = await safe(async () => Notification.requestPermission(), "denied");
  return result || "denied";
}

/**
 * Tell him the session finished, even when the page is in the background.
 *
 * On Android Chrome a page-created `new Notification()` throws; the only path
 * that works there is the service worker's showNotification. showAppNotification
 * owns that rule and this is a caller of it.
 */
export async function notifySessionComplete({ minutes, sessionMinutes, isAr } = {}) {
  if (!notificationsSupported() || notificationPermission() !== "granted") return false;
  const mins = Math.max(1, Math.round(Number(minutes) || 0));
  const total = Math.max(mins, Math.round(Number(sessionMinutes) || mins));
  const title = isAr ? `خلصت جلسة ${total} دقيقة` : `${total} min session done`;
  const body = isAr ? `اتسجل ${mins} دقيقة في يومك` : `${mins} min credited to today`;
  const options = {
    body,
    tag: "bacaloria-timer-done",
    renotify: true,
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
    data: { url: "/" },
  };
  // One rule for raising a notification from the page, shared with the
  // reminders, so no surface can drift back to the page form that throws on
  // Android.
  return showAppNotification(title, options);
}
