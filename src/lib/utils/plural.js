/**
 * "1 word", "2 words" - never "1 word(s)".
 *
 * Copy that reads "Delete ALL 1 word(s)?" makes the product look machine-made,
 * and the count is on screen constantly, so it is worth one helper.
 */
export function words(n) {
  const count = Number(n) || 0;
  return `${count} ${count === 1 ? "word" : "words"}`;
}
