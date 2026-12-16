import { looksLikeWordCandidate } from "./wordQuality";

/**
 * Word extraction from pasted text, with no network call and no model.
 *
 * The screen that uses this is a replacement for a feature that asked an
 * unofficial AI endpoint to pull vocabulary out of a document. This version
 * recognises words against the dictionary the app already has, so it can run
 * offline and costs nothing per use. It does not invent definitions: a word the
 * dictionary does not contain is reported as missing, not added with a guess.
 *
 * Kept separate from the UI so a PDF can feed the same plain text later.
 */

/** Arabic diacritics and tatweel, which are not part of the word's identity. */
const ARABIC_MARKS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;
/** Alef variants all sort under bare alef in a dictionary lookup. */
const ALEF_VARIANTS = /[\u0622\u0623\u0625\u0671]/g;
const YA_ALEF_MAQSURA = /\u0649/g;

/**
 * A comparable form of a word: lowercase Latin, bare Arabic letters, no
 * diacritics, no surrounding punctuation.
 */
export function normalizeWord(word) {
  return String(word || "")
    .trim()
    .toLowerCase()
    .replace(ARABIC_MARKS, "")
    .replace(ALEF_VARIANTS, "\u0627")
    .replace(YA_ALEF_MAQSURA, "\u064A");
}

/**
 * Function words that carry no vocabulary to learn. Without this, pasting a
 * paragraph reports "the", "was" and "in" as missing words and buries the ones
 * that matter.
 */
const STOPWORDS = new Set(
  [
    // English
    "a", "an", "the", "and", "or", "but", "if", "of", "to", "in", "on", "at", "by", "for", "with",
    "from", "about", "into", "over", "after", "before", "between", "under", "above", "is", "am",
    "are", "was", "were", "be", "been", "being", "do", "does", "did", "have", "has", "had", "will",
    "would", "can", "could", "should", "may", "might", "must", "shall", "not", "no", "yes", "this",
    "that", "these", "those", "there", "here", "it", "its", "he", "she", "they", "them", "his",
    "her", "their", "you", "your", "we", "our", "i", "me", "my", "as", "so", "than", "then", "too",
    "very", "just", "also", "all", "any", "some", "each", "every", "both", "more", "most", "such",
    "who", "whom", "which", "what", "when", "where", "why", "how", "up", "down", "out", "off", "again",
    // Arabic
    "في", "من", "على", "إلى", "الى", "عن", "مع", "هذا", "هذه", "ذلك", "تلك", "التي", "الذي", "الذين",
    "كان", "كانت", "يكون", "هو", "هي", "هم", "نحن", "أنا", "انا", "أنت", "انت", "لكن", "لكن", "أو",
    "او", "ثم", "قد", "كل", "بعض", "غير", "بين", "بعد", "قبل", "عند", "حتى", "إذا", "اذا", "كما",
    "لم", "لن", "لا", "ما", "إن", "ان", "أن", "أي", "اي", "و", "ب", "ل", "ف",
  ].map(normalizeWord)
);

/**
 * Lookup forms for a word. Arabic writes the definite article on the front of
 * the word ("المدرسة" for "مدرسة"), and a dictionary stores one of the two, so
 * both forms are indexed and both are tried when matching.
 */
export function lookupForms(word) {
  const base = normalizeWord(word);
  const forms = [base];
  if (base.startsWith("\u0627\u0644") && base.length > 4) forms.push(base.slice(2));
  return forms;
}

/**
 * Split text into candidate words. Keeps Arabic and Latin letters and internal
 * apostrophes (so "don't" stays one word), drops digits and punctuation.
 */
export function tokenizeText(text) {
  // Long runs of letters and digits are ids from a page dump, not words. Cut
  // them out whole: splitting one leaves fragments like "mxpdj", "myeu", "oonp"
  // that look like words to everything downstream.
  const withoutIds = String(text || "").replace(/[A-Za-z0-9]{12,}/g, (m) =>
    /[A-Za-z]/.test(m) && /\d/.test(m) ? " " : m
  );
  const found = withoutIds.match(/[\p{L}\p{M}]+(?:['\u2019][\p{L}\p{M}]+)*/gu);
  if (!found) return [];
  return found.filter((w) => w.replace(ARABIC_MARKS, "").length > 1);
}

/**
 * Compare the words in a text against the dictionary.
 *
 * @param {string} text pasted or extracted text
 * @param {Array<{word?: string, section?: string}>} entries dictionary entries
 * @param {string} [section] limit to one section's entries
 * @returns {{inDictionary: string[], missing: string[], totalWords: number, uniqueWords: number}}
 *   `inDictionary` and `missing` are deduplicated and keep the order they first
 *   appear in the text.
 */
export function extractWords(text, entries, section) {
  const tokens = tokenizeText(text);
  const known = new Map();
  for (const entry of entries || []) {
    if (section && entry.section && entry.section !== section) continue;
    for (const form of lookupForms(entry.word)) {
      if (form && !known.has(form)) known.set(form, entry.word);
    }
  }

  const inDictionary = [];
  const missing = [];
  const seen = new Set();
  for (const token of tokens) {
    if (STOPWORDS.has(normalizeWord(token))) continue;
    // Markup, stylesheet names and fragments are not vocabulary; offering them
    // is how a page dump turned into junk rows in the shared dictionary.
    if (!looksLikeWordCandidate(token)) continue;
    const forms = lookupForms(token);
    const key = forms[0];
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const hit = forms.find((form) => known.has(form));
    if (hit) inDictionary.push(known.get(hit));
    else missing.push(token);
  }
  return {
    inDictionary,
    missing,
    totalWords: tokens.length,
    uniqueWords: seen.size,
  };
}
