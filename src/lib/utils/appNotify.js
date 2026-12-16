/**
 * One way to raise a notification from the page.
 *
 * On Android Chrome `new Notification()` throws: a notification has to come
 * from the service worker or it does not exist. Every caller that builds its
 * own Notification therefore has two paths, and the worker one has to come
 * first. This is that rule in one place, so a reminder cannot quietly go
 * silent again by being written the old way.
 */

function safe(fn, fallback) {
  try {
    return fn();
  } catch (_) {
    return fallback;
  }
}

export function notificationAllowed() {
  return safe(() => typeof Notification !== "undefined" && Notification.permission === "granted", false);
}

/**
 * Show a notification, through the service worker when there is one and
 * through the page only where the page form still works.
 * Resolves true when something was actually shown.
 */
export async function showAppNotification(title, options = {}) {
  if (!notificationAllowed()) return false;
  const viaWorker = await safe(async () => {
    if (typeof navigator === "undefined" || !navigator.serviceWorker) return false;
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg || typeof reg.showNotification !== "function") return false;
    await reg.showNotification(String(title || ""), options);
    return true;
  }, false);
  if (viaWorker) return true;
  return safe(() => {
    // eslint-disable-next-line no-new
    new Notification(String(title || ""), options);
    return true;
  }, false);
}
