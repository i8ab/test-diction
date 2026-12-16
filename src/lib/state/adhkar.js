/**
 * Adhkar progress + tasbih counter.
 *
 * Everything lives in localStorage and nothing here touches the network, so
 * the Adhkar tab keeps working with no connection: the counts are already on
 * the device and the screen is a lazy chunk the service worker caches.
 *
 * Two separate stores:
 *   - twoTongues.adhkarProgress : how many times each dhikr has been said
 *   - twoTongues.adhkarTasbih   : the free-standing counter (count + target)
 *
 * Counts are only ever cleared through the explicit reset functions — leaving
 * the screen, closing the tab or reloading the app must not lose them.
 */

import { writeLocal } from "./localWrite";

const PROGRESS_KEY = "twoTongues.adhkarProgress";
const TASBIH_KEY = "twoTongues.adhkarTasbih";
const GROUP_KEY = "twoTongues.adhkarGroup";
const SIZE_KEY = "twoTongues.adhkarTextSize";

/** Text sizes the reader can cycle through (px). */
export const ADHKAR_TEXT_SIZES = [18, 21, 24];

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : fallback;
  } catch (_) {
    return fallback;
  }
}

function writeJson(key, value) {
  // Through the shared helper, so a device that refuses the write says so
  // instead of losing the count silently.
  return writeLocal(key, value, { label: "adhkar" });
}

/** { [itemId]: count } — only items that have been counted appear here. */
export function loadAdhkarProgress() {
  const raw = readJson(PROGRESS_KEY, {});
  const out = {};
  for (const [id, n] of Object.entries(raw)) {
    const num = Number(n);
    if (Number.isFinite(num) && num > 0) out[id] = Math.floor(num);
  }
  return out;
}

export function saveAdhkarProgress(progress) {
  writeJson(PROGRESS_KEY, progress || {});
}

/**
 * One tap on a dhikr. Stops at the dhikr's own count so the badge always
 * matches what the source asks for (a 3x dhikr cannot show 4/3).
 */
export function bumpAdhkarItem(progress, id, target) {
  const next = { ...(progress || {}) };
  const max = Math.max(1, Number(target) || 1);
  const current = Number(next[id]) || 0;
  if (current >= max) return next;
  next[id] = current + 1;
  saveAdhkarProgress(next);
  return next;
}

export function resetAdhkarItem(progress, id) {
  const next = { ...(progress || {}) };
  delete next[id];
  saveAdhkarProgress(next);
  return next;
}

export function resetAdhkarItems(progress, ids) {
  const next = { ...(progress || {}) };
  for (const id of ids || []) delete next[id];
  saveAdhkarProgress(next);
  return next;
}

export function resetAllAdhkar(progress) {
  void progress;
  saveAdhkarProgress({});
  return {};
}

/** Free tasbih: { count, target }. target 0 means "no target". */
export function loadTasbih() {
  const raw = readJson(TASBIH_KEY, null);
  const count = raw && Number.isFinite(Number(raw.count)) ? Math.max(0, Math.floor(Number(raw.count))) : 0;
  const target = raw && Number.isFinite(Number(raw.target)) ? Math.max(0, Math.floor(Number(raw.target))) : 33;
  return { count, target };
}

export function saveTasbih(state) {
  const count = Math.max(0, Math.floor(Number(state?.count) || 0));
  const target = Math.max(0, Math.floor(Number(state?.target) || 0));
  writeJson(TASBIH_KEY, { count, target, at: Date.now() });
  return { count, target };
}

export function loadAdhkarGroup(fallback) {
  try {
    const raw = localStorage.getItem(GROUP_KEY);
    return raw || fallback;
  } catch (_) {
    return fallback;
  }
}

export function saveAdhkarGroup(id) {
  try {
    if (id) localStorage.setItem(GROUP_KEY, id);
  } catch (_) {}
}

export function loadAdhkarTextSize() {
  try {
    const n = Number(localStorage.getItem(SIZE_KEY));
    return ADHKAR_TEXT_SIZES.includes(n) ? n : 21;
  } catch (_) {
    return 21;
  }
}

export function saveAdhkarTextSize(size) {
  try {
    localStorage.setItem(SIZE_KEY, String(size));
  } catch (_) {}
}
