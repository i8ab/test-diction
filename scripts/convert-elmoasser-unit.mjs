#!/usr/bin/env node
/**
 * Turn one extracted El-Moasser unit, plus its answer key, into the book file
 * the app ships.
 *
 *   node scripts/convert-elmoasser-unit.mjs <extracted.json> --key <answer-key.json> \
 *        [--out src/data/elMoasser/book.json] [--pending FILE]
 *
 * Two things this is careful about.
 *
 * Words. A word is one entry per headword, holding every sense the book prints
 * for it: "play" as a verb and as a noun is one word with two senses. Two rows
 * merge into one sense only when the spelling, the part of speech and the Arabic
 * meaning all agree; the same spelling with a different part of speech or a
 * different meaning is a second sense, not a second word. Spelling is compared
 * with trailing punctuation, doubled spaces, Arabic diacritics and invisible
 * direction marks ignored, so one word written two ways still merges; it is
 * shown as the book prints it.
 *
 * Questions. A question loads only when the key gives an answer that is one of
 * its four printed options. A contested row, or a row with no key, is held back
 * with its page, section and number, never guessed. A question whose stem is not
 * printed wording ("only one sentence is correct" groups) loads with an empty
 * stem: the four sentences are the options and the screen shows no empty line.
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
  console.error("Usage: node scripts/convert-elmoasser-unit.mjs <extracted.json> --key <answer-key.json> [--out FILE] [--pending FILE]");
  process.exit(1);
}
const outPath = flag("out", "src/data/elMoasser/book.json");
const keyPath = flag("key", "");
// A row the key left contested, settled by him: --settle "1.2|32|8|Being a footballer, …"
const settled = new Map();
for (let i = 0; i < args.length; i += 1) {
  if (args[i] !== "--settle" || !args[i + 1]) continue;
  const [lesson, page, number, ...rest] = args[i + 1].split("|");
  const answer = rest.join("|").trim();
  if (lesson && page && number && answer) {
    settled.set(`${lesson}|${Number(page)}|${String(number)}`, answer);
  }
}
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

// The book's own sections: the structure map prints "SECTION A : … — LESSON 1.1 …".
// Walk the structure map in page order and carry the section heading forward:
// a lesson belongs to the last SECTION heading printed before it.
const sectionOfLesson = new Map();
let currentSection = "";
for (const row of Array.isArray(data.structure) ? data.structure : []) {
  const heading = String(row.heading || "");
  const sec = heading.match(/SECTION\s+([A-Z])\b/i);
  if (sec) currentSection = sec[1].toUpperCase();
  const lesson = row.lesson ? String(row.lesson).replace(/\s+/g, "") : "";
  if (lesson && currentSection && !sectionOfLesson.has(lesson)) {
    sectionOfLesson.set(lesson, currentSection);
  }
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

/**
 * The one line the screen shows as the reason, cleaned for reading.
 *
 * Notes about the scan are not the reason: that a page was missing, that a rule
 * was not printed, that an answer rests on a standard rule. He should read the
 * rule, not the state of the file. Those sentences are dropped; the rule stays.
 */
function cleanExplanation(value) {
  const text = String(value || "")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return "";
  const sentences = text.split(/(?<=[.!؟])\s+/);
  const kept = sentences.filter((line) => {
    const t = line.toLowerCase();
    if (/not in the file|pages? \d+[-–]\d+ (?:are|is) not|missing page|not printed|standard rule|rule pages/.test(t)) return false;
    return true;
  });
  return kept
    .join(" ")
    .replace(/\s+([,;:])/g, "$1")
    .replace(/[\s·|,;:]+$/g, "")
    .replace(/\.\.+/g, ".")
    .trim();
}

/** The heading the book prints above an exercise: "Exercise On Vocabulary · 1 Key vocabulary". */
function bookInstruction(row) {
  const parts = String(row.section || "")
    .split("|")
    .map((x) => x.trim())
    .filter(Boolean)
    // Unit 5 prints three different cloze texts that all carry the internal
    // label "Text A". That label identifies nothing on screen, so it is dropped;
    // the page in the source line is what tells the texts apart.
    .filter((x) => !/^text\s+[A-Z]$/i.test(x));
  const joined = parts.length > 1 ? parts.slice(1).join(" · ") : parts[0] || "";
  return joined.replace(/\s*·\s*Text\s+[A-Z]\b/gi, "").trim();
}

function questionSource(row) {
  const page = row.book_page ? `p.${row.book_page}` : row.pdf_page ? `PDF ${row.pdf_page}` : "no page";
  const section = row.section ? ` · ${row.section}` : "";
  const number = row.number != null ? ` · Q${row.number}` : "";
  return `${page}${section}${number}`;
}

function splitList(value) {
  if (Array.isArray(value)) return value.map((v) => String(v || "").trim()).filter(Boolean);
  const text = String(value || "").trim();
  if (!text) return [];
  return text
    .split(/[,،]|\s+[-–—]\s+/)
    .map((v) => v.trim())
    .filter(Boolean);
}

/** How a word is compared, never how it is shown. */
function normWord(value) {
  return String(value || "")
    .normalize("NFC")
    .replace(/[\u0640]/g, "")
    .replace(/[\u200B-\u200F\u202A-\u202E\u061C]/g, "")
    .replace(/[\u064B-\u0652\u0670\u06D6-\u06ED]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.،,;:]+$/g, "")
    .trim()
    .toLowerCase();
}
const normText = normWord;
function normPos(value) {
  return String(value || "").trim().toLowerCase().replace(/\.+$/g, "").replace(/\s+/g, " ");
}

// ——— vocabulary: one entry per headword, with senses ———
const NOTE_HEAD = /^Language Notes:\s*(.+)$/;
const headwords = new Map(); // slot → Map(normWord → {word, senses:Map, collocations:[], family:[], source})
const familyOf = new Map();
const collocationsOf = new Map();
const conflicts = [];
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
  const word = String(row.word || "").trim().replace(/[.،,;:]+$/g, "").trim();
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
  if (isCollocation) {
    bucket(collocationsOf, slot, head).push(`${word} — ${meaning}`);
    continue;
  }

  if (!headwords.has(slot)) headwords.set(slot, new Map());
  const byWord = headwords.get(slot);
  const key = normWord(word);
  let entry = byWord.get(key);
  if (!entry) {
    entry = { word, senses: new Map(), collocations: [], family: [], source: wordSource(row), type: set };
    byWord.set(key, entry);
  }
  const cleanPos = normPos(pos) === "collocation" ? "" : pos;
  const senseKey = `${normPos(cleanPos)}|${normText(meaning)}`;
  const sense = {
    pos: cleanPos,
    meaning,
    definition: String(row.definition || "").trim(),
    synonyms: splitList(row.synonyms),
    antonyms: splitList(row.antonyms),
    antonyms_arabic: splitList(row.antonyms_arabic),
  };
  const prevSense = entry.senses.get(senseKey);
  if (!prevSense) {
    entry.senses.set(senseKey, sense);
  } else {
    if (entry.word !== word) mergedSpellings.push({ word, kept: entry.word, lesson: row.lesson });
    if (prevSense.pos && sense.pos && normPos(prevSense.pos) !== normPos(sense.pos)) {
      conflicts.push({ word, lesson: row.lesson, field: "pos", kept: prevSense.pos, ignored: sense.pos });
    }
    if (prevSense.meaning && sense.meaning && normText(prevSense.meaning) !== normText(sense.meaning)) {
      conflicts.push({ word, lesson: row.lesson, field: "meaning", kept: prevSense.meaning, ignored: sense.meaning });
    }
    if (!prevSense.definition && sense.definition) prevSense.definition = sense.definition;
    for (const field of ["synonyms", "antonyms", "antonyms_arabic"]) {
      if (sense[field].length) prevSense[field] = [...new Set([...prevSense[field], ...sense[field]])];
    }
  }
  if (Array.isArray(row.collocations) && row.collocations.length) {
    entry.collocations = [...new Set([...entry.collocations, ...row.collocations.map((c) => String(c).trim()).filter(Boolean)])];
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

function headEntry(slot, head) {
  const byWord = headwords.get(slot);
  if (!byWord) return null;
  return byWord.get(normWord(head)) || null;
}
for (const [slot, byHead] of familyOf) {
  for (const [head, members] of byHead) {
    const entry = headEntry(slot, head);
    if (entry) entry.family = [...entry.family, ...members];
  }
}
for (const [slot, byHead] of collocationsOf) {
  for (const [head, list] of byHead) {
    const entry = headEntry(slot, head);
    if (entry) entry.collocations = [...new Set([...entry.collocations, ...list])];
  }
}

// ——— questions, from the answer key ———
const pending = [];
const skipped = {};
const grammarTopics = [];
const loadedQuestions = new Map();
let keyRows = 0;
let unmatched = 0;
let typedLoaded = 0;

if (keyPath) {
  const key = JSON.parse(readFileSync(keyPath, "utf8"));
  const extraction = Array.isArray(data.questions) ? data.questions : [];
  // The extraction files do not all carry the same page fields, so match on the
  // most specific key that exists: full, then without the page, then number only.
  const byId = new Map();
  const byLoose = new Map();
  const byQuestion = new Map();
  for (const r of extraction) {
    byId.set(`${r.lesson}|${r.pdf_page}|${r.section}|${r.number}`, r);
    byLoose.set(`${r.lesson}|${r.section}|${r.number}`, r);
    if (r.question) byQuestion.set(`${r.lesson}|${String(r.question).trim()}`, r);
  }
  // The key files name their row list differently: "answers" in unit 1,
  // "key" in the later units.
  const keyRowsIn = Array.isArray(key.answers) ? key.answers : Array.isArray(key.key) ? key.key : [];
  for (const row of keyRowsIn) {
    keyRows += 1;
    const id = `${row.lesson}|${row.pdf_page}|${row.section}|${row.number}`;
    const looseId = `${row.lesson}|${row.section}|${row.number}`;
    const found =
      byId.get(id) ||
      byLoose.get(looseId) ||
      byQuestion.get(`${row.lesson}|${String(row.question || "").trim()}`) ||
      null;
    if (!found) unmatched += 1;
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
    // The options may live in the key or only in the extraction, depending on
    // the unit; take them from whichever has them.
    const optionSource = Array.isArray(row.options) && row.options.length ? row.options : (found && found.options) || [];
    const options = (Array.isArray(optionSource) ? optionSource : []).map((o) => String(o || "").trim());
    const settledAnswer = settled.get(`${row.lesson}|${Number(row.pdf_page)}|${String(row.number)}`);
    // A key may give the answer as an option letter ("b") with the text beside
    // it in answer_text, or as the text itself.
    const letter = row.answer == null ? "" : String(row.answer).trim();
    const answerFromLetter = /^[a-d]$/i.test(letter) ? options["abcd".indexOf(letter.toLowerCase())] || "" : "";
    const answer =
      settledAnswer ||
      answerFromLetter ||
      (row.answer_text && String(row.answer_text).trim()) ||
      (/^[a-d]$/i.test(letter) ? "" : letter);
    if (options.length !== 4 || options.some((o) => !o)) {
      // Not multiple choice. The key answers these (find the word in the text,
      // complete with the right form, complete the text), so they load as typed
      // questions: he writes the answer and it is checked against the key.
      const extractionRow = found || {};
      if (!answer) {
        skipped["open-ended with no answer"] = (skipped["open-ended with no answer"] || 0) + 1;
        pending.push({ ...row, skipped_because: "open-ended with no answer" });
        continue;
      }
      const typedList = loadedQuestions.get(`${branch}:${slot}`) || [];
      typedList.push({
        stem: String(row.question || "").trim(),
        options: [],
        correct: answer,
        type: "typed",
        // The passage a find-in-the-text question refers to, as the book prints
        // it; for the others the stem is already the text with numbered blanks.
        passage: String(extractionRow.text_to_search || "").trim(),
        explanation: cleanExplanation(row.basis),
        source: questionSource(row),
        instruction: bookInstruction(row),
      });
      loadedQuestions.set(`${branch}:${slot}`, typedList);
      typedLoaded += 1;
      continue;
    }
    if (!answer) {
      skipped[row.status === "contested" ? "contested, no answer" : "no answer key"] =
        (skipped[row.status === "contested" ? "contested, no answer" : "no answer key"] || 0) + 1;
      pending.push({ ...row, skipped_because: row.status === "contested" ? "contested, no answer" : "no answer key" });
      continue;
    }
    const match = options.find((o) => o.toLowerCase() === answer.toLowerCase());
    if (!match) {
      skipped["the key is not one of the options"] = (skipped["the key is not one of the options"] || 0) + 1;
      pending.push({ ...row, skipped_because: "the key is not one of the options" });
      continue;
    }
    const list = loadedQuestions.get(`${branch}:${slot}`) || [];
    list.push({
      // A stem the book does not print (the "only one sentence is correct"
      // groups) stays empty: the four sentences are the options, and the screen
      // shows no empty question line.
      stem: String(row.question || "").trim(),
      options,
      correct: match,
      type: row.type === "complete_text_blanks" ? "complete" : row.type === "passage" ? "passage" : "mcq",
      passage: "",
      // A row he settled reads as an ordinary answered question: no note about
      // it having been contested, and nothing that calls the other option wrong.
      explanation: settledAnswer ? "" : cleanExplanation(row.basis || row.print_note),
      source: questionSource(row),
      instruction: bookInstruction(row),
    });
    loadedQuestions.set(`${branch}:${slot}`, list);
  }
} else {
  console.error("No --key file: writing words only, with no questions.");
}

// ——— the file ———
const rows = [];
for (let i = 0; i < lessons.length; i += 1) {
  const slot = i + 1;
  const words = [...(headwords.get(slot) || new Map()).values()].map((e) => ({
    word: e.word,
    // The book's own list the word was printed in. Kept as data; the screen
    // shows one continuous list, with this printed beside the word.
    type: e.type || "",
    senses: [...e.senses.values()],
    collocations: e.collocations,
    family: e.family,
    source: e.source,
  }));
  const questions = loadedQuestions.get(`vocabulary:${slot}`) || [];
  if (!words.length && !questions.length) continue;
  rows.push({
    branch: "vocabulary",
    unit: unitNumber,
    slot,
    title: `Lesson ${slot} — ${lessons[i].name}`,
    source_lesson: lessons[i].key,
    lesson_label: lessons[i].key,
    section: sectionOfLesson.get(lessons[i].key) || "",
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
    section: sectionOfLesson.get(t.source_lesson) || "",
    words: [],
    questions: loadedQuestions.get(`grammar:${i + 1}`) || [],
  });
}

// One file holds every unit. Converting a unit replaces that unit's lessons and
// leaves the others exactly as they are, so units are loaded one at a time.
let existing = [];
let unitTitles = {};
try {
  const prev = JSON.parse(readFileSync(outPath, "utf8"));
  if (Array.isArray(prev.lessons)) existing = prev.lessons.filter((l) => Number(l.unit) !== unitNumber);
  if (prev.unit_titles && typeof prev.unit_titles === "object") unitTitles = prev.unit_titles;
} catch (_) {
  existing = [];
}
unitTitles[unitNumber] = (data.unit && data.unit.title) || "";

const book = {
  version: 2,
  source: "El-Moasser, the book's own exercises",
  unit_titles: unitTitles,
  lessons: [...existing, ...rows].sort((a, b) => Number(a.unit) - Number(b.unit) || a.branch.localeCompare(b.branch) || a.slot - b.slot),
};
mkdirSync(path.dirname(outPath), { recursive: true });
writeFileSync(outPath, `${JSON.stringify(book, null, 2)}\n`);
if (pendingPath) writeFileSync(pendingPath, `${JSON.stringify(pending, null, 2)}\n`);

// ——— the report ———
const allWords = rows.flatMap((r) => r.words);
const questionsLoaded = rows.reduce((n, r) => n + r.questions.length, 0);
const senseHas = (w, field) => w.senses.some((s) => (Array.isArray(s[field]) ? s[field].length > 0 : !!s[field]));
const tally = {
  words: allWords.length,
  senses: allWords.reduce((n, w) => n + w.senses.length, 0),
  multiSense: allWords.filter((w) => w.senses.length > 1).length,
  definition: allWords.filter((w) => senseHas(w, "definition")).length,
  synonyms: allWords.filter((w) => senseHas(w, "synonyms")).length,
  antonyms: allWords.filter((w) => senseHas(w, "antonyms")).length,
  collocations: allWords.filter((w) => w.collocations.length).length,
  family: allWords.filter((w) => w.family.length).length,
  bare: allWords.filter((w) => !senseHas(w, "definition") && !senseHas(w, "synonyms") && !senseHas(w, "antonyms") && !w.collocations.length && !w.family.length).length,
  withoutPos: allWords.filter((w) => w.senses.every((s) => !s.pos)).length,
};
console.log(`Wrote ${outPath}`);
console.log(`  unit ${unitNumber}: ${rows.length} lessons`);
for (const r of rows) {
  console.log(`  ${r.branch.padEnd(10)} slot ${r.slot}  ${String(r.words.length).padStart(3)} words  ${String(r.questions.length).padStart(3)} questions  ${r.title}`);
}
console.log(`  words: ${tally.words} (${tally.senses} senses, ${tally.multiSense} words with more than one sense)`);
console.log(`    with a definition: ${tally.definition}; synonyms: ${tally.synonyms}; antonyms: ${tally.antonyms}; collocations: ${tally.collocations}; family: ${tally.family}`);
console.log(`    no part of speech: ${tally.withoutPos}; nothing beyond word + meaning: ${tally.bare}`);
console.log(`  questions loaded: ${questionsLoaded} (${questionsLoaded - typedLoaded} multiple choice, ${typedLoaded} typed) from ${keyRows} key rows, ${unmatched} unmatched to the extraction`);
if (settled.size) console.log(`  settled by him: ${settled.size}`);
for (const [why, n] of Object.entries(skipped)) console.log(`    held back: ${n} × ${why}`);
if (pendingPath) console.log(`  pending rows written to ${pendingPath}`);
if (mergedSpellings.length) console.log(`  spellings merged as one word written differently: ${mergedSpellings.length}`);
if (conflicts.length) console.log(`  fields that disagreed inside one sense (first kept): ${conflicts.length}`);
