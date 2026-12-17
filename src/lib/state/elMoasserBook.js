/**
 * The book's own content.
 *
 * The exercises that come from El-Moasser ship with the app, so every device
 * opens the tool with the book already there and nobody has to import anything.
 * What he adds himself is a different thing: those imports stay on his account
 * (see elMoasserSync.js). This module only reads the shipped file and puts the
 * two together.
 *
 * A word is one entry per headword, with every sense the book prints for it:
 * "play" as a verb and as a noun is one word with two senses, not two words.
 */
import raw from "../../data/elMoasser/book.json";
import { BRANCHES, UNIT_IDS, cleanQuestion, questionKey } from "./elMoasser";

function slotId(n) {
  return `lesson-${n}`;
}

function strList(v) {
  return (Array.isArray(v) ? v : []).map((x) => String(x || "").trim()).filter(Boolean);
}

/** One sense of a word, from either the book's shape or an older flat one. */
export function toSense(s) {
  const row = s || {};
  return {
    pos: String(row.pos || "").trim(),
    meaning: String(row.meaning || "").trim(),
    definition: String(row.definition || "").trim(),
    synonyms: strList(row.synonyms),
    antonyms: strList(row.antonyms),
    antonyms_arabic: strList(row.antonyms_arabic),
  };
}

/**
 * One word, with its senses.
 *
 * Accepts both shapes: the book's `{word, senses:[…]}` and the flat
 * `{word, pos, meaning}` a personal import still carries, so an old import and
 * a book word end up the same kind of thing.
 */
export function toHeadword(w) {
  const row = w || {};
  const senses = Array.isArray(row.senses) && row.senses.length
    ? row.senses.map(toSense)
    : [toSense({ pos: row.pos, meaning: row.meaning, definition: row.definition, synonyms: row.synonyms, antonyms: row.antonyms, antonyms_arabic: row.antonyms_arabic })];
  const family = (Array.isArray(row.family) ? row.family : [])
    .map((f) => ({
      word: String((f && f.word) || "").trim(),
      pos: String((f && f.pos) || "").trim(),
      meaning: String((f && f.meaning) || "").trim(),
    }))
    .filter((f) => f.word);
  return {
    word: String(row.word || "").trim(),
    type: String(row.type || "").trim(),
    senses: senses.filter((s) => s.pos || s.meaning || s.definition),
    collocations: strList(row.collocations),
    family,
    source: String(row.source || "").trim(),
  };
}

/** The sense used where one value is enough (a list, a card). */
export function firstSense(w) {
  return (w && w.senses && w.senses[0]) || { pos: "", meaning: "", definition: "" };
}

/**
 * Turn the shipped lesson list into the same shape the picker and the quiz
 * runner already use, so a book lesson and an imported one are the same kind of
 * thing. A row that does not hold up is skipped and reported, never half-loaded.
 */
export function normalizeBookLessons(rows) {
  const state = {};
  for (const b of BRANCHES) state[b.id] = {};
  const problems = [];
  const list = Array.isArray(rows) ? rows : [];
  for (let i = 0; i < list.length; i += 1) {
    const row = list[i] || {};
    const where = `Lesson row ${i + 1}`;
    const branch = String(row.branch || "").toLowerCase();
    if (!BRANCHES.some((b) => b.id === branch)) {
      problems.push(`${where}: branch must be vocabulary or grammar.`);
      continue;
    }
    const unit = Number(row.unit);
    if (!UNIT_IDS.includes(unit)) {
      problems.push(`${where}: unit must be 1 to 5.`);
      continue;
    }
    const slot = Number(row.slot);
    if (!Number.isInteger(slot) || slot < 1 || slot > 4) {
      problems.push(`${where}: slot must be 1 to 4.`);
      continue;
    }
    const questions = [];
    for (let j = 0; j < (Array.isArray(row.questions) ? row.questions.length : 0); j += 1) {
      const cleaned = cleanQuestion(row.questions[j], j);
      if (!cleaned.ok) {
        // One unusable question must not take the whole lesson down with it: it
        // is reported and skipped, and the rest of the lesson loads.
        problems.push(`${where}: ${cleaned.error}`);
        continue;
      }
      questions.push({ ...cleaned.value, id: questionKey(cleaned.value), key: questionKey(cleaned.value), addedAt: 0 });
    }
    const words = (Array.isArray(row.words) ? row.words : [])
      .map(toHeadword)
      .filter((w) => w.word);
    if (!questions.length && !words.length) {
      problems.push(`${where}: no questions and no words.`);
      continue;
    }
    const title = String(row.title || "").trim();
    const unitState = state[branch][String(unit)] || {};
    const existing = unitState[slotId(slot)];
    const merged = {
      title: title || (existing && existing.title) || "",
      questions: [...((existing && existing.questions) || []), ...questions],
      words: [...((existing && existing.words) || []), ...words],
    };
    // Two rows for the same lesson slot are allowed; their questions add up.
    unitState[slotId(slot)] = merged;
    state[branch][String(unit)] = unitState;
  }
  return { state, problems };
}

let cached = null;

/** The shipped book, normalised once per page load. */
export function bookState() {
  if (!cached) cached = normalizeBookLessons(raw && raw.lessons).state;
  return cached;
}

/** What the book says about a lesson, if it has it at all. */
export function bookLesson(branch, unit, slot) {
  const unitState = bookState()[branch] && bookState()[branch][String(unit)];
  return (unitState && unitState[slot]) || null;
}

/**
 * Book content and his own imports, as one set.
 *
 * The book wins the title, because that is the name he picks from. The
 * questions are added together: an import never replaces a book lesson, and a
 * book update never removes something he imported himself.
 *
 * A word is one entry per headword: two senses of one spelling are two senses
 * inside one entry, and an import of a word the book already has adds the sense
 * the book did not print.
 */
export function mergeBookAndPersonal(book, personal) {
  const out = {};
  for (const b of BRANCHES) {
    out[b.id] = {};
    const bookBranch = (book && book[b.id]) || {};
    const mineBranch = (personal && personal[b.id]) || {};
    const units = new Set([...Object.keys(bookBranch), ...Object.keys(mineBranch)]);
    for (const unit of units) {
      const bookUnit = bookBranch[unit] || {};
      const mineUnit = mineBranch[unit] || {};
      const slots = new Set([...Object.keys(bookUnit), ...Object.keys(mineUnit)]);
      const merged = {};
      for (const slot of slots) {
        const a = bookUnit[slot] || null;
        const c = mineUnit[slot] || null;
        const byKey = new Map();
        for (const q of (a && a.questions) || []) byKey.set(q.key || questionKey(q), q);
        for (const q of (c && c.questions) || []) {
          const k = q.key || questionKey(q);
          if (!byKey.has(k)) byKey.set(k, q);
        }
        // Headword → entry, with every sense from both sides.
        const words = new Map();
        const addWord = (raw) => {
          const w = toHeadword(raw);
          if (!w.word) return;
          const key = w.word.toLowerCase();
          const seen = words.get(key);
          if (!seen) {
            words.set(key, w);
            return;
          }
          for (const sense of w.senses) {
            const same = seen.senses.some(
              (s) => s.pos === sense.pos && s.meaning === sense.meaning
            );
            if (!same) seen.senses.push(sense);
          }
          seen.collocations = [...new Set([...seen.collocations, ...w.collocations])];
          seen.family = [...seen.family, ...w.family.filter((f) => !seen.family.some((x) => x.word === f.word && x.pos === f.pos))];
          if (!seen.source) seen.source = w.source;
        };
        for (const w of (a && a.words) || []) addWord(w);
        for (const w of (c && c.words) || []) addWord(w);
        merged[slot] = {
          title: (a && a.title) || (c && c.title) || "",
          questions: [...byKey.values()],
          words: [...words.values()],
        };
      }
      out[b.id][unit] = merged;
    }
  }
  return out;
}
