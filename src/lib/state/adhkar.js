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

/**
 * The dhikr the tasbih offers, with the count each one is said in.
 *
 * 33 for the three short tasbihat after the prayer, 100 for the rest, which is
 * how they are said with a misbaha. The count is per dhikr, not one shared
 * number, and the screen shows it.
 */
export const TASBIH_PHRASES = [
  { id: "subhanallah", ar: "سبحان الله", en: "Subhan Allah", target: 33 },
  { id: "alhamdulillah", ar: "الحمد لله", en: "Alhamdulillah", target: 33 },
  { id: "allahuakbar", ar: "الله أكبر", en: "Allahu Akbar", target: 33 },
  { id: "tahlil", ar: "لا إله إلا الله", en: "La ilaha illa Allah", target: 100 },
  { id: "istighfar", ar: "أستغفر الله", en: "Astaghfirullah", target: 100 },
  { id: "hawqala", ar: "لا حول ولا قوة إلا بالله", en: "La hawla wa la quwwata illa billah", target: 100 },
  { id: "bihamdih", ar: "سبحان الله وبحمده", en: "Subhan Allah wa bihamdih", target: 100 },
  { id: "azim", ar: "سبحان الله العظيم", en: "Subhan Allah al-Azim", target: 100 },
];

export function tasbihPhrase(id) {
  return TASBIH_PHRASES.find((p) => p.id === id) || TASBIH_PHRASES[0];
}

const floor0 = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Math.floor(Number(v))) : 0);

/**
 * The tasbih as it is stored: the dhikr, its target, the count inside the
 * current round, which round that is, and the total said so far.
 *
 * The total is the number that must never be lost: reaching the target starts
 * a new round from zero and the round number goes up, but the total keeps
 * climbing.
 *
 * The first version of this store kept only { count, target }, with count as
 * the running total. A stored value in that shape is turned into the new one
 * here, so nobody loses a count on the update.
 */
export function migrateTasbih(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const phrase = tasbihPhrase(src.phrase).id;
  const target = Number.isFinite(Number(src.target))
    ? Math.max(0, Math.floor(Number(src.target)))
    : tasbihPhrase(phrase).target;
  const hasNewShape = src.total != null || src.round != null;
  if (hasNewShape) {
    return {
      phrase,
      target,
      count: floor0(src.count),
      round: Math.max(1, floor0(src.round) || 1),
      total: floor0(src.total),
    };
  }
  const total = floor0(src.count);
  if (target <= 0) return { phrase, target, count: total, round: 1, total };
  return {
    phrase,
    target,
    count: total % target,
    round: Math.floor(total / target) + 1,
    total,
  };
}

/** Free tasbih: { phrase, target, count, round, total }. */
export function loadTasbih() {
  return migrateTasbih(readJson(TASBIH_KEY, null));
}

export function saveTasbih(state) {
  const next = migrateTasbih(state);
  writeJson(TASBIH_KEY, { ...next, at: Date.now() });
  return next;
}

/**
 * One tap on the string.
 *
 * The tap that reaches the target finishes the round: the count goes back to
 * zero, the round number goes up by one, and the total counts that tap like
 * every other. Nothing else about the total changes, ever.
 */
export function bumpTasbih(state) {
  const cur = migrateTasbih(state);
  const total = cur.total + 1;
  const next = cur.count + 1;
  if (cur.target > 0 && next >= cur.target) {
    return { ...cur, count: 0, round: cur.round + 1, total };
  }
  return { ...cur, count: next, total };
}

/** Choosing another dhikr starts its own count; the total said so far stays. */
export function chooseTasbihPhrase(state, phraseId) {
  const cur = migrateTasbih(state);
  const phrase = tasbihPhrase(phraseId);
  if (phrase.id === cur.phrase) return cur;
  return { ...cur, phrase: phrase.id, target: phrase.target, count: 0, round: 1 };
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
  if (id) writeLocal(GROUP_KEY, id, { label: "adhkar" });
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
  return writeLocal(SIZE_KEY, String(size), { label: "adhkar" });
}
