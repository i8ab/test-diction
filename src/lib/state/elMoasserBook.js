/**
 * The book's own content.
 *
 * The exercises that come from El-Moasser ship with the app, so every device
 * opens the tool with the book already there and nobody has to import anything.
 * What he adds himself is a different thing: those imports stay on his account
 * (see elMoasserSync.js). This module only reads the shipped file and puts the
 * two together.
 */
import raw from "../../data/elMoasser/book.json";
import { BRANCHES, UNIT_IDS, cleanQuestion, questionKey } from "./elMoasser";

function slotId(n) {
  return `lesson-${n}`;
}

function list(v) {
  return (Array.isArray(v) ? v : []).map((x) => String(x || "").trim()).filter(Boolean);
}

/**
 * Turn the shipped lesson list into the same shape the picker and the quiz
 * runner already use, so a book lesson and an imported one are the same kind of
 * thing. A row that does not hold up is skipped and reported, never half-loaded.
 */
export function normalizeBookLessons(list) {
  const state = {};
  for (const b of BRANCHES) state[b.id] = {};
  const problems = [];
  const rows = Array.isArray(list) ? list : [];
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i] || {};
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
    let bad = false;
    for (let j = 0; j < (Array.isArray(row.questions) ? row.questions.length : 0); j += 1) {
      const cleaned = cleanQuestion(row.questions[j], j);
      if (!cleaned.ok) {
        problems.push(`${where}: ${cleaned.error}`);
        bad = true;
        break;
      }
      questions.push({ ...cleaned.value, id: questionKey(cleaned.value), key: questionKey(cleaned.value), addedAt: 0 });
    }
    if (bad) continue;
    const words = (Array.isArray(row.words) ? row.words : [])
      .map((w) => ({
        word: String((w && w.word) || "").trim(),
        pos: String((w && w.pos) || "").trim(),
        meaning: String((w && w.meaning) || "").trim(),
        definition: String((w && w.definition) || "").trim(),
        // Everything else the book prints for the word travels with it: the
        // synonyms and antonyms (with their Arabic), the collocations, and the
        // family the Language Notes box builds around it.
        synonyms: list(w && w.synonyms),
        antonyms: list(w && w.antonyms),
        antonyms_arabic: list(w && w.antonyms_arabic),
        collocations: list(w && w.collocations),
        family: (Array.isArray(w && w.family) ? w.family : [])
          .map((f) => ({
            word: String((f && f.word) || "").trim(),
            pos: String((f && f.pos) || "").trim(),
            meaning: String((f && f.meaning) || "").trim(),
          }))
          .filter((f) => f.word),
        // Where the book prints it: the page and the list it came from. Kept so
        // a word can be traced back to the page without re-reading the book.
        source: String((w && w.source) || "").trim(),
        family: (Array.isArray(w && w.family) ? w.family : [])
          .map((f) => ({
            word: String((f && f.word) || "").trim(),
            pos: String((f && f.pos) || "").trim(),
            meaning: String((f && f.meaning) || "").trim(),
          }))
          .filter((f) => f.word),
      }))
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
        // A word is identified by its spelling, its part of speech and its
        // Arabic meaning together: the book prints the same spelling twice with
        // two different senses, and those are two entries, not one.
        const wordKey = (w) =>
          `${String((w && w.word) || "").trim().toLowerCase()}|${String((w && w.pos) || "").trim().toLowerCase()}|${String((w && w.meaning) || "").trim()}`;
        const words = new Map();
        for (const w of (a && a.words) || []) words.set(wordKey(w), w);
        for (const w of (c && c.words) || []) {
          const k = wordKey(w);
          if (!words.has(k)) words.set(k, w);
        }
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
