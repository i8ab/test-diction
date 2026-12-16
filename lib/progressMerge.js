/**
 * Server-side merge for learning progress fields.
 * Prevents a shorter/empty client snapshot from wiping studied/favorites/etc.
 */

function asIdList(v) {
  if (!Array.isArray(v)) return [];
  const out = [];
  const seen = new Set();
  for (const id of v) {
    const s = String(id);
    if (!s || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
  }
  return out;
}

function unionIdLists(a, b) {
  return asIdList([...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])]);
}

function mergeStudiedAt(prev, incoming) {
  const P = prev && typeof prev === "object" && !Array.isArray(prev) ? prev : {};
  const I = incoming && typeof incoming === "object" && !Array.isArray(incoming) ? incoming : {};
  const out = { ...P };
  for (const [k, v] of Object.entries(I)) {
    const pv = Number(P[k]) || 0;
    const iv = Number(v) || 0;
    out[k] = Math.max(pv, iv) || v;
  }
  // Keep local-only timestamps from prev
  for (const [k, v] of Object.entries(P)) {
    if (out[k] === undefined) out[k] = v;
  }
  return out;
}

function mergeAchievements(prev, incoming) {
  if (Array.isArray(prev) || Array.isArray(incoming)) {
    return unionIdLists(prev, incoming);
  }
  if (
    prev &&
    typeof prev === "object" &&
    incoming &&
    typeof incoming === "object"
  ) {
    return { ...prev, ...incoming };
  }
  if (incoming !== undefined) return incoming;
  return prev;
}

function maxXp(prev, incoming) {
  const p = Number(prev);
  const i = Number(incoming);
  if (Number.isFinite(p) && Number.isFinite(i)) return Math.max(p, i);
  if (Number.isFinite(i)) return i;
  if (Number.isFinite(p)) return p;
  return incoming !== undefined ? incoming : prev;
}

/**
 * Merge progress from `incoming` onto `prev` (DB row).
 * - studied / favorites: UNION (unless studiedReplace / favoritesReplace)
 * - studiedAt: per-id max timestamp
 * - achievements: union or shallow object merge
 * - xp: max numeric
 * Other keys on incoming still overwrite (caller controls allowlist).
 */
export function mergeLearningProgress(prev, incoming) {
  const base = prev && typeof prev === "object" ? prev : {};
  const inc = incoming && typeof incoming === "object" ? incoming : {};
  const out = { ...base, ...inc };

  if (inc.studiedReplace === true && Array.isArray(inc.studied)) {
    out.studied = asIdList(inc.studied);
  } else if (inc.studied !== undefined || base.studied !== undefined) {
    out.studied = unionIdLists(base.studied, inc.studied);
  }

  if (inc.favoritesReplace === true && Array.isArray(inc.favorites)) {
    out.favorites = asIdList(inc.favorites);
  } else if (inc.favorites !== undefined || base.favorites !== undefined) {
    out.favorites = unionIdLists(base.favorites, inc.favorites);
  }

  if (inc.studiedAt !== undefined || base.studiedAt !== undefined) {
    out.studiedAt = mergeStudiedAt(base.studiedAt, inc.studiedAt);
  }

  if (inc.achievements !== undefined || base.achievements !== undefined) {
    out.achievements = mergeAchievements(base.achievements, inc.achievements);
  }

  if (inc.xp !== undefined || base.xp !== undefined) {
    out.xp = maxXp(base.xp, inc.xp);
  }

  /** A deterministic key for a record that carries no id of its own. */
function stableKey(obj) {
  const keys = Object.keys(obj).sort();
  const parts = [];
  for (const k of keys) {
    const v = obj[k];
    if (v === null || typeof v === "object") continue;
    parts.push(`${k}=${String(v)}`);
  }
  return parts.join("|");
}

// Quiz history: union by id (fall back to the finish time), newest last, so
  // two devices cannot erase each other's sessions. A finished quiz is a fact,
  // not a snapshot, so a shorter incoming list never wins.
  /**
   * To-dos. Never a wholesale replace: a device that was offline for a week
   * must not overwrite a newer list, an edit must not duplicate a task, and a
   * delete must survive a device that still holds the old task. Item wins by
   * its own edit time; a tombstone beats any edit older than it. Mirrors
   * src/lib/state/todosSync.js on the client.
   */
  if (inc.todos !== undefined || base.todos !== undefined || inc.todosDeleted !== undefined) {
    const byId = new Map();
    const consider = (t) => {
      if (!t || typeof t !== "object" || !t.id) return;
      const id = String(t.id);
      const seen = byId.get(id);
      if (!seen || (Number(t.updatedAt) || 0) > (Number(seen.updatedAt) || 0)) byId.set(id, t);
    };
    for (const t of Array.isArray(base.todos) ? base.todos : []) consider(t);
    for (const t of Array.isArray(inc.todos) ? inc.todos : []) consider(t);

    const tombstones = new Map();
    const noteStone = (d) => {
      if (!d || !d.id) return;
      const id = String(d.id);
      const at = Number(d.at) || 0;
      if (!at) return;
      if (!tombstones.has(id) || tombstones.get(id) < at) tombstones.set(id, at);
    };
    for (const d of Array.isArray(base.todosDeleted) ? base.todosDeleted : []) noteStone(d);
    for (const d of Array.isArray(inc.todosDeleted) ? inc.todosDeleted : []) noteStone(d);

    const kept = [];
    for (const [id, t] of byId) {
      const delAt = tombstones.get(id) || 0;
      if (delAt && delAt >= (Number(t.updatedAt) || 0)) continue;
      if (delAt) tombstones.delete(id); // edited after the delete: keep the edit
      kept.push(t);
    }
    kept.sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0));
    out.todos = kept.length > 200 ? kept.slice(kept.length - 200) : kept;
    const live = new Set(out.todos.map((t) => String(t.id)));
    const cutoff = Date.now() - 90 * 24 * 60 * 60 * 1000;
    out.todosDeleted = [...tombstones.entries()]
      .filter(([id, at]) => !live.has(id) && at > cutoff)
      .map(([id, at]) => ({ id, at }))
      .sort((a, b) => a.at - b.at);
  }

  if (Array.isArray(inc.quizHistory) || Array.isArray(base.quizHistory)) {
    const seen = new Set();
    const combined = [];
    for (const q of [
      ...(Array.isArray(base.quizHistory) ? base.quizHistory : []),
      ...(Array.isArray(inc.quizHistory) ? inc.quizHistory : []),
    ]) {
      if (!q || typeof q !== "object") continue;
      // A row with no id, sessionId or finish time used to be dropped here,
      // which loses a finished quiz silently: the write succeeded and the
      // record vanished on the next merge. Mint a key from the row's own
      // contents instead, so a retry of the same row still collides with
      // itself (same contents, same key) and a different row keeps its own.
      const key =
        String(q.id || q.sessionId || q.at || "") || `k:${stableKey(q)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      combined.push(q);
    }
    combined.sort((a, b) => (Number(a.at) || 0) - (Number(b.at) || 0));
    out.quizHistory = combined.slice(-200);
  }

  // Optional: merge xpHistory arrays by union of stringified entries (cap later)
  if (Array.isArray(inc.xpHistory) || Array.isArray(base.xpHistory)) {
    const combined = [
      ...(Array.isArray(base.xpHistory) ? base.xpHistory : []),
      ...(Array.isArray(inc.xpHistory) ? inc.xpHistory : []),
    ];
    // keep last 200
    out.xpHistory = combined.slice(-200);
  }

  delete out.studiedReplace;
  delete out.favoritesReplace;
  return out;
}

/**
 * Apply mergeLearningProgress inside a full account row merge (prev DB, incoming client).
 */
export function mergeAccountProgressRow(prev, incoming) {
  if (!prev) return incoming;
  if (!incoming) return prev;
  const merged = mergeLearningProgress(prev, incoming);
  // Preserve identity / privilege from prev unless incoming explicitly managed elsewhere
  merged.code = prev.code;
  return merged;
}

export default {
  mergeLearningProgress,
  mergeAccountProgressRow,
};
