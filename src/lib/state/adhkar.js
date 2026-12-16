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

/** The calendar day a count belongs to. Padded and 1-based: 2026-12-17. */
export function adhkarDayKey(ms = Date.now()) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const KEEP_DAYS = 7;

function cleanCounts(map) {
  const out = {};
  for (const [id, n] of Object.entries(map && typeof map === "object" ? map : {})) {
    const num = Number(n);
    if (Number.isFinite(num) && num > 0) out[id] = Math.floor(num);
  }
  return out;
}

/**
 * The stored shape is { days: { "2026-12-17": { [itemId]: count } } }.
 *
 * It used to be one flat { [itemId]: count } with no day attached, which meant
 * a dhikr said yesterday still read as complete this morning: the screen
 * claimed today's adhkar were done when they were not. A stored flat map is
 * read as today's, so nobody loses what is on the device right now.
 */
function readStore(now = Date.now()) {
  const raw = readJson(PROGRESS_KEY, {});
  if (!raw || typeof raw !== "object") return { days: {} };
  if (raw.days && typeof raw.days === "object") {
    const days = {};
    for (const [k, v] of Object.entries(raw.days)) days[k] = cleanCounts(v);
    return { days };
  }
  const flat = cleanCounts(raw);
  return { days: Object.keys(flat).length ? { [adhkarDayKey(now)]: flat } : {} };
}

function writeStore(store, now = Date.now()) {
  const keys = Object.keys(store.days || {}).sort();
  const keep = keys.slice(-KEEP_DAYS);
  const days = {};
  for (const k of keep) days[k] = store.days[k];
  writeJson(PROGRESS_KEY, { days, day: adhkarDayKey(now) });
}

/** { [itemId]: count } for today — only items counted today appear here. */
export function loadAdhkarProgress(now = Date.now()) {
  const store = readStore(now);
  return cleanCounts(store.days[adhkarDayKey(now)] || {});
}

export function saveAdhkarProgress(progress, now = Date.now()) {
  const store = readStore(now);
  store.days[adhkarDayKey(now)] = cleanCounts(progress || {});
  writeStore(store, now);
}

/** How many of the last week's days had anything counted, newest last. */
export function adhkarWeek(now = Date.now()) {
  const store = readStore(now);
  const out = [];
  const base = new Date(now);
  for (let i = 6; i >= 0; i--) {
    const d = new Date(base);
    d.setDate(base.getDate() - i);
    const key = adhkarDayKey(d.getTime());
    const counts = store.days[key] || {};
    const total = Object.values(counts).reduce((a, b) => a + (Number(b) || 0), 0);
    out.push({ key, dow: d.getDay(), items: Object.keys(counts).length, total });
  }
  return out;
}

/**
 * One tap on a dhikr. Stops at the dhikr's own count so the badge always
 * matches what the source asks for (a 3x dhikr cannot show 4/3).
 */
export function bumpAdhkarItem(progress, id, target, now = Date.now()) {
  const next = { ...(progress || {}) };
  const max = Math.max(1, Number(target) || 1);
  const current = Number(next[id]) || 0;
  if (current >= max) return next;
  next[id] = current + 1;
  saveAdhkarProgress(next, now);
  return next;
}

export function resetAdhkarItem(progress, id, now = Date.now()) {
  const next = { ...(progress || {}) };
  delete next[id];
  saveAdhkarProgress(next, now);
  return next;
}

export function resetAdhkarItems(progress, ids, now = Date.now()) {
  const next = { ...(progress || {}) };
  for (const id of ids || []) delete next[id];
  saveAdhkarProgress(next, now);
  return next;
}

export function resetAllAdhkar(progress, now = Date.now()) {
  void progress;
  saveAdhkarProgress({}, now);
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
