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

let mediaEl = null;
let mediaUrl = null;
let wakeLock = null;
let wakeLockWanted = false;

/** What the shade is describing: the session's length, its language, its name. */
let session = { totalMin: 0, isAr: false, album: "Bacaloria" };
/** The minute the metadata was last written for, so we write it once a minute. */
let lastShownMinute = null;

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

/** The shade's second line: what is left, to the minute. */
export function sessionRemainingText(remainingMs, isAr) {
  const mins = Math.max(0, Math.ceil(Math.max(0, Number(remainingMs) || 0) / 60000));
  if (mins <= 0) return isAr ? "على وشك الخلاص" : "almost done";
  return isAr ? `باقي ${mins} دقيقة` : `${mins} min left`;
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
      artwork: [
        { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
        { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      ],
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
    p.catch(() => {
      const retry = () => {
        if (!mediaEl || mediaEl !== el) {
          detach();
          return;
        }
        const again = safe(() => el.play(), null);
        if (again && typeof again.catch === "function") again.catch(() => {});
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
  stopSessionMedia();
  const total = Math.max(1, Number(durationMs) || 0);
  session = {
    totalMin: Math.max(1, Math.round(total / 60000)),
    isAr: !!isAr,
    album: album || "Bacaloria",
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
}

/**
 * Keep the shade's progress in step with the countdown.
 *
 * The position bar is handed to the OS once and it advances by itself, so this
 * only has to correct it — and to rewrite the "12 min left" line, which the OS
 * will not refresh faster than a minute anyway. Writing both every second
 * would put a frozen-looking number in front of him and burn battery for it.
 */
export function updateSessionMedia({ remainingMs, durationMs, force } = {}) {
  if (!hasMediaSession()) return;
  const total = Math.max(1, Number(durationMs) || session.totalMin * 60000 || 1);
  const left = Math.max(0, Math.min(total, Number(remainingMs) || 0));
  const minute = Math.ceil(left / 60000);
  if (!force && minute === lastShownMinute) return;
  lastShownMinute = minute;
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

export function stopSessionMedia() {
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
 * that works there is the service worker's showNotification, so that is tried
 * first and the page form is kept as the fallback for desktop browsers without
 * an active worker.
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
  const viaWorker = await safe(async () => {
    if (typeof navigator === "undefined" || !navigator.serviceWorker) return false;
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg || typeof reg.showNotification !== "function") return false;
    await reg.showNotification(title, options);
    return true;
  }, false);
  if (viaWorker) return true;
  return safe(() => {
    new Notification(title, options);
    return true;
  }, false);
}
