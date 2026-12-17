/**
 * What he did to a book word, kept apart from the book itself.
 *
 * The book's entries are rebuilt from the book data on every load, so the book
 * can be corrected without rewriting his store and without a megabyte of words
 * travelling in his account payload. That only works if his own changes survive
 * the rebuild, which is what this file records: the ids he edited, the ids he
 * deleted, and the edit itself.
 *
 * A word he edits or deletes is his from that moment on. The seed never adds it
 * again, never refreshes it, and never removes it behind his back.
 */
const KEY = "twoTongues.bookOverlay.v1";

function read(accountCode) {
  try {
    const raw = localStorage.getItem(`${KEY}:${accountCode || "guest"}`);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === "object") {
      return {
        edited: parsed.edited && typeof parsed.edited === "object" ? parsed.edited : {},
        deleted: parsed.deleted && typeof parsed.deleted === "object" ? parsed.deleted : {},
      };
    }
  } catch (_) {}
  return { edited: {}, deleted: {} };
}

function write(accountCode, state) {
  try {
    localStorage.setItem(`${KEY}:${accountCode || "guest"}`, JSON.stringify(state));
  } catch (_) {}
}

export function isBookWordEdited(id, accountCode) {
  return Boolean(read(accountCode).edited[id]);
}

export function isBookWordDeleted(id, accountCode) {
  return Boolean(read(accountCode).deleted[id]);
}

/** Remember his edit, so the next load shows his version and not the book's. */
export function markBookWordEdited(id, patch, accountCode) {
  if (!id) return;
  const state = read(accountCode);
  state.edited[id] = { ...(state.edited[id] || {}), ...(patch || {}) };
  delete state.deleted[id];
  write(accountCode, state);
}

/** Remember his delete, so the word never comes back. */
export function markBookWordDeleted(id, accountCode) {
  if (!id) return;
  const state = read(accountCode);
  state.deleted[id] = true;
  delete state.edited[id];
  write(accountCode, state);
}

/** Undo a delete (the app offers an undo after deleting a word). */
export function clearBookWordDeleted(id, accountCode) {
  if (!id) return;
  const state = read(accountCode);
  delete state.deleted[id];
  write(accountCode, state);
}

/** The book's entries with his own changes applied. */
export function applyOverlay(entries, accountCode) {
  const state = read(accountCode);
  const out = [];
  for (const e of entries || []) {
    if (state.deleted[e.id]) continue;
    const patch = state.edited[e.id];
    out.push(patch ? { ...e, ...patch } : e);
  }
  return out;
}

/** The overlay as plain data, for anything that needs to read it whole. */
export function readBookOverlay(accountCode) {
  return read(accountCode);
}
