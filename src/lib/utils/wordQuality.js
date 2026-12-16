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
