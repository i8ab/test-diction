/**
 * Post-build step: start the first-screen chunks while the entry chunk is still
 * downloading.
 *
 * The app boots from one hashed entry chunk, then dynamically imports either
 * MainView (a returning, signed-in visitor) or AuthScreens (a signed-out one).
 * The browser cannot discover that second URL until the entry has executed, so
 * on a slow connection the downloads run back to back — a full round trip plus
 * transfer time spent looking at the loading shell. MainView's own static
 * dependencies (icons, speech, device picker…) then start a *second* waterfall
 * once that chunk lands.
 *
 * This script reads the chunk graph Vite just emitted and injects a few lines
 * into dist/index.html that start modulepreloads for the right branch straight
 * away, chosen with the same localStorage flag App.jsx reads to decide the
 * first screen (`twoTongues.personalCode`, via loadPersonalCode()).
 *
 * Safety:
 *   - Every name is hashed per build, so a hint can only point at a file from
 *     the build that produced this HTML.
 *   - If the manifest or the chunks are missing (build layout change), the HTML
 *     is left exactly as Vite wrote it and the app behaves as it did before.
 *   - A preload that fails (offline, evicted cache) is a no-op: the dynamic
 *     import later does its own fetch.
 *
 * Runs automatically after `vite build` (see package.json "build").
 */
import { readFileSync, writeFileSync, readdirSync, rmSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DIST = join(__dirname, "..", "dist");
const HTML_PATH = join(DIST, "index.html");
const ASSETS_DIR = join(DIST, "assets");
const MANIFEST_PATH = join(DIST, ".vite", "manifest.json");

const MARKER = "route-chunk-preload";
/** Chunk name prefixes of the two first screens. */
const ENTRY_PREFIX = { signedIn: "MainView", signedOut: "AuthScreens" };

/** "MainView-abc123.js" from a plain asset listing, or null when absent. */
export function findChunkFile(files, prefix) {
  const re = new RegExp(`^${prefix}-[\\w-]+\\.js$`);
  return files.find((f) => re.test(f)) || null;
}

/**
 * Every JS file the given entry needs: the chunk itself plus its transitive
 * static imports (the nested waterfall that otherwise starts after it lands).
 */
export function collectChunkFiles(manifest, sourceKey) {
  const out = [];
  const seen = new Set();
  const walk = (key) => {
    if (!key || key === "index.html" || seen.has(key)) return;
    seen.add(key);
    const entry = manifest[key];
    if (!entry) return;
    if (entry.file && entry.file.endsWith(".js")) out.push(entry.file);
    for (const dep of entry.imports || []) walk(dep);
  };
  walk(sourceKey);
  return out;
}

/** Manifest key of the chunk whose file is `<prefix>-<hash>.js`. */
export function findChunkKey(manifest, prefix) {
  const re = new RegExp(`(^|/)${prefix}-[\\w-]+\\.js$`);
  for (const [key, entry] of Object.entries(manifest)) {
    if (entry && entry.file && re.test(entry.file)) return key;
  }
  return null;
}

/** The inline hint. Dependency-free and wrapped so it can never throw. */
export function buildPreloadSnippet({ signedIn, signedOut }) {
  const list = (files) =>
    JSON.stringify(files.map((f) => (f.startsWith("assets/") ? `/${f}` : `/assets/${f}`)));
  return (
    `<script data-${MARKER}>/* Start the first-screen chunks in parallel with the entry chunk. */\n` +
    `try{var h=localStorage.getItem("twoTongues.personalCode")?${list(signedIn)}:${list(signedOut)};` +
    `for(var i=0;i<h.length;i++){var l=document.createElement("link");l.rel="modulepreload";` +
    `l.crossOrigin="";l.href=h[i];document.head.appendChild(l);}}catch(e){}</script>`
  );
}

/** Insert (or replace) the hint. Exported so the build guard has a test. */
export function injectRouteChunkPreload(html, { signedIn, signedOut }) {
  if (!signedIn || !signedIn.length || !signedOut || !signedOut.length) {
    return { html, injected: false };
  }
  const snippet = buildPreloadSnippet({ signedIn, signedOut });
  const existing = new RegExp(`<script data-${MARKER}>[\\s\\S]*?</script>`);
  if (existing.test(html)) {
    return { html: html.replace(existing, snippet), injected: true };
  }
  if (!html.includes("</head>")) return { html, injected: false };
  return { html: html.replace("</head>", `  ${snippet}\n</head>`), injected: true };
}

function readManifest() {
  try {
    return JSON.parse(readFileSync(MANIFEST_PATH, "utf8"));
  } catch (_) {
    return null;
  }
}

function main() {
  let html;
  try {
    html = readFileSync(HTML_PATH, "utf8");
  } catch (err) {
    process.stderr.write(`[route-chunk-preload] no dist/index.html (${err.message}); skipped\n`);
    return;
  }

  const manifest = readManifest();
  let signedIn = null;
  let signedOut = null;
  if (manifest) {
    signedIn = collectChunkFiles(manifest, findChunkKey(manifest, ENTRY_PREFIX.signedIn));
    signedOut = collectChunkFiles(manifest, findChunkKey(manifest, ENTRY_PREFIX.signedOut));
  }
  if (!signedIn || !signedIn.length || !signedOut || !signedOut.length) {
    // Fallback: no manifest, but the chunk names are still stable per branch.
    let files = [];
    try {
      files = readdirSync(ASSETS_DIR);
    } catch (_) {}
    const a = findChunkFile(files, "MainView");
    const b = findChunkFile(files, "AuthScreens");
    signedIn = a ? [a] : [];
    signedOut = b ? [b] : [];
  }

  const { html: next, injected } = injectRouteChunkPreload(html, { signedIn, signedOut });
  if (!injected) {
    process.stderr.write("[route-chunk-preload] first-screen chunks not found; left HTML unchanged\n");
    return;
  }
  writeFileSync(HTML_PATH, next);
  // The graph has served its purpose; don't publish build internals.
  try {
    rmSync(join(DIST, ".vite"), { recursive: true, force: true });
  } catch (_) {}
  process.stdout.write(
    `[route-chunk-preload] signed in: ${signedIn.length} chunk(s) · signed out: ${signedOut.length} chunk(s)\n`
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) main();
