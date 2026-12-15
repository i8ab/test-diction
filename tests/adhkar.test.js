/**
 * Adhkar guards.
 *
 * The Adhkar tab is only as good as its text, so these checks are about the
 * data, not the pixels:
 *   1. Every entry has a non-empty Arabic text, a positive count, a source
 *      reference and the page it was verified against.
 *   2. Ids are unique (the counters are keyed by id in localStorage).
 *   3. The morning/evening section really covers both halves of the day.
 *   4. The service worker gets the Adhkar chunk's hashed name, and stays
 *      untouched when the chunk graph is missing.
 *
 * Synthetic data only: no build and no network.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { ADHKAR_GROUPS, ADHKAR_BY_ID, ADHKAR_TOTAL } from "../src/lib/config/adhkar.js";
import { findAdhkarChunkFile, injectAdhkarChunk, PLACEHOLDER } from "../scripts/precache-adhkar.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ARABIC = /[\u0600-\u06FF]/;

/** Every bracket must close the one that is open, in order. */
function bracketFaults(text) {
  const PAIR = { "(": ")", "[": "]", "{": "}", "﴿": "﴾", "«": "»" };
  const CLOSE = Object.fromEntries(Object.entries(PAIR).map(([o, c]) => [c, o]));
  const stack = [];
  const faults = [];
  for (const ch of text) {
    if (PAIR[ch]) stack.push(ch);
    else if (CLOSE[ch]) {
      if (stack[stack.length - 1] !== CLOSE[ch]) faults.push(`unexpected ${ch}`);
      else stack.pop();
    }
  }
  for (const open of stack) faults.push(`unclosed ${open}`);
  return faults;
}

/** Evaluate the three precache constants straight out of sw.js source. */
function swValues(source) {
  const lines = source.match(/const ADHKAR_CHUNK_FILE = .*?;\nconst ADHKAR_CHUNK = .*?;\nconst EXTRA_PRECACHE = .*?;/s);
  if (!lines) throw new Error("precache constants not found in sw.js");
  // eslint-disable-next-line no-new-func
  return new Function(`${lines[0]}\nreturn { chunk: ADHKAR_CHUNK, extra: EXTRA_PRECACHE };`)();
}

describe("adhkar data", () => {
  const items = ADHKAR_GROUPS.flatMap((g) => g.items.map((i) => ({ ...i, group: g.id })));

  it("has the sections the tab promises", () => {
    const ids = ADHKAR_GROUPS.map((g) => g.id);
    for (const id of ["morningEvening", "waking", "sleep", "home", "mosque", "food", "travel", "distress"]) {
      expect(ids).toContain(id);
    }
    expect(ADHKAR_TOTAL).toBe(items.length);
  });

  it("gives every entry real Arabic text and a positive count", () => {
    for (const item of items) {
      expect(item.ar.length, item.id).toBeGreaterThan(8);
      expect(ARABIC.test(item.ar), item.id).toBe(true);
      expect(Number.isInteger(item.count), item.id).toBe(true);
      expect(item.count, item.id).toBeGreaterThan(0);
    }
  });

  it("keeps an Arabic source line and a verified page for every entry", () => {
    for (const item of items) {
      // Shown under every dhikr in both interface languages, so it must be Arabic.
      expect(item.refAr.length, item.id).toBeGreaterThan(5);
      expect(ARABIC.test(item.refAr), item.id).toBe(true);
      // The published English reference is kept for provenance.
      expect(item.refEn.length, item.id).toBeGreaterThan(3);
      expect(item.src, item.id).toMatch(/^https:\/\/sunnah\.com\/hisn\/\d+$/);
    }
  });

  it("keeps the presentation clean without touching the words", () => {
    for (const item of items) {
      const t = item.ar;
      // The published edition prints dhikr with tatweel (ــ) to space the
      // letters; it is elongation, not wording, so it is stripped for display.
      expect(t.includes("\u0640"), `${item.id}: tatweel`).toBe(false);
      expect(/[ \t]{2,}/.test(t), `${item.id}: double space`).toBe(false);
      expect(/[ \t]+[،.:؛؟!]/.test(t), `${item.id}: space before punctuation`).toBe(false);
      expect(/\(\s|\s\)/.test(t), `${item.id}: space inside brackets`).toBe(false);
      expect(/^\s|\s$/.test(t), `${item.id}: edge whitespace`).toBe(false);
      // Pairing, not just counting: a stray ﴿ closed by ")" passes a count
      // check but reads as a broken bracket, which is exactly the defect this
      // guards.
      expect(bracketFaults(t), `${item.id}: bracket pairing`).toEqual([]);
    }
  });

  it("uses unique ids", () => {
    const ids = items.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(Object.keys(ADHKAR_BY_ID).length).toBe(ids.length);
  });

  it("marks only one half of the day where the source does", () => {
    const tagged = items.filter((i) => i.when);
    for (const item of tagged) expect(["morning", "evening"]).toContain(item.when);
    const me = ADHKAR_GROUPS.find((g) => g.id === "morningEvening");
    const morning = me.items.filter((i) => !i.when || i.when === "morning").length;
    const evening = me.items.filter((i) => !i.when || i.when === "evening").length;
    expect(morning).toBeGreaterThan(10);
    expect(evening).toBeGreaterThan(10);
  });
});

describe("service worker precache wiring", () => {
  const MANIFEST = {
    "index.html": { file: "index.html", isEntry: true },
    "src/components/adhkar/AdhkarPage.jsx": {
      file: "assets/AdhkarPage-abc123.js",
      isDynamicEntry: true,
    },
    "_MainView-def.js": { file: "assets/MainView-def.js", isDynamicEntry: true },
  };

  it("finds the Adhkar chunk by its emitted name", () => {
    expect(findAdhkarChunkFile(MANIFEST)).toBe("AdhkarPage-abc123.js");
    expect(findAdhkarChunkFile({})).toBeNull();
    expect(findAdhkarChunkFile(null)).toBeNull();
  });

  it("substitutes the hashed name and reports when it cannot", () => {
    const sw = `const ADHKAR_CHUNK = "/assets/${PLACEHOLDER}";`;
    const { source, injected } = injectAdhkarChunk(sw, "AdhkarPage-abc123.js");
    expect(injected).toBe(true);
    expect(source).toContain("/assets/AdhkarPage-abc123.js");
    expect(source).not.toContain(PLACEHOLDER);
    expect(injectAdhkarChunk(sw, null).injected).toBe(false);
    expect(injectAdhkarChunk("nothing here", "x.js").injected).toBe(false);
  });

  it("leaves the real sw.js safe to ship if the build step never runs", () => {
    const sw = readFileSync(join(ROOT, "public", "sw.js"), "utf8");
    expect(sw).toContain(PLACEHOLDER);
    expect(sw).toContain("EXTRA_PRECACHE");
    // No build ran: nothing is pre-cached, and install still succeeds.
    expect(swValues(sw).extra).toEqual([]);
  });

  it("actually pre-caches the chunk once the build substitutes it", () => {
    const sw = readFileSync(join(ROOT, "public", "sw.js"), "utf8");
    const injected = injectAdhkarChunk(sw, "AdhkarPage-abc123.js").source;
    expect(swValues(injected).extra).toEqual(["/assets/AdhkarPage-abc123.js"]);
  });
});
