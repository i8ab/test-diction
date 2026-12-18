/**
 * The durable write queue.
 *
 * Every progress change is written here as its own record before it goes to the
 * server: an id, a monotonic sequence and a timestamp, plus the intent for that
 * account. The queue survives a reload, a crash and a dead connection, is
 * drained in sequence order, and the newest record for an account wins - which
 * is why a resume can no longer push an old snapshot over a newer change.
 *
 * Two kinds of record share this queue: progress (studied / favourites /
 * studiedAt, newest record per account wins) and word writes (kind: "entry",
 * an add / edit / delete that has to land exactly once). Both are capped, so
 * the trim below drops the oldest progress records first: losing an old
 * progress record costs nothing because a newer one for the same account
 * carries the whole state, while a dropped word write is data the person
 * typed. If entry records alone overflow the cap the oldest are still lost,
 * so the count is recorded and the caller tells the user.
 */
const KEY = "twoTongues.opQueue.v1";
const DROPPED_KEY = "twoTongues.opQueue.dropped.v1";
const MAX = 50;

/** Entry records that had to be dropped to fit the cap, waiting to be reported. */
export function readDroppedEntries() {
  try {
    return Number(localStorage.getItem(DROPPED_KEY) || 0) || 0;
  } catch (_) {
    return 0;
  }
}

export function clearDroppedEntries() {
  try {
    localStorage.removeItem(DROPPED_KEY);
  } catch (_) {}
}

function noteDroppedEntries(n) {
  if (!n) return;
  try {
    localStorage.setItem(DROPPED_KEY, String(readDroppedEntries() + n));
  } catch (_) {}
}

const isEntryRecord = (o) => !!o && o.kind === "entry";

/**
 * Fit the queue inside MAX.
 *
 * Progress records go first, oldest first, because the newest record per
 * account is the state the server should end in. Word writes are only dropped
 * when they alone exceed the cap, and each one dropped is counted so the user
 * can be told instead of losing a word silently.
 */
export function trimToCap(list) {
  const out = Array.isArray(list) ? list.slice() : [];
  let droppedProgress = 0;
  let droppedEntries = 0;
  while (out.length > MAX) {
    const i = out.findIndex((o) => !isEntryRecord(o));
    if (i === -1) break;
    out.splice(i, 1);
    droppedProgress += 1;
  }
  while (out.length > MAX) {
    const oldest = out.shift();
    if (isEntryRecord(oldest)) droppedEntries += 1;
    else droppedProgress += 1;
  }
  return { kept: out, droppedProgress, droppedEntries };
}

function readRaw() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(v) ? v : [];
  } catch (_) {
    return [];
  }
}

/**
 * Write the queue, and say whether it landed.
 *
 * This used to swallow every error, so a full localStorage meant the record was
 * never written while the caller got back a queued-looking op. The change then
 * lived only in this tab and vanished on the next reload, with nothing in the
 * diagnostics to show it. A failed write now throws, which is what the two
 * callers already catch and report as "-op-queue-failed".
 */
function writeRaw(list) {
  try {
    const { kept, droppedEntries } = trimToCap(list);
    noteDroppedEntries(droppedEntries);
    localStorage.setItem(KEY, JSON.stringify(kept));
    return true;
  } catch (e) {
    const msg = (e && e.message) || String(e);
    throw new Error(`Could not write the durable queue: ${msg}`);
  }
}

/** Record a progress change as its own queued operation. */
export function enqueueProgressOp(code, account) {
  if (!code || !account || typeof account !== "object") return null;
  const list = readRaw();
  const seq = list.length ? Number(list[list.length - 1].seq || 0) + 1 : 1;
  const op = {
    id: `op-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    seq,
    at: Date.now(),
    code: String(code),
  };
  if (Array.isArray(account.studied)) op.studied = account.studied.map(String);
  if (Array.isArray(account.favorites)) op.favorites = account.favorites.map(String);
  if (account.studiedAt && typeof account.studiedAt === "object") op.studiedAt = account.studiedAt;
  if (op.studied === undefined && op.favorites === undefined) return null;
  list.push(op);
  writeRaw(list);
  return op;
}

export function readOps() {
  return readRaw();
}

export function opsForCode(code) {
  const mine = readRaw().filter((o) => String(o.code) === String(code));
  // An operation queued before the queue recorded which account it belonged to
  // has no code, so no account ever claimed it and it sat there across every
  // refresh. A book-only one - nothing but ids of the book's own words to
  // remove, and nothing to write - can only be the cleanup of an older build's
  // copies, which is the same job for whoever is signed in, so it is handed to
  // the account that is active now. Anything that would write a word, or that
  // names a word of somebody's own, is left alone.
  const legacy = readRaw().filter(
    (o) =>
      (o.code == null || String(o.code) === "") &&
      !(Array.isArray(o.upserts) && o.upserts.length) &&
      Array.isArray(o.removes) &&
      o.removes.length > 0 &&
      o.removes.every((id) => String(id).startsWith("book:"))
  );
  return mine.length ? mine.concat(legacy) : legacy;
}

/** The newest queued operation per account: the state the server should end in. */
export function latestOpsByCode() {
  const map = new Map();
  for (const op of readRaw()) {
    const cur = map.get(String(op.code));
    if (!cur || Number(op.seq) > Number(cur.seq)) map.set(String(op.code), op);
  }
  return map;
}

export function clearOps(ids) {
  const drop = new Set((ids || []).map(String));
  if (!drop.size) return;
  writeRaw(readRaw().filter((o) => !drop.has(String(o.id))));
}

/** Turn a queued operation into the accountPatch the server accepts. */
export function opToPatch(op) {
  if (!op || typeof op !== "object") return null;
  const patch = {};
  if (Array.isArray(op.studied)) {
    patch.studied = op.studied.map(String);
    patch.studiedReplace = true;
  }
  if (Array.isArray(op.favorites)) {
    patch.favorites = op.favorites.map(String);
    patch.favoritesReplace = true;
  }
  if (op.studiedAt && typeof op.studiedAt === "object") patch.studiedAt = op.studiedAt;
  return Object.keys(patch).length ? patch : null;
}

// ---------------------------------------------------------------------------
// Word writes (add / edit / delete). Same idea as progress: a persisted record
// per change, drained in order, so a word added offline survives a reload and
// lands when the network returns. Entries are patched one by one, which is
// idempotent, so re-draining an unconfirmed record is safe.
// ---------------------------------------------------------------------------

/**
 * Drop queued word writes that only carry the book's words.
 *
 * The book's entries are derived on load now, so a queued copy of them is not
 * data the person typed: replaying it would push 1658 entries at a server that
 * already refused them, and then the cleanup would delete them again on the
 * next load. His own queued words are untouched.
 */
export function pruneBookUpserts() {
  try {
    const list = readRaw();
    let changed = false;
    for (const op of list) {
      if (!op || !Array.isArray(op.upserts)) continue;
      const kept = op.upserts.filter((e) => !(e && e.addedBy === "book"));
      if (kept.length !== op.upserts.length) {
        changed = true;
        if (kept.length) op.upserts = kept;
        else delete op.upserts;
      }
    }
    const pruned = list.filter((op) => op && (op.upserts || (op.removes || []).length || op.patch));
    if (changed) writeRaw(pruned);
    return changed;
  } catch (_) {
    return false;
  }
}

export function enqueueEntryOps({ upserts, removes, explicitDelete = false, identityKeys = [] }) {
  const up = Array.isArray(upserts) ? upserts.filter((e) => e && e.id != null) : [];
  const rm = Array.isArray(removes) ? removes.filter((id) => id != null).map(String) : [];
  if (!up.length && !rm.length) return null;
  // What the words were, kept next to the ids: a delete resumed after a reload
  // still has to find them on the server even if a restore changed their ids.
  const keys = Array.isArray(identityKeys)
    ? [...new Set(identityKeys.filter((k) => k != null && k !== "").map(String))].slice(0, 5000)
    : [];
  const list = readRaw();
  // A delete cancels a queued upsert for the same id. Replaying the upsert
  // first would recreate the word and then delete it again, and if the delete
  // is the one that fails the word stays: one record per id, newest wins.
  if (rm.length) {
    const gone = new Set(rm);
    for (const op of list) {
      if (!op || !Array.isArray(op.upserts)) continue;
      op.upserts = op.upserts.filter((e) => !gone.has(String(e && e.id)));
      if (!op.upserts.length) delete op.upserts;
    }
    for (let i = list.length - 1; i >= 0; i--) {
      const op = list[i];
      if (op && !op.upserts && !(op.removes || []).length) list.splice(i, 1);
    }
  }
  const seq = list.length ? Number(list[list.length - 1].seq || 0) + 1 : 1;
  const op = { id: `eop-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, kind: "entry", seq, at: Date.now() };
  if (up.length) op.upserts = up;
  if (rm.length) {
    op.removes = rm;
    // Kept with the durable record: a delete-all resumed after a reload is
    // still the delete the person confirmed, and must not be refused then.
    if (explicitDelete === true) op.explicitDelete = true;
    if (keys.length) op.identityKeys = keys;
  }
  list.push(op);
  writeRaw(list);
  return op;
}

/** Queued word writes, oldest first. */
export function entryOps() {
  return readRaw().filter((o) => o && o.kind === "entry");
}

export function clearEntryOps(ids) {
  clearOps(ids);
}

/**
 * The list the user should see: the server's copy with the queued changes laid
 * over it. A word added offline is visible before it lands, and a word deleted
 * offline does not come back on the next load. Same principle as the progress
 * queue - the screen shows the latest intent, the queue reconciles it.
 */
export function overlayQueuedEntries(entries) {
  const base = Array.isArray(entries) ? entries.slice() : [];
  const ops = entryOps();
  if (!ops.length) return base;
  const existing = new Set(base.map((e) => String(e && e.id)));
  const deleted = new Set();
  const upserts = new Map();
  for (const op of ops) {
    for (const id of op.removes || []) {
      deleted.add(String(id));
      upserts.delete(String(id));
    }
    for (const e of op.upserts || []) {
      if (e && e.id != null) {
        upserts.set(String(e.id), e);
        deleted.delete(String(e.id));
      }
    }
  }
  const out = [];
  for (const e of base) {
    const id = String(e && e.id);
    if (deleted.has(id)) continue;
    out.push(upserts.get(id) || e);
  }
  for (const [id, e] of upserts) {
    if (!existing.has(id) && !deleted.has(id)) out.push(e);
  }
  return out;
}
