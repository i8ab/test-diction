/**
 * Post-build step: teach the service worker the Adhkar chunk's hashed name.
 *
 * The Adhkar tab is loaded lazily, so its JS chunk only reaches a device after
 * someone opens the tab. The tab is expected to work offline (it is a PWA, and
 * the adhkar themselves are read offline), so the worker pre-caches that one
 * chunk at install time. A hashed name cannot be written by hand, so this
 * script reads the chunk graph Vite just emitted and substitutes the real file
 * name into dist/sw.js.
 *
 * Safety:
 *   - If the manifest or the chunk is missing, sw.js is left with its
 *     placeholder and the worker simply pre-caches nothing extra; the tab still
 *     works and is cached the normal way on first visit.
 *   - Runs before scripts/preload-route-chunk.mjs, which deletes the manifest.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DIST = join(__dirname, "..", "dist");
const SW_PATH = join(DIST, "sw.js");
const MANIFEST_PATH = join(DIST, ".vite", "manifest.json");

export const PLACEHOLDER = "__ADHKAR_CHUNK__";

/** "AdhkarPage-abc123.js" for the Adhkar chunk in a Vite manifest, or null. */
export function findAdhkarChunkFile(manifest, prefix = "AdhkarPage") {
  const re = new RegExp(`(^|/)${prefix}-[\\w-]+\\.js$`);
  for (const entry of Object.values(manifest || {})) {
    const file = entry && entry.file;
    if (file && re.test(file)) return file.replace(/^assets\//, "");
  }
  return null;
}

/** Swap the placeholder for the real file name. Never throws on odd input. */
export function injectAdhkarChunk(swSource, file) {
  if (typeof swSource !== "string" || !swSource.includes(PLACEHOLDER)) {
    return { source: swSource, injected: false };
  }
  if (!file) return { source: swSource, injected: false };
  return { source: swSource.split(PLACEHOLDER).join(file), injected: true };
}

function main() {
  let sw;
  try {
    sw = readFileSync(SW_PATH, "utf8");
  } catch (err) {
    process.stderr.write(`[precache-adhkar] no dist/sw.js (${err.message}); skipped\n`);
    return;
  }
  let manifest = null;
  try {
    manifest = JSON.parse(readFileSync(MANIFEST_PATH, "utf8"));
  } catch (_) {
    manifest = null;
  }
  const file = findAdhkarChunkFile(manifest);
  const { source, injected } = injectAdhkarChunk(sw, file);
  if (!injected) {
    process.stderr.write("[precache-adhkar] Adhkar chunk not found; sw.js left unchanged\n");
    return;
  }
  writeFileSync(SW_PATH, source);
  process.stdout.write(`[precache-adhkar] precaching ${file}\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) main();
