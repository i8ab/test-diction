#!/usr/bin/env node
/*
 * Generate the pronunciation clips the app ships (B17).
 *
 * The app used to fetch pronunciation from an unofficial Cambridge proxy and a
 * Google Translate TTS proxy: both cap a classroom and need the network. Clips
 * are generated once with an open engine (Piper, MIT) and shipped as static
 * files the service worker caches. A word with no clip falls back to the
 * device's own voice at play time.
 *
 *   node scripts/audio/generate-clips.mjs words.txt
 *   node scripts/audio/generate-clips.mjs export.csv --voice en_US-amy-medium
 *
 * Input is one word per line, or the app's CSV export (first column). Output is
 * public/audio/<slug>-us.mp3, the path src/lib/utils/speech.js asks for.
 * Needs: pip install piper-tts, ffmpeg, and the voice model in /tmp/piper-voices.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const args = process.argv.slice(2);
const input = args[0];
const vi = args.indexOf("--voice");
const voice = vi > -1 ? args[vi + 1] : "en_US-amy-medium";
const outDir = join(process.cwd(), "public", "audio");
const voicePath = `/tmp/piper-voices/${voice}.onnx`;

if (!input) {
  console.error("usage: node scripts/audio/generate-clips.mjs <words.txt|export.csv> [--voice name]");
  process.exit(1);
}
if (!existsSync(voicePath)) {
  console.error(`missing voice model ${voicePath}\nrun: python3 -m piper.download_voices ${voice} --data-dir /tmp/piper-voices`);
  process.exit(1);
}
mkdirSync(outDir, { recursive: true });

const words = readFileSync(input, "utf8")
  .split(/\r?\n/)
  .map((line) => (line.includes(",") ? line.split(",")[0] : line))
  .map((w) => w.replace(/^"|"$/g, "").trim())
  .filter((w) => /^[A-Za-z][A-Za-z' -]*$/.test(w) && w.length > 1);

const slug = (w) =>
  w.toLowerCase().replace(/[^a-z0-9\s-]/g, "").replace(/\s+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");

const seen = new Set();
let made = 0;
let skipped = 0;
for (const word of words) {
  const key = slug(word);
  if (!key || seen.has(key)) continue;
  seen.add(key);
  const out = join(outDir, `${key}-us.mp3`);
  if (existsSync(out)) { skipped += 1; continue; }
  const wav = `/tmp/piper-${key}.wav`;
  try {
    execFileSync("sh", ["-c", `printf '%s\\n' ${JSON.stringify(word)} | piper -m ${voicePath} -f ${wav}`], { stdio: "ignore" });
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", wav, "-codec:a", "libmp3lame", "-b:a", "40k", "-ac", "1", out], { stdio: "ignore" });
    made += 1;
  } catch (e) {
    console.error(`failed: ${word}`);
  } finally {
    try { rmSync(wav, { force: true }); } catch (_) {}
  }
}
writeFileSync(join(outDir, "README.md"), `# Pronunciation clips\n\nGenerated with Piper (open engine) by scripts/audio/generate-clips.mjs.\nOne word per file, US accent, 48 kbps mono. The app asks for\n/audio/<slug>-us.mp3 and falls back to the device voice when a clip is missing.\n`);
console.log(`generated ${made}, already there ${skipped}, distinct words ${seen.size}`);
