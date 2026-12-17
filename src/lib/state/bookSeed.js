/**
 * The book's words, written into his word store as his own words are.
 *
 * A book word is an ordinary entry: same shape, same list, same card, same
 * edit and delete path, counted by the same code. Nothing here is a display
 * layer - this file only builds the entries once and hands them to the normal
 * save path, and afterwards they live in the store like any word he typed.
 *
 * Rules that shape the output:
 * - One entry per headword per part of speech. Two rows of the same word with
 *   the same part of speech become one entry holding both meanings, so the card
 *   never repeats "adj" down the page.
 * - Each entry carries its own derivatives (the word family) inside it.
 * - The book divides by unit, then lesson. No sections, and nothing between a
 *   lesson and its words.
 * - An entry's id is derived from where it sits in the book, so a re-run never
 *   duplicates one, and an entry he edits keeps its id and his edit.
 */
import book from "../../data/elMoasser/book.json";

export const BOOK_ADDED_BY = "book";

/** Stable id: the book's own address of a headword and its part of speech. */
export function bookEntryId({ unit, slot, word, pos }) {
  const slug = String(word || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `book:u${unit}:l${slot}:${slug}:${String(pos || "unclassified").trim().toLowerCase() || "unclassified"}`;
}

/** The lesson tag book words carry: the book's unit and lesson, nothing else. */
export function bookLessonId({ unit, slot }) {
  return `book:u${unit}:l${slot}`;
}

function firstText(...values) {
  for (const v of values) {
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return "";
}

/** A word row, whichever of the two book shapes it arrived in. */
function normalizeWord(raw) {
  const word = firstText(raw.word, raw.headword, raw.term);
  const sensesIn = Array.isArray(raw.senses) && raw.senses.length
    ? raw.senses
    : Array.isArray(raw.meanings) && raw.meanings.length
      ? raw.meanings.map((m) => (typeof m === "string" ? { meaning: m } : m))
      : [{ pos: raw.pos, meaning: raw.meaning, definition: raw.definition }];
  const senses = sensesIn.map((s) => ({
    pos: firstText(s.pos, raw.pos),
    meaning: firstText(s.meaning, s.arabic, s.ar),
    definition: firstText(s.definition, s.english),
    synonyms: Array.isArray(s.synonyms) ? s.synonyms.filter(Boolean) : [],
    antonyms: Array.isArray(s.antonyms) ? s.antonyms.filter(Boolean) : [],
    antonyms_arabic: Array.isArray(s.antonyms_arabic) ? s.antonyms_arabic.filter(Boolean) : [],
  }));
  const derivatives = (raw.family || raw.derivatives || []).map((d) =>
    typeof d === "string" ? { word: d } : { word: firstText(d.word), pos: firstText(d.pos), meaning: firstText(d.meaning) }
  ).filter((d) => d.word);
  return { word, senses, derivatives, examples: Array.isArray(raw.collocations) ? raw.collocations : [] };
}

/** The book's lessons that hold words, in the book's order. */
export function bookLessonPlan() {
  return (book.lessons || [])
    .filter((l) => (l.words || []).length)
    .map((l) => ({
      unit: Number(l.unit),
      slot: Number(l.slot),
      title: firstText(l.title, l.lesson_label, `Lesson ${l.slot}`),
      lessonId: bookLessonId({ unit: Number(l.unit), slot: Number(l.slot) }),
    }));
}

/**
 * The entries the book should contribute, merged the way his own words are:
 * one per headword per part of speech, meanings together inside it.
 *
 * unitIdByNumber maps the book's unit number (1..5) to his own unit id, so the
 * words land in the unit he already has.
 */
export function buildBookEntries({ unitIdByNumber } = {}) {
  const byId = new Map();
  for (const lesson of book.lessons || []) {
    if (!(lesson.words || []).length) continue;
    const unit = Number(lesson.unit);
    const slot = Number(lesson.slot);
    const unitId = unitIdByNumber ? unitIdByNumber.get(unit) || null : null;
    for (const raw of lesson.words) {
      const w = normalizeWord(raw);
      if (!w.word) continue;
      for (const sense of w.senses) {
        if (!sense.meaning) continue;
        const pos = sense.pos || "unclassified";
        const id = bookEntryId({ unit, slot, word: w.word, pos });
        const existing = byId.get(id);
        if (existing) {
          // Same headword, same part of speech, another meaning: same entry.
          const already = existing.senses.some(
            (s) => s.meaning === sense.meaning && s.definition === sense.definition
          );
          if (!already) existing.senses.push({ id: `s${existing.senses.length + 1}`, ...sense });
          if (!existing.meaning) existing.meaning = sense.meaning;
          continue;
        }
        byId.set(id, {
          id,
          word: w.word,
          pos,
          meaning: sense.meaning,
          definition: sense.definition,
          senses: [{ id: "s1", ...sense }],
          synonyms: sense.synonyms || [],
          antonyms: sense.antonyms || [],
          family: w.derivatives,
          examples: w.examples,
          section: "academic",
          unitId,
          // The book's division is unit then lesson. A book word carries no
          // section, so no section chip can divide it.
          lessonId: bookLessonId({ unit, slot }),
          addedBy: BOOK_ADDED_BY,
          addedAt: Date.now(),
          bookUnit: unit,
          bookLesson: slot,
          bookLessonTitle: firstText(lesson.title, lesson.lesson_label),
        });
      }
    }
  }
  return [...byId.values()];
}

const SEEDED_KEY = "twoTongues.bookSeeded.v1";

function readSeeded(accountCode) {
  try {
    const raw = localStorage.getItem(`${SEEDED_KEY}:${accountCode || "guest"}`);
    const parsed = raw ? JSON.parse(raw) : null;
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch (_) {
    return new Set();
  }
}

function writeSeeded(accountCode, ids) {
  try {
    localStorage.setItem(`${SEEDED_KEY}:${accountCode || "guest"}`, JSON.stringify([...ids]));
  } catch (_) {}
}

/**
 * What still has to be written: entries the book wants that are neither in the
 * store nor seeded before. A word he deleted stays deleted, because its id is
 * remembered as seeded and is never offered again.
 */
export function planBookSeed({ entries, unitIdByNumber, accountCode }) {
  const desired = buildBookEntries({ unitIdByNumber });
  const present = new Set((entries || []).map((e) => e.id));
  const seeded = readSeeded(accountCode);
  const missing = desired.filter((e) => !present.has(e.id) && !seeded.has(e.id));
  return { desired, missing };
}

/** Remember the ids now that they are in the store. */
export function markBookSeeded({ accountCode, ids }) {
  if (!ids || !ids.length) return;
  const seeded = readSeeded(accountCode);
  ids.forEach((id) => seeded.add(id));
  writeSeeded(accountCode, seeded);
}
