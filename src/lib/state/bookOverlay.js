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
  // The derived book list rebuilds itself when this fires, so a delete or an
  // edit shows up on the next render instead of the next load.
  try {
    window.dispatchEvent(new CustomEvent("twoTongues:bookOverlayChanged"));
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
  state.edited[id] = { ...(state.edited[id] || {}), ...(patch || {}), __at: Date.now() };
  delete state.deleted[id];
  write(accountCode, state);
}

/** Remember his delete, so the word never comes back. */
export function markBookWordDeleted(id, accountCode) {
  if (!id) return;
  const state = read(accountCode);
  state.deleted[id] = Date.now();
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

/**
 * Merge the copy from his account row into this device, later change wins.
 *
 * The overlay is a few hundred bytes, so it travels with his progress like
 * everything else he owns: an edit he makes on his phone is there on the
 * computer, and a delete he makes on the computer stays deleted on the phone.
 */
export function hydrateBookOverlayFromCloud(accountCode, cloud) {
  if (!cloud || typeof cloud !== "object") return { changed: false };
  const local = read(accountCode);
  let changed = false;
  const edited = { ...local.edited };
  for (const [id, patch] of Object.entries(cloud.edited || {})) {
    const at = Number((patch && patch.__at) || 0);
    const have = edited[id];
    const haveAt = Number((have && have.__at) || 0);
    if (!have || at >= haveAt) {
      edited[id] = { ...patch };
      changed = true;
    }
  }
  const deleted = { ...local.deleted };
  for (const [id, at] of Object.entries(cloud.deleted || {})) {
    const stamp = Number(at) || 0;
    const haveAt = Number(deleted[id]) || 0;
    if (!deleted[id] || stamp >= haveAt) {
      deleted[id] = stamp;
      changed = true;
    }
  }
  if (changed) write(accountCode, { edited, deleted });
  return { changed };
}

/** True when this device holds a change the account row does not have yet. */
export function bookOverlayDiffersFromCloud(accountCode, cloud) {
  const local = read(accountCode);
  const remote = cloud && typeof cloud === "object" ? cloud : { edited: {}, deleted: {} };
  for (const [id, patch] of Object.entries(local.edited)) {
    const remotePatch = (remote.edited || {})[id];
    if (!remotePatch || Number(remotePatch.__at || 0) < Number(patch.__at || 0)) return true;
  }
  for (const [id, at] of Object.entries(local.deleted)) {
    if (Number((remote.deleted || {})[id] || 0) < Number(at || 0)) return true;
  }
  return false;
}

/** The account row with this device's overlay attached, ready to save. */
export function attachBookOverlayToAccounts(accounts, code) {
  if (!code || !Array.isArray(accounts)) return accounts;
  const local = read(code);
  return accounts.map((a) => {
    if (!a || String(a.code) !== String(code)) return a;
    return { ...a, bookOverlay: { edited: local.edited, deleted: local.deleted } };
  });
}
