/**
 * A word's family: the other words built from the same root.
 *
 * resilience, resilient, resiliently. The family is stored on the entry as an
 * optional list of members, each with its own word and its own part of speech,
 * because the same root changes class as it changes form: resilience is a noun
 * and resilient is an adjective.
 *
 * A word with no family costs nothing: the field is simply absent, no list is
 * built for it, and nothing in the word list reads it.
 */

/**
 * Suffixes that mark a derivative rather than a root, longest first so
 * "ingly" is tried before "ly" and "ness" before "s".
 */
const SUFFIXES = [
  "ingly", "edly", "ness", "ment", "ance", "ence", "ancy", "ency", "ity",
  "ally", "ly", "ive", "ous", "ful", "less", "ical", "ic", "al", "ent",
  "ant", "ing", "ed", "es", "s",
];

/**
 * The root a word is built on, by stripping the suffix that makes it a
 * derivative. Repeated, because a word can carry two: resiliently → resilient
 * → resilien, which is the same root as resilience.
 *
 * This is a heuristic, not a dictionary: it groups the forms that share a
 * root, and a word it cannot group simply gets no suggestions.
 */
export function familyStem(word) {
  let w = String(word || "")
    .toLowerCase()
    .replace(/[^a-z]/g, "");

  if (w.length < 5) return w;
  for (let pass = 0; pass < 3; pass += 1) {
    const hit = SUFFIXES.find((s) => w.length - s.length >= 4 && w.endsWith(s));
    if (!hit) break;
    w = w.slice(0, -hit.length);
  }
  // A trailing y becomes i, so happy and happiness land on the same root
  // (happi) instead of splitting on the y. Done last, because a word can end
  // in -ly, which is a suffix to strip before the y is touched.
  return w.replace(/y$/, "i");
}

/** The family stored on an entry, cleaned: no blanks, no duplicates, no base word. */
export function familyMembers(entry) {
  const list = entry && Array.isArray(entry.family) ? entry.family : [];
  const base = String((entry && entry.word) || "").trim().toLowerCase();
  const seen = new Set(base ? [base] : []);
  const out = [];
  for (const row of list) {
    const word = String((row && row.word) || (typeof row === "string" ? row : "")).trim();
    const key = word.toLowerCase();
    if (!word || seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: (row && row.id) || "",
      word,
      pos: String((row && row.pos) || ""),
      // A member's own Arabic meaning, so the family is answerable and not
      // only recognisable. A member saved before this existed simply has none.
      meaning: String((row && row.meaning) || "").trim(),
    });
  }
  return out;
}

/** What the add/edit form stores: the same cleaning, keeping the row ids. */
export function cleanFamily(list) {
  return familyMembers({ word: "", family: list });
}

/**
 * Words he already has that look like they belong to this word's family.
 *
 * The cheapest win in the feature: if he already holds resilient and
 * resiliently, resilience should offer them instead of making him type them
 * again. Only same-section words, only a shared root, and only words whose
 * first four letters agree, which keeps business from offering busy.
 */
export function familySuggestions(word, entries, { section = null, limit = 6 } = {}) {
  const base = String(word || "").trim();
  if (base.length < 4) return [];
  const stem = familyStem(base);
  if (stem.length < 4) return [];
  const baseHead = base.toLowerCase().slice(0, 4);
  const baseKey = base.toLowerCase();
  const out = [];
  const seen = new Set([baseKey]);
  for (const e of Array.isArray(entries) ? entries : []) {
    if (!e || typeof e !== "object") continue;
    if (section && e.section && e.section !== section) continue;
    const candidate = String(e.word || "").trim();
    const key = candidate.toLowerCase();
    if (!candidate || seen.has(key)) continue;
    if (candidate.slice(0, 4).toLowerCase() !== baseHead) continue;
    if (familyStem(candidate) !== stem) continue;
    seen.add(key);
    const meaning = String(e.meaning || (Array.isArray(e.senses) && e.senses[0] && e.senses[0].meaning) || "").trim();
    out.push({ word: candidate, pos: e.pos || "", meaning });
    if (out.length >= limit) break;
  }
  return out;
}
