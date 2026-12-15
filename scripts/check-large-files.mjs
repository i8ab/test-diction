#!/usr/bin/env node
/**
 * Large-file report.
 *
 * The refactor plan asks for no net growth in the big files (App.jsx,
 * MainView.jsx, index.css) without an extraction. Until now that rule lived
 * only in a doc, and `npm run lint:structure` just echoed a sentence. This
 * script makes it visible: it lists every source file over the size floor and
 * compares each one against a recorded baseline.
 *
 *   node scripts/check-large-files.mjs           # report (advisory)
 *   node scripts/check-large-files.mjs --strict  # exit 1 on violations
 *   node scripts/check-large-files.mjs --write   # refresh the baseline
 *
 * Advisory by default: a branch that legitimately needs a few more lines
 * should not go red because of a size note. Pass --strict where a hard gate is
 * wanted.
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const BASELINE_PATH = path.join(ROOT, "scripts", "large-files.baseline.json");
const FLOOR = 400; // only files at or above this many lines are tracked
const ALLOWANCE = 50; // net lines a tracked file may grow before it is flagged
const SOURCE_DIRS = ["src", "api", "lib"];
const EXTENSIONS = new Set([".js", ".jsx", ".css"]);

function walk(dir, out = []) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry.name === "node_modules" || entry.name === "dist" || entry.name.startsWith(".")) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (EXTENSIONS.has(path.extname(entry.name))) out.push(full);
  }
  return out;
}

function lineCount(file) {
  const text = fs.readFileSync(file, "utf8");
  return text.split("\n").length - (text.endsWith("\n") ? 1 : 0);
}

const files = SOURCE_DIRS.flatMap((dir) => walk(path.join(ROOT, dir)))
  .map((file) => ({ file: path.relative(ROOT, file).split(path.sep).join("/"), lines: lineCount(file) }))
  .filter((entry) => entry.lines >= FLOOR)
  .sort((a, b) => b.lines - a.lines);

const write = process.argv.includes("--write");
const strict = process.argv.includes("--strict");

if (write) {
  const baseline = {};
  for (const entry of files) baseline[entry.file] = entry.lines;
  fs.writeFileSync(BASELINE_PATH, `${JSON.stringify(baseline, null, 2)}\n`);
  console.log(`Baseline written: ${Object.keys(baseline).length} files → ${path.relative(ROOT, BASELINE_PATH)}`);
  process.exit(0);
}

let baseline = {};
try {
  baseline = JSON.parse(fs.readFileSync(BASELINE_PATH, "utf8"));
} catch {
  console.log("No baseline recorded yet. Run: node scripts/check-large-files.mjs --write");
}

console.log(`Files at or above ${FLOOR} lines (baseline: ${path.relative(ROOT, BASELINE_PATH)})\n`);
console.log("  lines   baseline  change  file");
const problems = [];
for (const entry of files) {
  const was = baseline[entry.file];
  const change = typeof was === "number" ? entry.lines - was : null;
  const changeText = change === null ? "new" : change === 0 ? "-" : `${change > 0 ? "+" : ""}${change}`;
  console.log(
    `  ${String(entry.lines).padStart(5)}  ${String(was ?? "-").padStart(8)}  ${changeText.padStart(6)}  ${entry.file}`
  );
  if (change === null) {
    problems.push(`${entry.file}: new file over ${FLOOR} lines (${entry.lines}): extract or record it in the baseline`);
  } else if (change > ALLOWANCE) {
    problems.push(`${entry.file}: grew ${change} lines (limit ${ALLOWANCE}): extract instead of growing it`);
  }
}

if (problems.length) {
  console.log("\nStructure notes:");
  for (const note of problems) console.log(`  - ${note}`);
  console.log("\nSee docs/REFACTOR_PLAN.md for the extraction order.");
  if (strict) process.exit(1);
} else {
  console.log("\nNo file grew past its allowance.");
}
