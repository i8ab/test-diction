#!/usr/bin/env node
/**
 * Turn one extracted El-Moasser unit into the book file the app ships.
 *
 *   node scripts/convert-elmoasser-unit.mjs <extracted.json> [--out src/data/elMoasser/book.json] [--pending /tmp/pending.json]
 *
 * The extraction holds the book's vocabulary and its exercises, but no answer
 * key: the book prints none. So this converter is strict about the difference
 * between "content" and "a question that can be marked":
 *
 *  - Vocabulary loads in full. A word needs its spelling and its Arabic; the
 *    part of speech is kept when the book prints one.
 *  - A question loads only when it has an answer that is one of its options.
 *    A question with no key is NOT loaded, because the tool would have to guess
 *    the answer and would teach him the wrong thing. Those rows are counted and
 *    written to the --pending file, with the page, section and number they came
 *    from, so a key can be matched to them in one pass later.
 *
 * Every loaded row keeps its source (book page, section, question number), so a
 * key can be matched back to it without re-reading the book.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const input = args.find((a) => !a.startsWith("--"));
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
if (!input) {
  console.error("Usage: node scripts/convert-elmoasser-unit.mjs <extracted.json> [--out FILE] [--pending FILE]");
  process.exit(1);
}
const outPath = flag("out", "src/data/elMoasser/book.json");
const pendingPath = flag("pending", "");

const data = JSON.parse(readFileSync(input, "utf8"));
const unitNumber = Number(data.unit && data.unit.number);
if (!Number.isInteger(unitNumber) || unitNumber < 1 || unitNumber > 5) {
  console.error(`The extraction does not name a unit this app knows (1-5): ${data.unit && data.unit.number}`);
  process.exit(1);
}

/** "1.1 Social Media and Self-Image" → { key: "1.1", name: "Social Media and Self-Image" } */
function parseLessonLabel(label) {
  const m = String(label || "").match(/^\s*([\d.]+(?:\s*\/\s*[\d.]+)?)\s+(.*)$/);
  if (!m) return null;
  return { key: m[1].replace(/\s+/g, ""), name: m[2].trim() };
}

const lessons = (Array.isArray(data.unit.lessons) ? data.unit.lessons : [])
  .map(parseLessonLabel)
  .filter(Boolean);
if (!lessons.length) {
  console.error("The extraction has no lesson labels; refusing to guess the unit's lessons.");
  process.exit(1);
}
if (lessons.length > 4) {
  console.error(`The app holds four lessons per unit and this extraction names ${lessons.length}.`);
  process.exit(1);
}

/** A lesson row is addressed by its position in the unit: 1.1 → slot 1. */
function slotOfLesson(lessonKey) {
  const idx = lessons.findIndex((l) => l.key === String(lessonKey).replace(/\s+/g, ""));
  return idx >= 0 ? idx + 1 : null;
}

function wordSource(row) {
  const page = row.book_page ? `p.${row.book_page}` : row.pdf_page ? `PDF ${row.pdf_page}` : "no page";
  const set = row.set ? ` · ${row.set}` : "";
  return `${page}${set}`;
}

function questionSource(row) {
  const page = row.book_page ? `p.${row.book_page}` : row.pdf_page ? `PDF ${row.pdf_page}` : "no page";
  const section = row.section ? ` · ${row.section}` : "";
  const number = row.number != null ? ` · Q${row.number}` : "";
  return `${page}${section}${number}`;
}

/** A question can be asked only if its answer is printed and is one of its options. */
function answerable(row) {
  const options = Array.isArray(row.options) ? row.options.map((o) => String(o || "").trim()) : [];
  if (options.length !== 4 || options.some((o) => !o)) {
    return { ok: false, why: "no four options to choose from" };
  }
  const answer = row.answer == null ? "" : String(row.answer).trim();
  if (!answer) return { ok: false, why: "no answer key" };
  const match = options.find((o) => o.toLowerCase() === answer.toLowerCase());
  if (!match) return { ok: false, why: "the key is not one of the options" };
  return { ok: true, answer: match };
}

// ——— vocabulary ———
const vocabByLesson = new Map();
for (const row of Array.isArray(data.vocabulary) ? data.vocabulary : []) {
  const slot = slotOfLesson(row.lesson);
  if (!slot) continue;
  const word = String(row.word || "").trim();
  const meaning = String(row.arabic || "").trim();
  if (!word || !meaning) continue;
  const list = vocabByLesson.get(slot) || new Map();
  const key = word.toLowerCase();
  const prev = list.get(key);
  if (prev) {
    // The same word appears in more than one of the book's lists (Key
    // Vocabulary, Language Notes, …). It is one word on the screen: fill what
    // the first row left empty and keep the first source.
    if (!prev.pos && row.part_of_speech) prev.pos = String(row.part_of_speech).trim();
    if (!prev.meaning && meaning) prev.meaning = meaning;
    if (row.definition && !prev.definition) prev.definition = String(row.definition).trim();
  } else {
    list.set(key, {
      word,
      pos: String(row.part_of_speech || "").trim(),
      meaning,
      definition: String(row.definition || "").trim(),
      source: wordSource(row),
    });
  }
  vocabByLesson.set(slot, list);
}

// ——— questions ———
const loadedByBranchLesson = new Map(); // "vocabulary:1" → [question]
const pending = [];
const skipped = { "no answer key": 0, "no four options to choose from": 0, "the key is not one of the options": 0 };
const grammarTopics = [];
for (const row of Array.isArray(data.questions) ? data.questions : []) {
  const branch = row.branch === "grammar" ? "grammar" : "vocabulary";
  let slot;
  if (branch === "grammar") {
    const topic = String(row.grammar_topic || "").trim();
    if (!topic) {
      pending.push({ ...row, skipped_because: "grammar row with no topic" });
      continue;
    }
    let idx = grammarTopics.findIndex((t) => t.topic === topic);
    if (idx < 0) {
      grammarTopics.push({ topic, source_lesson: row.lesson, pages: row.book_page });
      idx = grammarTopics.length - 1;
    }
    slot = idx + 1;
    if (slot > 4) {
      pending.push({ ...row, skipped_because: "more than four grammar topics in this unit" });
      continue;
    }
  } else {
    slot = slotOfLesson(row.lesson);
    if (!slot) continue;
  }
  const check = answerable(row);
  if (!check.ok) {
    skipped[check.why] = (skipped[check.why] || 0) + 1;
    pending.push({ ...row, skipped_because: check.why });
    continue;
  }
  const key = `${branch}:${slot}`;
  const list = loadedByBranchLesson.get(key) || [];
  list.push({
    stem: String(row.question || "").trim(),
    options: row.options.map((o) => String(o).trim()),
    correct: check.answer,
    type: row.type === "complete_text_blanks" ? "complete" : row.type === "passage" ? "passage" : "mcq",
    passage: "",
    explanation: String(row.print_note || "").trim(),
    source: questionSource(row),
  });
  loadedByBranchLesson.set(key, list);
}

// ——— the file ———
const rows = [];
for (let i = 0; i < lessons.length; i += 1) {
  const slot = i + 1;
  const words = [...(vocabByLesson.get(slot) || new Map()).values()];
  const questions = loadedByBranchLesson.get(`vocabulary:${slot}`) || [];
  if (!words.length && !questions.length) continue;
  rows.push({
    branch: "vocabulary",
    unit: unitNumber,
    slot,
    title: `Lesson ${slot} — ${lessons[i].name}`,
    source_lesson: lessons[i].key,
    words,
    questions,
  });
}
for (let i = 0; i < Math.min(grammarTopics.length, 4); i += 1) {
  const t = grammarTopics[i];
  const questions = loadedByBranchLesson.get(`grammar:${i + 1}`) || [];
  rows.push({
    branch: "grammar",
    unit: unitNumber,
    slot: i + 1,
    title: `Grammar Lesson ${i + 1} — ${t.topic}`,
    source_lesson: t.source_lesson,
    words: [],
    questions,
  });
}

const book = {
  version: 1,
  source: "El-Moasser, the book's own exercises",
  unit: unitNumber,
  unit_title: (data.unit && data.unit.title) || "",
  lessons: rows,
};
mkdirSync(path.dirname(outPath), { recursive: true });
writeFileSync(outPath, `${JSON.stringify(book, null, 2)}\n`);

if (pendingPath) {
  writeFileSync(pendingPath, `${JSON.stringify(pending, null, 2)}\n`);
}

const wordsLoaded = rows.reduce((n, r) => n + r.words.length, 0);
const questionsLoaded = rows.reduce((n, r) => n + r.questions.length, 0);
console.log(`Wrote ${outPath}`);
console.log(`  unit ${unitNumber}: ${rows.length} lessons`);
for (const r of rows) {
  console.log(`  ${r.branch.padEnd(10)} slot ${r.slot}  ${String(r.words.length).padStart(3)} words  ${String(r.questions.length).padStart(3)} questions  ${r.title}`);
}
console.log(`  total: ${wordsLoaded} words, ${questionsLoaded} questions`);
console.log(`  held back: ${pending.length} question rows`);
for (const [why, n] of Object.entries(skipped)) if (n) console.log(`    ${n} × ${why}`);
if (pendingPath) console.log(`  pending rows written to ${pendingPath}`);
