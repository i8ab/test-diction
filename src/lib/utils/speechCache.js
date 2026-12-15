// What the browser actually kept of the on-device speech model.
//
// @huggingface/transformers stores every model file it downloads in one Cache
// Storage bucket named "transformers-cache", keyed by the full remote URL
// (https://huggingface.co/Xenova/whisper-tiny/resolve/main/<file>). That
// bucket outlives the page. The app used to track readiness in memory only,
// so after a refresh the bytes were still on the device while the UI asked for
// the same "one-time" 43 MB download again — which reads as "it forgot my
// download" and, on a phone, as "is it spending my data again?".
//
// This module answers one question without touching the network: are the
// model files on this device right now? Everything here is best effort and
// never throws. A browser without Cache Storage (private windows, some
// embedded webviews) reports nothing cached, which puts the UI back to asking
// before a download — the same behaviour as before this module existed.

/** The bucket transformers.js writes model files into. */
export const WHISPER_CACHE_NAME = "transformers-cache";

/** Marker every whisper-tiny cache key carries, so another model's file can't count. */
export const WHISPER_MODEL_MARKER = "whisper-tiny";

/**
 * The files the q8 build pulls, with the sizes the prompt quotes.
 * Sizes are for copy only; nothing here reads the file bodies.
 */
export const WHISPER_CACHE_PARTS = [
  { id: "encoder", file: "encoder_model_quantized.onnx", mb: 10.1 },
  { id: "decoder", file: "decoder_model_merged_quantized.onnx", mb: 30.7 },
  { id: "tokenizer", file: "tokenizer.json", mb: 2.5 },
];

const PART_BY_FILE = new Map(WHISPER_CACHE_PARTS.map((p) => [p.file, p]));
// Headline size for copy, kept at the whole number the prompt has always
// quoted ("about 43 MB"); the per-part sizes above stay exact.
export const WHISPER_CACHE_TOTAL_MB = Math.round(
  WHISPER_CACHE_PARTS.reduce((sum, p) => sum + p.mb, 0)
);

function fileNameOf(key) {
  const s = String(key || "").split(/[?#]/)[0];
  const slash = s.lastIndexOf("/");
  return slash === -1 ? s : s.slice(slash + 1);
}

/**
 * Which model part a Cache Storage key holds, or null.
 * Keys are normally full remote URLs; a bare file name is accepted too so a
 * differently-configured cache backend still counts.
 *
 * @param {string} key
 * @returns {string|null} part id
 */
export function whisperCachePartFor(key) {
  const raw = String(key || "");
  if (!raw) return null;
  const name = fileNameOf(raw);
  const part = PART_BY_FILE.get(name);
  if (!part) return null;
  const lower = raw.toLowerCase();
  if (lower.includes(WHISPER_MODEL_MARKER)) return part.id;
  // A bare file name (no path) can only come from this app's own cache.
  return raw.includes("/") ? null : part.id;
}

function cacheStore(cachesRef) {
  if (cachesRef) return cachesRef;
  try {
    return typeof caches !== "undefined" ? caches : null;
  } catch (_) {
    return null;
  }
}

function emptyProbe(cacheName, supported = false) {
  return {
    supported,
    cacheName,
    complete: false,
    present: [],
    missing: WHISPER_CACHE_PARTS.map((p) => p.id),
    cachedMb: 0,
    missingMb: WHISPER_CACHE_TOTAL_MB,
  };
}

/**
 * Read the model cache. No network, no body reads: only which files are there.
 *
 * @param {{cachesRef?: any, cacheName?: string}} [options]
 * @returns {Promise<{supported: boolean, cacheName: string, complete: boolean,
 *   present: string[], missing: string[], cachedMb: number, missingMb: number}>}
 */
export async function probeWhisperCache(options = {}) {
  const cacheName = options.cacheName || WHISPER_CACHE_NAME;
  const store = cacheStore(options.cachesRef);
  if (!store || typeof store.open !== "function") return emptyProbe(cacheName, false);

  let cache;
  try {
    // Private windows and embedded webviews can expose CacheStorage and still
    // refuse to open a bucket. That is "nothing cached", not an error.
    cache = await store.open(cacheName);
  } catch (_) {
    return emptyProbe(cacheName, false);
  }
  if (!cache || typeof cache.keys !== "function") return emptyProbe(cacheName, true);

  let keys;
  try {
    keys = await cache.keys();
  } catch (_) {
    return emptyProbe(cacheName, true);
  }

  const found = new Set();
  for (const entry of Array.isArray(keys) ? keys : []) {
    const key = typeof entry === "string" ? entry : entry && entry.url;
    const part = whisperCachePartFor(key);
    if (part) found.add(part);
  }

  const present = WHISPER_CACHE_PARTS.filter((p) => found.has(p.id));
  const missing = WHISPER_CACHE_PARTS.filter((p) => !found.has(p.id));
  const cachedMb = Math.round(present.reduce((sum, p) => sum + p.mb, 0) * 10) / 10;
  const missingMb = Math.round(missing.reduce((sum, p) => sum + p.mb, 0) * 10) / 10;

  return {
    supported: true,
    cacheName,
    complete: missing.length === 0,
    present: present.map((p) => p.id),
    missing: missing.map((p) => p.id),
    cachedMb,
    missingMb,
  };
}

/**
 * Should practice start straight away, or ask before spending data?
 *
 * "run"  → the model is loaded, or already on the device, or the person
 *          already answered for this session. Loading from cache costs no
 *          data, so there is nothing to ask about.
 * "ask"  → real bytes are still needed; the prompt says how many.
 *
 * Pure function so the decision is testable without a browser.
 *
 * @param {{ready?: boolean, declined?: boolean, unavailable?: boolean, cache?: any}} state
 */
export function whisperModelGate(state = {}) {
  const cache = state.cache || null;
  const supported = !!(cache && cache.supported);
  const complete = !!(cache && cache.complete);
  const cachedMb = Number(cache && cache.cachedMb) || 0;
  const missingMb = supported && cache && cache.missingMb != null
    ? Number(cache.missingMb) || 0
    : WHISPER_CACHE_TOTAL_MB;

  if (state.ready) return { action: "run", reason: "ready", cachedMb, missingMb };
  if (state.declined) return { action: "run", reason: "declined", cachedMb, missingMb };
  if (state.unavailable) {
    // A failed load is worth one more ask only when the bytes are already on
    // the device and the saved copy may be what failed.
    return complete
      ? { action: "ask", reason: "repair", cachedMb, missingMb: 0 }
      : { action: "run", reason: "unavailable", cachedMb, missingMb };
  }
  if (complete) return { action: "run", reason: "cached", cachedMb, missingMb: 0 };
  if (cachedMb > 0) return { action: "ask", reason: "partial", cachedMb, missingMb };
  return {
    action: "ask",
    reason: supported ? "uncached" : "no-cache",
    cachedMb,
    missingMb,
  };
}

/** One decimal place, without a trailing ".0". */
export function formatMb(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return "0";
  return String(Math.round(n * 10) / 10);
}
