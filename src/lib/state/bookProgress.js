/**
 * Progress for the book's words, kept apart from his own.
 *
 * A book word is studied the same way a personal word is — the same card, the
 * same Study button — but its state lives here, keyed by unit, lesson and word,
 * so nothing of the book ever enters his personal studied list, his counts or
 * his SRS. Scope is the whole point of this file: if he ever wants the book's
 * words inside his personal list, that is a change here and nowhere else.
 */
const KEY = "twoTongues.bookProgress.v1";

export function bookWordKey({ unit, branch, slot, word }) {
  return `u${unit}:${branch}:${slot}:${String(word || "").trim().toLowerCase()}`;
}

export function loadBookProgress() {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (_) {
    return {};
  }
}

function save(all) {
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch (_) {}
}

export function isBookWordStudied(key, all = loadBookProgress()) {
  return Boolean(all[key] && all[key].studied);
}

export function isBookWordFavorite(key, all = loadBookProgress()) {
  return Boolean(all[key] && all[key].favorite);
}

export function toggleBookWordStudied(key) {
  const all = loadBookProgress();
  const cur = all[key] || {};
  all[key] = { ...cur, studied: !cur.studied, studiedAt: Date.now() };
  save(all);
  notify();
  return all;
}

export function toggleBookWordFavorite(key) {
  const all = loadBookProgress();
  const cur = all[key] || {};
  all[key] = { ...cur, favorite: !cur.favorite };
  save(all);
  notify();
  return all;
}

const EVENT = "book-progress-changed";

function notify() {
  try {
    window.dispatchEvent(new CustomEvent(EVENT));
  } catch (_) {}
}

export function subscribeBookProgress(fn) {
  window.addEventListener(EVENT, fn);
  return () => window.removeEventListener(EVENT, fn);
}
