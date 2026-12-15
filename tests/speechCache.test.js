import { describe, it, expect, vi } from "vitest";
import {
  WHISPER_CACHE_NAME,
  WHISPER_CACHE_PARTS,
  WHISPER_CACHE_TOTAL_MB,
  whisperCachePartFor,
  probeWhisperCache,
  whisperModelGate,
  formatMb,
} from "../src/lib/utils/speechCache.js";

// Synthetic Cache Storage. transformers.js stores each model file under its
// full remote URL, so the fixtures use the same key shape with tiny bodies —
// nothing here touches the network or a real 43 MB model.
const HF_BASE = "https://huggingface.co/Xenova/whisper-tiny/resolve/main/";
const ENCODER = `${HF_BASE}encoder_model_quantized.onnx`;
const DECODER = `${HF_BASE}decoder_model_merged_quantized.onnx`;
const TOKENIZER = `${HF_BASE}tokenizer.json`;

function makeCache(seed = {}) {
  const store = new Map(Object.entries(seed));
  return {
    store,
    async keys() {
      return [...store.keys()].map((url) => ({ url }));
    },
    async match(key) {
      const url = typeof key === "string" ? key : key && key.url;
      if (!store.has(url)) return undefined;
      return new Response("x");
    },
    async put(key, value) {
      store.set(typeof key === "string" ? key : key.url, value);
    },
    async delete(key) {
      return store.delete(typeof key === "string" ? key : key.url);
    },
  };
}

function makeCaches(buckets = {}, { openThrows = false } = {}) {
  const open = vi.fn(async (name) => {
    if (openThrows) throw new DOMException("denied", "SecurityError");
    return buckets[name] || (buckets[name] = makeCache());
  });
  return { open, keys: async () => Object.keys(buckets) };
}

const fullCache = () => makeCache({ [ENCODER]: 1, [DECODER]: 1, [TOKENIZER]: 1 });

describe("speech model cache probe", () => {
  it("maps a model file key to its part and ignores everything else", () => {
    expect(whisperCachePartFor(ENCODER)).toBe("encoder");
    expect(whisperCachePartFor(DECODER)).toBe("decoder");
    expect(whisperCachePartFor(TOKENIZER)).toBe("tokenizer");
    // Another model's file with a colliding name must not count.
    expect(
      whisperCachePartFor("https://huggingface.co/Xenova/distilbert/resolve/main/tokenizer.json")
    ).toBeNull();
    // App shell entries, push meta flags, junk.
    expect(whisperCachePartFor("/index.html")).toBeNull();
    expect(whisperCachePartFor("/__push_account_meta")).toBeNull();
    expect(whisperCachePartFor("")).toBeNull();
    expect(whisperCachePartFor(null)).toBeNull();
    // A bare file name can only come from our own bucket.
    expect(whisperCachePartFor("encoder_model_quantized.onnx")).toBe("encoder");
  });

  it("reports a complete model without reading any body", async () => {
    const cache = fullCache();
    const matchSpy = vi.spyOn(cache, "match");
    const cachesRef = makeCaches({ [WHISPER_CACHE_NAME]: cache });

    const probe = await probeWhisperCache({ cachesRef });

    expect(probe.supported).toBe(true);
    expect(probe.complete).toBe(true);
    expect(probe.present).toEqual(["encoder", "decoder", "tokenizer"]);
    expect(probe.missing).toEqual([]);
    expect(probe.cachedMb).toBe(43.3);
    expect(probe.missingMb).toBe(0);
    expect(matchSpy).not.toHaveBeenCalled();
    expect(cachesRef.open).toHaveBeenCalledWith(WHISPER_CACHE_NAME);
  });

  it("reports a partly downloaded model with the size still missing", async () => {
    const cachesRef = makeCaches({
      [WHISPER_CACHE_NAME]: makeCache({ [ENCODER]: 1, [DECODER]: 1 }),
    });

    const probe = await probeWhisperCache({ cachesRef });

    expect(probe.supported).toBe(true);
    expect(probe.complete).toBe(false);
    expect(probe.missing).toEqual(["tokenizer"]);
    expect(probe.cachedMb).toBe(40.8);
    expect(probe.missingMb).toBe(2.5);
  });

  it("treats an empty bucket as nothing cached", async () => {
    const probe = await probeWhisperCache({ cachesRef: makeCaches({}) });
    expect(probe.supported).toBe(true);
    expect(probe.complete).toBe(false);
    expect(probe.present).toEqual([]);
    expect(probe.missingMb).toBe(43.3);
  });

  it("survives a browser that refuses to open Cache Storage (private window)", async () => {
    const probe = await probeWhisperCache({ cachesRef: makeCaches({}, { openThrows: true }) });
    expect(probe.supported).toBe(false);
    expect(probe.complete).toBe(false);
  });

  it("survives a missing Cache Storage API and a throwing keys()", async () => {
    expect(await probeWhisperCache({ cachesRef: null })).toMatchObject({ supported: false });

    const cachesRef = {
      open: async () => ({
        keys: async () => {
          throw new Error("boom");
        },
      }),
    };
    expect(await probeWhisperCache({ cachesRef })).toMatchObject({
      supported: true,
      complete: false,
    });
  });

  it("quotes the model size in whole parts", () => {
    expect(WHISPER_CACHE_PARTS).toHaveLength(3);
    expect(WHISPER_CACHE_TOTAL_MB).toBe(43);
    expect(formatMb(2.5)).toBe("2.5");
    expect(formatMb(40.8)).toBe("40.8");
    expect(formatMb(0)).toBe("0");
    expect(formatMb(NaN)).toBe("0");
  });
});

describe("practice gate", () => {
  const complete = { supported: true, complete: true, cachedMb: 43, missingMb: 0 };
  const partial = { supported: true, complete: false, cachedMb: 40.8, missingMb: 2.5 };
  const empty = { supported: true, complete: false, cachedMb: 0, missingMb: 43 };
  const noApi = { supported: false, complete: false, cachedMb: 0, missingMb: 43 };

  it("runs without a prompt when the bytes are already on the device", () => {
    // This is the refresh case: the page reloaded, so nothing is loaded in
    // memory, but the model never left Cache Storage.
    expect(whisperModelGate({ ready: false, cache: complete })).toMatchObject({
      action: "run",
      reason: "cached",
    });
  });

  it("asks when nothing is cached", () => {
    expect(whisperModelGate({ ready: false, cache: empty })).toMatchObject({
      action: "ask",
      reason: "uncached",
      missingMb: 43,
    });
  });

  it("asks only for the missing part of a partial download", () => {
    expect(whisperModelGate({ ready: false, cache: partial })).toMatchObject({
      action: "ask",
      reason: "partial",
      cachedMb: 40.8,
      missingMb: 2.5,
    });
  });

  it("asks before downloading on a browser with no cache, and keeps the full size", () => {
    expect(whisperModelGate({ ready: false, cache: noApi })).toMatchObject({
      action: "ask",
      reason: "no-cache",
      missingMb: 43,
    });
  });

  it("never asks again once the model is loaded", () => {
    expect(whisperModelGate({ ready: true, cache: empty })).toMatchObject({
      action: "run",
      reason: "ready",
    });
  });

  it("honours a decline for the rest of the session", () => {
    expect(whisperModelGate({ ready: false, declined: true, cache: empty })).toMatchObject({
      action: "run",
      reason: "declined",
    });
  });

  it("offers a repair when a saved copy would not load", () => {
    expect(
      whisperModelGate({ ready: false, unavailable: true, cache: complete })
    ).toMatchObject({ action: "ask", reason: "repair" });
  });

  it("falls back to the device engine after a failure with nothing cached", () => {
    expect(
      whisperModelGate({ ready: false, unavailable: true, cache: empty })
    ).toMatchObject({ action: "run", reason: "unavailable" });
  });

  it("never throws on missing state", () => {
    expect(whisperModelGate().action).toBe("ask");
    expect(whisperModelGate({}).reason).toBe("no-cache");
  });
});
