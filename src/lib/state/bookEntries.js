/**
 * The book's words, shaped as ordinary word entries.
 *
 * They go into the section's own list and open the site's own zoom card, so a
 * book word is read exactly like a word he added himself. Their ids are prefixed
 * "book:" so nothing can mistake one for his: his own studied list, his counts
 * and his SRS never see them, and their progress lives in bookProgress.js.
 */
import book from "../../data/elMoasser/book.json";
import { bookWordKey } from "./bookProgress";

const PREFIX = "book:";

export function isBookEntryId(id) {
  return typeof id === "string" && id.startsWith(PREFIX);
}

/** The book progress key behind an entry id. */
export function bookKeyFromId(id) {
  return isBookEntryId(id) ? id.slice(PREFIX.length) : id;
}

function splitExample(text) {
  const parts = String(text || "").split(/\s+[—–-]\s+/);
  if (parts.length >= 2) return { en: parts[0].trim(), ar: parts.slice(1).join(" — ").trim() };
  return { en: String(text || "").trim(), ar: "" };
}

function toEntry(word, lesson) {
  const senses = (word.senses || []).map((s) => ({
    pos: s.pos || "",
    meaning: s.meaning || "",
    definition: s.definition || "",
    synonyms: s.synonyms || [],
    antonyms: s.antonyms || [],
    antonyms_arabic: s.antonyms_arabic || [],
  }));
  const first = senses[0] || {};
  const examples = (word.collocations || []).map((c) => splitExample(c).en).filter(Boolean);
  return {
    // The id the card and the zoom card use; the book key is what its progress
    // is stored under.
    id: `${PREFIX}${bookWordKey({ unit: lesson.unit, branch: lesson.branch, slot: lesson.slot, word: word.word })}`,
    word: word.word,
    pos: first.pos || "",
    meaning: first.meaning || "",
    definition: first.definition || "",
    synonyms: senses.flatMap((s) => s.synonyms || []),
    antonyms: senses.flatMap((s) => s.antonyms || []),
    example: examples[0] || "",
    examples,
    senses,
    // Marks where it came from, for anything that wants to show it.
    bookType: word.type || "",
    bookUnit: lesson.unit,
    bookLesson: lesson.title,
    bookSection: lesson.section || "",
  };
}

/** Every book word of a unit, optionally narrowed to the book's section/lesson. */
export function bookEntriesFor({ unit, sectionLetter = "", lessonLabel = "" } = {}) {
  const out = [];
  for (const lesson of book.lessons || []) {
    if (Number(lesson.unit) !== Number(unit)) continue;
    if (sectionLetter && String(lesson.section || "") !== String(sectionLetter)) continue;
    if (lessonLabel && String(lesson.lesson_label || "") !== String(lessonLabel)) continue;
    for (const w of lesson.words || []) out.push(toEntry(w, lesson));
  }
  return out;
}

/** How many book words a unit (or a unit's section) holds, without building them. */
export function bookWordCount({ unit, sectionLetter = "" } = {}) {
  let n = 0;
  for (const lesson of book.lessons || []) {
    if (Number(lesson.unit) !== Number(unit)) continue;
    if (sectionLetter && String(lesson.section || "") !== String(sectionLetter)) continue;
    n += (lesson.words || []).length;
  }
  return n;
}

/** Book units the file holds, in order. */
export function bookUnits() {
  const nums = new Set();
  for (const l of book.lessons || []) if ((l.words || []).length) nums.add(Number(l.unit));
  return [...nums].sort((a, b) => a - b);
}

/** The book's section letters and lesson labels for a unit. */
export function bookStructureFor(unit) {
  const sections = new Map();
  for (const l of book.lessons || []) {
    if (Number(l.unit) !== Number(unit)) continue;
    if (!(l.words || []).length) continue;
    const key = l.section || "";
    if (!sections.has(key)) sections.set(key, []);
    sections.get(key).push({ label: l.lesson_label || "", title: l.title, slot: l.slot });
  }
  return [...sections.entries()].map(([letter, lessons]) => ({ letter, lessons }));
}
