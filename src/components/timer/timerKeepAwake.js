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
 * session holds a silent looping audio element. That same element carries a
 * MediaSession, which on Android puts the session in the notification shade
 * with its remaining time — the closest a web page gets to a normal timer.
 *
 * Everything here is best effort and every entry point is safe to call when
 * the browser has none of it. Nothing in this file is allowed to throw into
 * the timer.
 */

let mediaEl = null;
let mediaUrl = null;
let wakeLock = null;
let wakeLockWanted = false;

function safe(fn, fallback) {
  try {
    return fn();
  } catch (_) {
    return fallback;
  }
}

/** One second of 8 kHz 8-bit silence, built at runtime instead of shipping a file. */
function silentWavUrl() {
  const sampleRate = 8000;
  const n = sampleRate;
  const buf = new ArrayBuffer(44 + n);
  const v = new DataView(buf);
  const put = (offset, text) => {
    for (let i = 0; i < text.length; i++) v.setUint8(offset + i, text.charCodeAt(i));
  };
  put(0, "RIFF");
  v.setUint32(4, 36 + n, true);
  put(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate, true);
  v.setUint16(32, 1, true);
  v.setUint16(34, 8, true);
  put(36, "data");
  v.setUint32(40, n, true);
  for (let i = 0; i < n; i++) v.setUint8(44 + i, 128); // 8-bit silence
  return URL.createObjectURL(new Blob([buf], { type: "audio/wav" }));
}

function hasMediaSession() {
  return safe(() => typeof navigator !== "undefined" && "mediaSession" in navigator, false);
}

function setSessionMetadata({ title, artist }) {
  if (!hasMediaSession()) return;
  const Meta = safe(() => window.MediaMetadata, null);
  if (!Meta) return;
  safe(() => {
    navigator.mediaSession.metadata = new Meta({
      title: String(title || ""),
      artist: String(artist || ""),
      album: "Bacaloria",
      artwork: [
        { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
        { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      ],
    });
  });
}

/**
 * Start the silent loop and the media session for a running section.
 * Called from the Start button, so the browser's autoplay rule is satisfied
 * by the tap that started the session.
 */
export function startSessionMedia({ title, subtitle, durationMs } = {}) {
  stopSessionMedia();
  safe(() => {
    if (typeof document === "undefined") return;
    if (!mediaUrl) mediaUrl = silentWavUrl();
    const el = document.createElement("audio");
    el.src = mediaUrl;
    el.loop = true;
    el.preload = "auto";
    el.setAttribute("playsinline", "");
    el.setAttribute("aria-hidden", "true");
    el.style.display = "none";
    document.body.appendChild(el);
    mediaEl = el;
    const p = el.play();
    if (p && typeof p.catch === "function") p.catch(() => {});
  });
  setSessionMetadata({ title, artist: subtitle });
  updateSessionMedia({ remainingMs: durationMs, durationMs });
}

/** Keep the notification shade's progress in step with the countdown. */
export function updateSessionMedia({ remainingMs, durationMs } = {}) {
  if (!hasMediaSession()) return;
  const total = Math.max(1, Number(durationMs) || 0);
  const left = Math.max(0, Math.min(total, Number(remainingMs) || 0));
  safe(() => {
    navigator.mediaSession.playbackState = "playing";
    if (typeof navigator.mediaSession.setPositionState !== "function") return;
    navigator.mediaSession.setPositionState({
      duration: total / 1000,
      position: (total - left) / 1000,
      playbackRate: 1,
    });
  });
}

export function stopSessionMedia() {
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
