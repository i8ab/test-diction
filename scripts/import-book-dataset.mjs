/**
 * Builds the app's book file from the extracted dataset, one file per unit.
 *
 *   node scripts/import-book-dataset.mjs /downloads/unit1_dataset-*.json ...
 *
 * The dataset's shape is unit -> lesson -> one flat list of words, one entry per
 * headword per part of speech, every printed meaning of that part of speech
 * inside the entry, derivatives inside the entry, and no sections or sub-groups.
 * The app keeps its own envelope (lessons[] with branch/unit/slot/questions)
 * because the quiz and the lesson rows already read that; only the content
 * changes. No meaning is deduplicated here: the extractor decides what is one
 * meaning, this file only carries it across.
 */
import fs from "node:fs";
import path from "node:path";

const OUT = "src/data/elMoasser/book.json";

function text(v) {
  return typeof v === "string" ? v.trim() : "";
}

function lessonWords(words) {
  // Nothing is dropped here. An entry is identified by its headword plus its
  // part of speech inside its lesson; a row that arrives without meanings, or
  // without a part of speech, is carried across as it is and counted, because a
  // silent drop is how a word disappears from the book without anyone seeing it.
  return (words || []).map((w) => ({
    word: text(w.word),
    part_of_speech: text(w.part_of_speech || w.pos),
    // A meaning carries the headword's Arabic alone plus the glosses the book
    // printed for it. The card prints the headword once and the glosses with
    // it, so nothing is repeated.
    meanings: (w.meanings || []).map((m) => ({
      arabic: text(m.arabic),
      arabic_glosses: (Array.isArray(m.arabic_glosses) ? m.arabic_glosses : []).map(text).filter(Boolean),
      definition: text(m.definition),
      synonyms: text(m.synonyms),
      antonyms: text(m.antonyms),
      antonyms_arabic: text(m.antonyms_arabic),
      collocations: (Array.isArray(m.collocations) ? m.collocations : typeof m.collocations === "string" ? [m.collocations] : []).map((c) =>
        typeof c === "string" ? c : [text(c.collocation), text(c.arabic)].filter(Boolean).join(" — ")
      ).filter(Boolean),
      printed_glosses: (Array.isArray(m.printed_glosses) ? m.printed_glosses : []).map(text).filter(Boolean),
      book_pages: Array.isArray(m.book_pages) ? m.book_pages : [],
      printed_tables: Array.isArray(m.printed_tables) ? m.printed_tables : [],
    })),
    sets: (w.sets || []).map(text).filter(Boolean),
    // The family line: the derived forms that used to be cards of their own.
    // Their Arabic arrives either as one string or as a list of them, and a
    // form that only carries meanings still has Arabic in the first meaning -
    // dropping that would print a family line with no Arabic beside a word.
    derivatives: (w.derivatives || []).map((d) => {
      const list = Array.isArray(d.arabic) ? d.arabic.map(text).filter(Boolean) : [];
      const firstMeaning = (d.meanings || [])[0];
      const arabic = list.length
        ? list.join(" - ")
        : text(d.arabic) || text(firstMeaning && firstMeaning.arabic);
      return {
        word: text(d.word),
        part_of_speech: text(d.part_of_speech || d.pos),
        arabic,
        source: text(d.source),
        book_page: d.book_page ?? null,
      };
    }).filter((d) => d.word),
    collocations: (w.collocations || []).map((c) =>
      typeof c === "string" ? c : [text(c.collocation), text(c.arabic)].filter(Boolean).join(" — ")
    ).filter(Boolean),
    book_pages: Array.isArray(w.book_pages) ? w.book_pages : [],
  }));
}

function toQuestion(q) {
  const options = (q.options || []).map((o) => String(o || "").trim());
  let answer = text(q.answer);
  // Some rows print the answer as the option's letter. The app compares the
  // answer with the options themselves, so the letter is resolved here.
  const letter = answer.toLowerCase();
  if (options.length && /^[a-d]$/.test(letter)) {
    const idx = letter.charCodeAt(0) - 97;
    if (options[idx]) answer = options[idx];
  }
  const isTyped = String(q.type || "").toLowerCase() === "typed" || !options.length;
  return {
    stem: text(q.question || q.stem),
    options: isTyped ? [] : options,
    correct: answer,
    type: isTyped ? "typed" : "mcq",
    passage: "",
    explanation: text(q.basis),
    source: q.basis_page ? `p.${q.basis_page}` : "",
    instruction: text(q.instruction) || text(q.exercise),
    // The grammar name the picker shows, the banner the book prints over the
    // exercise, and whether that name is printed in the book or read off the
    // content. Vocabulary rows carry none of these.
    grammar_topic: text(q.grammar_topic),
    grammar_heading: text(q.grammar_heading),
    grammar_topic_source: text(q.grammar_topic_source),
    branch: text(q.branch) || "vocabulary",
    book_page: q.book_page ?? null,
    number: q.number ?? null,
  };
}

const files = process.argv.slice(2);
if (!files.length) {
  console.error("usage: node scripts/import-book-dataset.mjs <unit json>...");
  process.exit(1);
}

const units = files.map((f) => JSON.parse(fs.readFileSync(f, "utf8")));
units.sort((a, b) => Number(a.unit.number) - Number(b.unit.number));

const lessons = [];
const unitTitles = {};
for (const u of units) {
  const unitNumber = Number(u.unit.number);
  unitTitles[unitNumber] = text(u.unit.title);
  const byLesson = new Map();
  for (const q of u.questions || []) {
    const key = text(q.lesson);
    if (!byLesson.has(key)) byLesson.set(key, []);
    byLesson.get(key).push(toQuestion(q));
  }
  (u.lessons || []).forEach((l, i) => {
    const rows = byLesson.get(text(l.lesson)) || [];
    const vocabulary = rows.filter((q) => (q.branch || "vocabulary") === "vocabulary");
    const grammar = rows.filter((q) => q.branch === "grammar");
    const base = {
      unit: unitNumber,
      slot: i + 1,
      title: text(l.name),
      lesson_label: text(l.lesson),
      section: "",
    };
    // The app keeps vocabulary and grammar as two separate branches of the same
    // lesson slot, so a lesson is written as one row per branch: the words and
    // the vocabulary questions in one, the grammar questions in the other. A
    // single row tagged vocabulary would have hidden 674 grammar questions.
    lessons.push({ ...base, branch: "vocabulary", words: lessonWords(l.words), questions: vocabulary });
    if (grammar.length) {
      lessons.push({ ...base, branch: "grammar", words: [], questions: grammar });
    }
  });
}

const out = {
  version: 3,
  source: "El-Moasser, extracted dataset",
  unit_titles: unitTitles,
  lessons,
};

fs.writeFileSync(OUT, JSON.stringify(out, null, 1));

const words = lessons.reduce((n, l) => n + l.words.length, 0);
const questions = lessons.reduce((n, l) => n + l.questions.length, 0);
const noMeanings = [];
const noPos = [];
const badQuestions = [];
for (const l of lessons) {
  for (const w of l.words) {
    if (!w.meanings.length) noMeanings.push(`u${l.unit} ${l.lesson_label} ${w.word}`);
    if (!w.part_of_speech) noPos.push(`u${l.unit} ${l.lesson_label} ${w.word}`);
  }
  for (const q of l.questions) {
    const ok = q.type === "typed" ? !!q.correct : (q.options.length === 4 && q.options.includes(q.correct));
    if (!ok) badQuestions.push(`u${l.unit} ${l.lesson_label} #${q.number}`);
  }
}
const sourceWords = units.reduce((n, u) => n + (u.lessons || []).reduce((m, l) => m + (l.words || []).length, 0), 0);
const sourceQuestions = units.reduce((n, u) => n + (u.questions || []).length, 0);
const report = {
  lessons: lessons.length,
  source_words: sourceWords,
  words_written: words,
  words_dropped: sourceWords - words,
  words_without_meanings: noMeanings.length,
  words_without_part_of_speech: noPos.length,
  source_questions: sourceQuestions,
  questions_written: questions,
  questions_dropped: sourceQuestions - questions,
  questions_that_would_not_load: badQuestions.length,
  samples: {
    no_meanings: noMeanings.slice(0, 10),
    no_pos: noPos.slice(0, 10),
    bad_questions: badQuestions.slice(0, 10),
  },
  out: OUT,
};
console.log(JSON.stringify(report, null, 1));
if (report.words_dropped > 0 || report.questions_dropped > 0) {
  console.error("FAILED: entries were dropped on the way in - nothing was hidden, the counts above say which.");
  process.exit(1);
}
