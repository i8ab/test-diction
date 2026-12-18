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
  // The id needs a segment even when the book prints no part of speech; that
  // segment is an address, never a label shown to anyone.
  const posKey = String(pos || "").trim().toLowerCase() || "none";
  return `book:u${unit}:l${slot}:${slug}:${posKey}`;
}

/** The lesson tag book words carry: the book's unit and lesson, nothing else. */
export function bookLessonId({ unit, slot }) {
  return `book:u${unit}:l${slot}`;
}

/** A printed list ("collected, amassed") as the array the card reads. */
function asList(value) {
  if (Array.isArray(value)) return value.map((v) => String(v || "").trim()).filter(Boolean);
  if (typeof value === "string") {
    return value.split(/[,;]\s*/).map((v) => v.trim()).filter(Boolean);
  }
  return [];
}

function firstText(...values) {
  for (const v of values) {
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return "";
}

/**
 * A word row, whichever of the book's shapes it arrived in.
 *
 * The current dataset prints one entry per headword per part of speech, with
 * every printed meaning of that part of speech inside it and its derivatives
 * inside it. Older rows carried the same information under different keys.
 * Nothing is deduplicated here: the extractor decides what counts as one
 * meaning, and this file only carries it across.
 */
function normalizeWord(raw) {
  const word = firstText(raw.word, raw.headword, raw.term);
  const pos = firstText(raw.part_of_speech, raw.pos);
  const meaningsIn = Array.isArray(raw.meanings) && raw.meanings.length
    ? raw.meanings
    : Array.isArray(raw.senses) && raw.senses.length
      ? raw.senses
      : [{ pos: raw.pos, meaning: raw.meaning, definition: raw.definition }];
  const senses = meaningsIn.map((m) => ({
    pos: firstText(m.pos, pos),
    meaning: firstText(m.arabic, m.meaning, m.ar),
    // The printed glosses for this meaning, minus the headword's own Arabic so
    // the card can print the headword once and the glosses beside it.
    glosses: (Array.isArray(m.arabic_glosses) ? m.arabic_glosses : [])
      .map((g) => String(g || "").trim())
      .filter((g) => g && g !== firstText(m.arabic, m.meaning, m.ar))
      .filter((g, i, all) => all.indexOf(g) === i),
    definition: firstText(m.definition, m.english),
    synonyms: asList(m.synonyms),
    antonyms: asList(m.antonyms),
    antonyms_arabic: asList(m.antonyms_arabic),
    pages: Array.isArray(m.book_pages) ? m.book_pages : [],
  })).filter((s) => s.meaning || s.definition);
  const derivatives = (raw.derivatives || raw.family || []).map((d) =>
    typeof d === "string"
      ? { word: d }
      : {
          word: firstText(d.word),
          pos: firstText(d.part_of_speech, d.pos),
          meaning: firstText(d.arabic, d.meaning),
          source: firstText(d.source),
        }
  ).filter((d) => d.word);
  return {
    word,
    pos,
    senses,
    derivatives,
    examples: Array.isArray(raw.collocations) ? raw.collocations : [],
  };
}

/** The book's lessons that hold words, in the book's order. */
export function bookLessonPlan() {
  return (book.lessons || [])
    .filter((l) => (l.words || []).length)
    .map((l) => ({
      unit: Number(l.unit),
      slot: Number(l.slot),
      title: firstText(l.lesson_label)
        ? `${firstText(l.lesson_label)} ${firstText(l.title)}`.trim()
        : firstText(l.title, `Lesson ${l.slot}`),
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
      // No part of speech is invented: a row the book prints without one keeps
      // an empty label and is still written.
      const wordPos = w.pos || (w.senses[0] && w.senses[0].pos) || "";
      for (const sense of w.senses) {
        if (!sense.meaning && !sense.definition) continue;
        const pos = wordPos;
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
          bookSets: Array.isArray(raw.sets) ? raw.sets : [],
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

const STATE_KEY = "twoTongues.bookSeed.v2";

/** What this device has already written, and the version it wrote it for. */
function readState(accountCode) {
  try {
    const raw = localStorage.getItem(`${STATE_KEY}:${accountCode || "guest"}`);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === "object") {
      return {
        version: parsed.version || 0,
        hashes: parsed.hashes && typeof parsed.hashes === "object" ? parsed.hashes : {},
        seeded: new Set(Array.isArray(parsed.seeded) ? parsed.seeded : []),
      };
    }
  } catch (_) {}
  return { version: 0, hashes: {}, seeded: new Set() };
}

function writeState(accountCode, state) {
  try {
    localStorage.setItem(
      `${STATE_KEY}:${accountCode || "guest"}`,
      JSON.stringify({ version: state.version, hashes: state.hashes, seeded: [...state.seeded] })
    );
  } catch (_) {}
}

/** A fingerprint of what we wrote, so a later run can tell our copy from his edit. */
function fingerprint(entry) {
  return JSON.stringify([
    entry.word,
    entry.pos,
    (entry.senses || []).map((s) => [s.pos, s.meaning, s.definition]),
    (entry.family || []).map((f) => f.word),
  ]);
}

/**
 * What has to change in the store to bring it to this dataset.
 *
 * A newer dataset is a re-run, not a rewrite: entries that are still exactly
 * what the book wrote are replaced with the new text, entries he edited are
 * left alone, entries he deleted stay deleted, and a book entry the new dataset
 * no longer prints is removed only if he has not touched it.
 */
export function planBookSeed({ entries, unitIdByNumber, accountCode, version, overlay }) {
  const edited = (overlay && overlay.edited) || {};
  const deleted = (overlay && overlay.deleted) || {};
  const desired = buildBookEntries({ unitIdByNumber });
  const state = readState(accountCode);
  const current = new Map((entries || []).map((e) => [e.id, e]));
  const desiredIds = new Set(desired.map((e) => e.id));
  const add = [];
  const update = [];
  const remove = [];

  for (const want of desired) {
    // His own change outranks the book, always: an entry he edited is never
    // refreshed and one he deleted is never added back.
    if (edited[want.id] || deleted[want.id]) continue;
    const have = current.get(want.id);
    if (!have) {
      if (state.seeded.has(want.id)) continue; // he deleted it: it stays deleted
      add.push(want);
      continue;
    }
    const ours = have.addedBy === BOOK_ADDED_BY;
    if (!ours) continue; // a word of his that happens to share the id: never touch it
    const was = state.hashes[want.id];
    const now = fingerprint(have);
    if (was && was !== now) continue; // he edited it: his version wins
    update.push(want);
  }

  for (const have of current.values()) {
    if (have.addedBy !== BOOK_ADDED_BY) continue;
    if (desiredIds.has(have.id)) continue;
    // A book entry the dataset no longer prints is stale, whatever it says: it
    // came from an older dataset, and leaving it behind is how a unit ended up
    // counting 383 while its lessons counted 364. His own edit or delete is
    // recorded in the overlay, so that is the only thing that protects an entry
    // here - not a fingerprint that an older dataset could never match.
    if (edited[have.id] || deleted[have.id]) continue;
    remove.push(have.id);
  }

  return { desired, add, update, remove, state };
}

/** Record what is now in the store, so the next run can tell its copy from his. */
export function markBookSeeded({ accountCode, desired, version, state }) {
  const next = {
    version,
    hashes: { ...(state ? state.hashes : {}) },
    seeded: new Set(state ? state.seeded : []),
  };
  for (const e of desired) {
    next.hashes[e.id] = fingerprint(e);
    next.seeded.add(e.id);
  }
  writeState(accountCode, next);
}

/**
 * The book's entries as the app shows them: built from the book data that ships
 * with the app, with his own edits and deletes laid on top. Nothing here is
 * written to his store, which is what keeps the book out of his account payload.
 */
function withHisEdit(entry, patch) {
  const merged = { ...entry, ...patch };
  if (!patch) return merged;
  // The card prints the senses, not the flat meaning, so an edited meaning has
  // to land inside the first sense or the card keeps printing the book's own
  // Arabic. His gloss replaces the book's for that sense; any further sense the
  // book printed is left alone.
  if (Array.isArray(patch.senses) && patch.senses.length) {
    merged.senses = patch.senses.map((s, i) => ({
      id: (entry.senses && entry.senses[i] && entry.senses[i].id) || `s${i + 1}`,
      ...s,
    }));
    return merged;
  }
  const typed = typeof patch.meaning === "string" ? patch.meaning.trim() : "";
  if (!typed || !Array.isArray(entry.senses) || !entry.senses.length) return merged;
  merged.senses = entry.senses.map((s, i) =>
    i === 0
      ? { ...s, meaning: typed, pos: patch.pos || s.pos, glosses: [] }
      : s
  );
  return merged;
}

export function deriveBookEntries({ unitIdByNumber, overlay } = {}) {
  const built = buildBookEntries({ unitIdByNumber });
  const edited = (overlay && overlay.edited) || {};
  const deleted = (overlay && overlay.deleted) || {};
  const out = [];
  for (const e of built) {
    if (deleted[e.id]) continue;
    const patch = edited[e.id];
    out.push(patch ? withHisEdit(e, patch) : e);
  }
  return out;
}

/** True for an entry that came from the book, whatever wrote it and whenever. */
export function isBookEntry(entry) {
  if (!entry) return false;
  return entry.addedBy === BOOK_ADDED_BY || String(entry.id || "").startsWith("book:");
}

/** What makes two book words the same word: unit, lesson, headword, part of speech. */
export function bookWordKey({ unit, lessonId, word, pos }) {
  return [
    String(unit),
    String(lessonId || ""),
    String(word || "").trim().toLowerCase(),
    String(pos || "").trim().toLowerCase(),
  ].join("|");
}

export function entryBookKey(entry) {
  if (!entry) return "";
  const unit = entry.bookUnit ?? (String(entry.lessonId || "").match(/^book:u(\d+):l(\d+)$/) || [])[1];
  return bookWordKey({
    unit: unit ?? "",
    lessonId: entry.lessonId,
    word: entry.word,
    pos: entry.pos,
  });
}

/**
 * What has to be added so his store holds the book, decided by the word itself
 * and not by an id: unit, lesson, headword and part of speech. A word already
 * there - whatever id an earlier build gave it - is left exactly as it is, so a
 * re-run adds nothing twice and his own edit is never overwritten. A word he
 * deleted is remembered and not offered again.
 */
export function planBookSync({ entries, unitIdByNumber, overlay } = {}) {
  const deleted = (overlay && overlay.deleted) || {};
  const have = new Set();
  for (const e of entries || []) {
    if (e && e.addedBy === BOOK_ADDED_BY) have.add(entryBookKey(e));
  }
  const add = [];
  const seen = new Set();
  for (const want of buildBookEntries({ unitIdByNumber })) {
    const key = bookWordKey({ unit: want.bookUnit, lessonId: want.lessonId, word: want.word, pos: want.pos });
    if (have.has(key) || seen.has(key) || deleted[want.id] || deleted[key]) continue;
    seen.add(key);
    add.push(want);
  }
  return { add };
}

/** The dataset's own version, so a new file is recognised as a new run. */
export function bookVersion() {
  return Number(book.version) || 0;
}
