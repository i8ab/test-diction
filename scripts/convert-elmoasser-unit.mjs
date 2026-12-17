#!/usr/bin/env node
/**
 * Turn one extracted El-Moasser unit into the book file the app ships.
 *
 *   node scripts/convert-elmoasser-unit.mjs <extracted.json> [--out src/data/elMoasser/book.json] [--pending FILE]
 *
 * A word keeps everything the book prints for it. The book spreads one word
 * across several lists (Key Vocabulary, Definitions, Synonyms, Antonyms, and a
 * Language Notes box for its family and collocations), so the converter merges
 * every row for the same word in the same lesson into one record:
 *
 *   { word, pos, meaning, definition, synonyms[], antonyms[],
 *     antonyms_arabic[], collocations[], family[{word,pos,meaning}], source }
 *
 * The Language Notes box is the interesting part: the note's head word is the
 * name of the box ("Language Notes: bias" → bias), the rows flagged
 * word_family belong to that head's family, and the phrase rows are the head's
 * collocations, not words of their own.
 *
 * Two rules it will not bend:
 *  - A question loads only when its answer is printed and is one of its options.
 *    The book prints no key, so none load; they are counted and kept aside with
 *    their page, section and number for a key to be matched later.
 *  - Where two rows disagree about the same field, the first is kept and the
 *    disagreement is reported, never picked silently.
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

function parseLessonLabel(label) {
  const m = String(label || "").match(/^\s*([\d.]+(?:\s*\/\s*[\d.]+)?)\s+(.*)$/);
  if (!m) return null;
  return { key: m[1].replace(/\s+/g, ""), name: m[2].trim() };
}

const lessons = (Array.isArray(data.unit.lessons) ? data.unit.lessons : []).map(parseLessonLabel).filter(Boolean);
if (!lessons.length) {
  console.error("The extraction has no lesson labels; refusing to guess the unit's lessons.");
  process.exit(1);
}
if (lessons.length > 4) {
  console.error(`The app holds four lessons per unit and this extraction names ${lessons.length}.`);
  process.exit(1);
}

function slotOfLesson(lessonKey) {
  const idx = lessons.findIndex((l) => l.key === String(lessonKey).replace(/\s+/g, ""));
  return idx >= 0 ? idx + 1 : null;
}

function wordSource(row) {
  const page = row.book_page ? `p.${row.book_page}` : row.pdf_page ? `PDF ${row.pdf_page}` : "no page";
  return row.set ? `${page} · ${row.set}` : page;
}

function questionSource(row) {
  const page = row.book_page ? `p.${row.book_page}` : row.pdf_page ? `PDF ${row.pdf_page}` : "no page";
  const section = row.section ? ` · ${row.section}` : "";
  const number = row.number != null ? ` · Q${row.number}` : "";
  return `${page}${section}${number}`;
}

/** "certainty, categorical term" and "متحوّط - حذر" → arrays, both scripts. */
function splitList(value) {
  if (Array.isArray(value)) return value.map((v) => String(v || "").trim()).filter(Boolean);
  const text = String(value || "").trim();
  if (!text) return [];
  return text
    .split(/[,،]|\s+[-–—]\s+/)
    .map((v) => v.trim())
    .filter(Boolean);
}

/**
 * How a word is compared, never how it is shown.
 *
 * The book writes the same word slightly differently in two places: a trailing
 * period from the sentence it sat in, a doubled space from the scan, Arabic
 * diacritics on one page and none on the next. Those are one word. Two words
 * that differ in their letters are not, and neither are two senses of one
 * spelling: the merge key is the word, its part of speech and its Arabic
 * meaning, all three agreeing.
 */
function normWord(value) {
  return String(value || "")
    .normalize("NFC")
    .replace(/[\u0640]/g, "")            // tatweel
    .replace(/[\u200B-\u200F\u202A-\u202E\u061C]/g, "") // invisible direction marks
    .replace(/[\u064B-\u0652\u0670\u06D6-\u06ED]/g, "") // Arabic diacritics
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.،,;:]+$/g, "")
    .trim()
    .toLowerCase();
}

function normText(value) {
  return normWord(value);
}

function normPos(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\.+$/g, "")
    .replace(/\s+/g, " ");
}

// ——— vocabulary ———
const NOTE_HEAD = /^Language Notes:\s*(.+)$/;
const entries = new Map(); // slot → Map(lower word → record)
const familyOf = new Map(); // slot → Map(lower head → [{word,pos,meaning}])
const collocationsOf = new Map(); // slot → Map(lower head → [string])
const conflicts = [];
const orphanCollocations = [];
const mergedSpellings = [];

function bucket(map, slot, head) {
  if (!map.has(slot)) map.set(slot, new Map());
  const byHead = map.get(slot);
  if (!byHead.has(head)) byHead.set(head, []);
  return byHead.get(head);
}

for (const row of Array.isArray(data.vocabulary) ? data.vocabulary : []) {
  const slot = slotOfLesson(row.lesson);
  if (!slot) continue;
  const word = String(row.word || "").trim();
  const meaning = String(row.arabic || "").trim();
  if (!word || !meaning) continue;
  const set = String(row.set || "");
  const noteHead = (set.match(NOTE_HEAD) || [])[1];
  const head = noteHead ? noteHead.trim().toLowerCase() : "";
  const pos = String(row.part_of_speech || "").trim();
  // Only a Language Notes box has a head word to attach a phrase to. A
  // collocation printed in its own list ("Verbal Collocations") is something he
  // studies on its own, so it stays a word with its Arabic meaning.
  const isCollocation =
    !!head && (row.kind === "collocation" || pos.toLowerCase() === "collocation" || (!row.word_family && !pos));

  // A phrase inside a Language Notes box is a collocation of the box's head
  // word, not a word of its own.
  if (isCollocation) {
    if (!head) {
      orphanCollocations.push({ lesson: row.lesson, word, meaning });
      continue;
    }
    bucket(collocationsOf, slot, head).push(`${word} — ${meaning}`);
    continue;
  }

  if (!entries.has(slot)) entries.set(slot, new Map());
  const byWord = entries.get(slot);
  const cleanPos = normPos(pos) === "collocation" ? "" : pos;
  // The same spelling with a different part of speech or a different Arabic
  // meaning is a different entry in the book, and stays a different record.
  const key = `${normWord(word)}|${normPos(cleanPos)}|${normText(meaning)}`;
  const prev = byWord.get(key);
  const incoming = {
    // Trailing dots and spaces come from the sentence the word was printed in,
    // not from the word ("warrant guidelines for.....").
    word: word.replace(/[.،,;:]+$/g, "").trim(),
    pos: cleanPos,
    meaning,
    definition: String(row.definition || "").trim(),
    synonyms: splitList(row.synonyms),
    antonyms: splitList(row.antonyms),
    antonyms_arabic: splitList(row.antonyms_arabic),
    collocations: Array.isArray(row.collocations) ? row.collocations.map((c) => String(c).trim()).filter(Boolean) : [],
    source: wordSource(row),
  };
  if (!prev) {
    byWord.set(key, { ...incoming, family: [] });
  } else {
    // The same word, written differently: report every case so it is visible.
    if (prev.word !== word || prev.meaning !== meaning || prev.pos !== cleanPos) {
      mergedSpellings.push({ word, kept: prev.word, lesson: row.lesson, a: `${prev.pos || "—"} / ${prev.meaning}`, b: `${cleanPos || "—"} / ${meaning}`, from: incoming.source });
    }
    // Keep the first value of every field; note a real disagreement instead of
    // choosing silently, and fill anything the first row did not have.
    for (const field of ["pos", "meaning", "definition"]) {
      if (prev[field] && incoming[field] && prev[field] !== incoming[field]) {
        conflicts.push({ word, lesson: row.lesson, field, kept: prev[field], ignored: incoming[field], from: incoming.source });
      } else if (!prev[field] && incoming[field]) {
        prev[field] = incoming[field];
      }
    }
    for (const field of ["synonyms", "antonyms", "antonyms_arabic", "collocations"]) {
      if (incoming[field] && incoming[field].length) {
        prev[field] = [...new Set([...(prev[field] || []), ...incoming[field]])];
      }
    }
  }

  // The Language Notes box names the head word; its rows are that head's family.
  if (head) {
    const isFamilyMember = row.word_family === true || (!!pos && pos.toLowerCase() !== "collocation");
    if (isFamilyMember && normWord(word) !== normWord(head)) {
      const list = bucket(familyOf, slot, head);
      if (!list.some((m) => normWord(m.word) === normWord(word) && normPos(m.pos) === normPos(pos) && normText(m.meaning) === normText(meaning))) {
        list.push({ word, pos, meaning });
      }
    }
  }
}

// Attach each note's family and collocations to the head word's record.
/** The record a Language Notes box belongs to: the head word, by spelling. */
function headRecord(slot, head) {
  const byWord = entries.get(slot);
  if (!byWord) return null;
  for (const record of byWord.values()) {
    if (normWord(record.word) === normWord(head)) return record;
  }
  return null;
}

for (const [slot, byHead] of familyOf) {
  for (const [head, members] of byHead) {
    const record = headRecord(slot, head);
    if (!record) continue;
    record.family = [...(record.family || []), ...members];
  }
}
for (const [slot, byHead] of collocationsOf) {
  for (const [head, list] of byHead) {
    const record = headRecord(slot, head);
    if (!record) continue;
    record.collocations = [...new Set([...(record.collocations || []), ...list])];
  }
}

// ——— questions ———
function answerable(row) {
  const options = Array.isArray(row.options) ? row.options.map((o) => String(o || "").trim()) : [];
  if (options.length !== 4 || options.some((o) => !o)) return { ok: false, why: "no four options to choose from" };
  const answer = row.answer == null ? "" : String(row.answer).trim();
  if (!answer) return { ok: false, why: "no answer key" };
  const match = options.find((o) => o.toLowerCase() === answer.toLowerCase());
  if (!match) return { ok: false, why: "the key is not one of the options" };
  return { ok: true, answer: match };
}

const loadedQuestions = new Map();
const pending = [];
const skipped = {};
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
      grammarTopics.push({ topic, source_lesson: row.lesson });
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
  const list = loadedQuestions.get(key) || [];
  list.push({
    stem: String(row.question || "").trim(),
    options: row.options.map((o) => String(o).trim()),
    correct: check.answer,
    type: row.type === "complete_text_blanks" ? "complete" : row.type === "passage" ? "passage" : "mcq",
    passage: "",
    explanation: String(row.print_note || "").trim(),
    source: questionSource(row),
  });
  loadedQuestions.set(key, list);
}

// ——— the file ———
const rows = [];
for (let i = 0; i < lessons.length; i += 1) {
  const slot = i + 1;
  const words = [...(entries.get(slot) || new Map()).values()];
  const questions = loadedQuestions.get(`vocabulary:${slot}`) || [];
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
  rows.push({
    branch: "grammar",
    unit: unitNumber,
    slot: i + 1,
    title: `Grammar Lesson ${i + 1} — ${t.topic}`,
    source_lesson: t.source_lesson,
    words: [],
    questions: loadedQuestions.get(`grammar:${i + 1}`) || [],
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
if (pendingPath) writeFileSync(pendingPath, `${JSON.stringify(pending, null, 2)}\n`);

// ——— the report ———
const allWords = rows.flatMap((r) => r.words);
const questionsLoaded = rows.reduce((n, r) => n + r.questions.length, 0);
const has = (w, field) => Array.isArray(w[field]) ? w[field].length > 0 : !!w[field];
const tally = {
  words: allWords.length,
  definition: allWords.filter((w) => has(w, "definition")).length,
  synonyms: allWords.filter((w) => has(w, "synonyms")).length,
  antonyms: allWords.filter((w) => has(w, "antonyms")).length,
  antonyms_arabic: allWords.filter((w) => has(w, "antonyms_arabic")).length,
  collocations: allWords.filter((w) => has(w, "collocations")).length,
  family: allWords.filter((w) => has(w, "family")).length,
  bare: allWords.filter((w) => !has(w, "definition") && !has(w, "synonyms") && !has(w, "antonyms") && !has(w, "collocations") && !has(w, "family")).length,
  without_pos: allWords.filter((w) => !w.pos).length,
};
console.log(`Wrote ${outPath}`);
console.log(`  unit ${unitNumber}: ${rows.length} lessons`);
for (const r of rows) {
  console.log(`  ${r.branch.padEnd(10)} slot ${r.slot}  ${String(r.words.length).padStart(3)} words  ${String(r.questions.length).padStart(3)} questions  ${r.title}`);
}
console.log(`  words: ${tally.words}`);
console.log(`    with a definition:   ${tally.definition}`);
console.log(`    with synonyms:       ${tally.synonyms}`);
console.log(`    with antonyms:       ${tally.antonyms} (Arabic ${tally.antonyms_arabic})`);
console.log(`    with collocations:   ${tally.collocations}`);
console.log(`    with a family:       ${tally.family}`);
console.log(`    with no part of speech: ${tally.without_pos}`);
console.log(`    nothing beyond word + meaning: ${tally.bare}`);
// Spellings that are one word written two ways, and spellings that look alike
// but are not the same word: both are reported so nothing merges unseen.
const sameSpellingApart = [];
{
  const byLesson = new Map();
  for (const r of rows) for (const w of r.words) {
    const k = `${r.branch}:${r.unit}:${r.slot}`;
    if (!byLesson.has(k)) byLesson.set(k, []);
    byLesson.get(k).push(w);
  }
  for (const list of byLesson.values()) {
    const groups = new Map();
    for (const w of list) {
      const key = normWord(w.word);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(w);
    }
    for (const [, group] of groups) {
      if (group.length < 2) continue;
      for (let i = 0; i < group.length; i += 1) {
        for (let j = i + 1; j < group.length; j += 1) {
          sameSpellingApart.push({
            word: group[i].word,
            a: `${group[i].pos || "—"} / ${group[i].meaning}`,
            b: `${group[j].pos || "—"} / ${group[j].meaning}`,
          });
        }
      }
    }
  }
}
console.log(`  questions loaded: ${questionsLoaded}; held back: ${pending.length}`);
console.log(`  same spelling kept apart as different entries: ${sameSpellingApart.length}`);
for (const p of sameSpellingApart.slice(0, 10)) console.log(`    "${p.word}": ${p.a}  ⟂  ${p.b}`);
if (mergedSpellings.length) {
  console.log(`  rows merged as one word written differently: ${mergedSpellings.length}`);
  for (const m of mergedSpellings.slice(0, 12)) console.log(`    "${m.word}" (lesson ${m.lesson}) kept "${m.a}", absorbed "${m.b}" from ${m.from}`);
}
for (const [why, n] of Object.entries(skipped)) if (n) console.log(`    ${n} × ${why}`);
if (orphanCollocations.length) console.log(`  collocations with no head word: ${orphanCollocations.length}`);
if (conflicts.length) {
  console.log(`  rows that disagreed (first value kept): ${conflicts.length}`);
  for (const c of conflicts.slice(0, 20)) {
    console.log(`    "${c.word}" (lesson ${c.lesson}) ${c.field}: kept "${c.kept}", ignored "${c.ignored}" from ${c.from}`);
  }
}
if (pendingPath) console.log(`  pending question rows written to ${pendingPath}`);
