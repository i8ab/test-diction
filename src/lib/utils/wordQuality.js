import { getEntrySenses } from "./wordTypes";

/** True when a value has actual text in it, not just spaces. */
export function hasText(value) {
  return String(value == null ? "" : value).trim().length > 0;
}

/**
 * A word with no meaning cannot be taught or tested.
 *
 * The dictionary is shared and words arrive from several paths (manual add,
 * text extraction, import). A row that carries a word and nothing else is not
 * a dictionary entry: a quiz can only ask "what does this mean?" by pairing the
 * word with a meaning, so such a row produces questions with empty answers.
 * They never belong in a quiz, and the add paths should not create them.
 */
export function entryHasMeaning(entry) {
  if (!entry) return false;
  if (hasText(entry.meaning)) return true;
  return getEntrySenses(entry).some((s) => hasText(s && s.meaning));
}

/** The words from a batch that carry no meaning. */
export function wordsWithoutMeaning(words) {
  return (Array.isArray(words) ? words : []).filter((w) => !hasText(w && w.meaning));
}

/* ---------------------------------------------------------------------------
 * What may become a dictionary entry.
 *
 * The shared dictionary is written by several paths (manual add, text and PDF
 * extraction, CSV import). A batch of 31 rows once landed with no meaning, no
 * part of speech and tokens that were never words: page markup, a stylesheet
 * name, and random ids. Cleaning them up afterwards is not the fix; the fix is
 * that nothing gets in unless it is a word with a meaning.
 *
 * Every rejection carries a code and a sentence the screen can show, because a
 * row that vanishes without a reason is how the junk arrived unnoticed.
 * ------------------------------------------------------------------------- */

const POS_IDS = new Set([
  "noun", "verb", "adjective", "adverb", "preposition", "conjunction",
  "pronoun", "interjection", "phrase", "other", "unclassified",
]);

/** Markup, stylesheet and page boilerplate that leaked out of a paste. */
const MARKUP_WORDS = new Set([
  "doctype", "html", "head", "body", "script", "style", "div", "span", "class",
  "id", "css", "tailwindcss", "javascript", "js", "meta", "link", "title",
  "href", "src", "nbsp", "amp", "quot", "svg", "iframe", "button", "input",
  // Tokens a whole scraped page left in the dictionary: HTML attributes,
  // CSS properties and values, script calls, font and CDN names. Only tokens
  // that cannot be a dictionary word go here — "content", "add" and "special"
  // are real English words and stay addable.
  "lang", "dir", "charset", "utf", "viewport", "rel", "stylesheet", "import",
  "translatey", "queryselectorall", "foreach", "classlist", "getelementbyid",
  "onclick", "nextpage", "currentpage", "playsong", "vercel", "googleapis",
  "jsdelivr", "framer", "motion", "poppins", "pikwizard", "pngall", "wp",
  "fav", "px", "vh", "sm", "md", "xl", "mx", "mt", "mb", "py", "bg", "br",
  "sans", "serif", "swap", "thisforuuuu", "tailwind",
]);

/** How short a word may be before it stops being one. */
const MIN_WORD_LENGTH = 2;

// Unicode letters, not a hand-written range: \u0600-\u06FF also covers Arabic
// punctuation, so "؟" counted as a letter and slipped past the no-letters rule.
function hasLetter(text) {
  return /\p{L}/u.test(text);
}

function isDigitsOnly(text) {
  return /^[\d\u0660-\u0669]+$/.test(text);
}

function looksRandom(word) {
  // Long runs of letters and digits with several digits are ids, not words:
  // "mxpdj57myeu6oonp", "a3f9c21b".
  if (!/^[A-Za-z0-9]+$/.test(word)) return false;
  const digits = (word.match(/\d/g) || []).length;
  if (word.length >= 12 && digits >= 3) return true;
  if (word.length >= 8 && digits >= 2 && !/[aeiouAEIOU\u0627\u0648\u064A]/.test(word)) return true;
  return false;
}

const REASONS = {
  empty_word: {
    en: "This row has no word in it.",
    ar: "الصف ده مفيهوش كلمة.",
  },
  too_short: {
    en: "A single character is not a word.",
    ar: "حرف واحد مش كلمة.",
  },
  digits_only: {
    en: "Numbers are not words.",
    ar: "الأرقام مش كلمات.",
  },
  no_letters: {
    en: "There are no letters in this row.",
    ar: "مفيش حروف في الصف ده.",
  },
  markup: {
    en: "This is page markup or a stylesheet name, not a word.",
    ar: "ده كود صفحة أو اسم ستايل، مش كلمة.",
  },
  url: {
    en: "A link is not a word.",
    ar: "اللينك مش كلمة.",
  },
  random_id: {
    en: "This looks like an id, not a word.",
    ar: "ده شكله مُعرّف (id)، مش كلمة.",
  },
  duplicate: {
    en: "This word is already in the dictionary.",
    ar: "الكلمة دي موجودة أصلًا في القاموس.",
  },
  no_meaning: {
    en: "Give the word a meaning before adding it.",
    ar: "اكتب معنى للكلمة قبل ما تضيفها.",
  },
  meaning_is_word: {
    en: "The meaning cannot be the word itself.",
    ar: "المعنى ما ينفعش يكون نفس الكلمة.",
  },
  invalid_pos: {
    en: "Pick a part of speech for this word.",
    ar: "اختار نوع الكلمة (اسم، فعل، صفة...).",
  },
};

/**
 * Whether a token could be a dictionary word at all, used by the extractor so
 * that page markup and id fragments are never offered as words to add. Stricter
 * than validateNewWord in one way: it has no meaning or part of speech to look
 * at, so it can only judge the token itself.
 */
export function looksLikeWordCandidate(word) {
  const w = String(word == null ? "" : word).trim();
  if (!w || w.length < MIN_WORD_LENGTH) return false;
  if (!hasLetter(w)) return false;
  if (isDigitsOnly(w)) return false;
  if (MARKUP_WORDS.has(w.toLowerCase())) return false;
  // camelCase is how a script call or a CSS property is spelled; a dictionary
  // word is not (translateY, querySelectorAll, getElementById, playSong).
  if (/^[a-z]+[A-Z]/.test(w)) return false;
  if (/<|>|&[a-zA-Z]+;|\/|```/.test(w)) return false;
  if (looksRandom(w)) return false;
  // A Latin fragment with no vowel is a piece of something, not a word.
  if (/^[A-Za-z]+$/.test(w) && w.length >= 3 && !/[aeiouyAEIOUY]/.test(w)) return false;
  return true;
}

export function rejectionText(code, isAr) {
  const r = REASONS[code];
  if (!r) return isAr ? "الصف ده اتجاهل." : "This row was skipped.";
  return isAr ? r.ar : r.en;
}

/**
 * Whether a candidate may be created, and why not when it may not.
 *
 * `existingWords` is the set of headwords already in the same scope, lowercased
 * by the caller's own rule, so a duplicate is caught before it is written
 * rather than after.
 */
export function validateNewWord({ word, meaning, pos, existingWords, requireMeaning = true } = {}) {
  const rawWord = String(word == null ? "" : word).trim();
  const rawMeaning = String(meaning == null ? "" : meaning).trim();

  if (!rawWord) return { ok: false, code: "empty_word" };
  if (!hasLetter(rawWord)) {
    return { ok: false, code: isDigitsOnly(rawWord) ? "digits_only" : "no_letters" };
  }
  if (rawWord.length < MIN_WORD_LENGTH) return { ok: false, code: "too_short" };
  if (/<\/?[A-Za-z]|&[a-zA-Z]+;|```|^#{1,6}\s/.test(rawWord)) return { ok: false, code: "markup" };
  if (/:\/\//.test(rawWord)) return { ok: false, code: "url" };
  if (MARKUP_WORDS.has(rawWord.toLowerCase())) return { ok: false, code: "markup" };
  if (looksRandom(rawWord)) return { ok: false, code: "random_id" };

  if (!rawMeaning) {
    // One path may let a word in without a meaning: the extract screen, where a
    // person pulls words out of a text and writes the meanings later. Every
    // other path still demands one. A word with no meaning stays out of quizzes
    // and exams until it has one (buildQuiz filters with entryHasMeaning), and
    // the list marks it.
    if (requireMeaning) return { ok: false, code: "no_meaning" };
  } else if (rawMeaning.toLowerCase() === rawWord.toLowerCase()) {
    return { ok: false, code: "meaning_is_word" };
  }

  if (!pos || !POS_IDS.has(String(pos))) return { ok: false, code: "invalid_pos" };

  if (existingWords && typeof existingWords.has === "function") {
    if (existingWords.has(rawWord.toLowerCase())) return { ok: false, code: "duplicate" };
  }

  return { ok: true, code: null };
}

/** A part-of-speech id from a file, or "unclassified" when it is not one. */
export function normalizePosId(value) {
  const id = String(value == null ? "" : value).trim().toLowerCase();
  return POS_IDS.has(id) ? id : "unclassified";
}

/** The candidates that may not be created, each with its reason. */
export function rejectedCandidates(candidates, { existingWords } = {}) {
  return (Array.isArray(candidates) ? candidates : [])
    .map((c) => ({ candidate: c, verdict: validateNewWord({ ...c, existingWords }) }))
    .filter((x) => !x.verdict.ok);
}
