/**
 * El-Moasser sync.
 *
 * The questions are his own revision set and they have to survive the device,
 * so they ride the account record the same way the to-do list does: a flat list
 * of items, merged item by item, never replaced wholesale.
 *
 *  - Every question and every word carries its lesson's branch, unit and slot,
 *    an `updatedAt`, and a stable id. On a conflict the later edit wins.
 *  - A delete leaves a tombstone `{id, at}`, because a device that still holds
 *    the old copy would otherwise send the question straight back. A tombstone
 *    only wins against an edit older than itself.
 *  - The local copy stays the source of truth for the screen; the account copy
 *    is merged into it on load and back out on the next change.
 */
import { loadElMoasser, saveElMoasser, questionKey } from "./elMoasser";

const TOMBSTONE_TTL_MS = 90 * 24 * 60 * 60 * 1000;

export function elMoasserDeletedKey(code) {
  return code ? `twoTongues.elMoasserDeleted.${code}` : "twoTongues.elMoasserDeleted";
}

function readJson(key) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const v = JSON.parse(raw);
    return v && typeof v === "object" ? v : null;
  } catch (_) {
    return null;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (_) {
    return false;
  }
}

/** The nested screen state, flattened into one list of items. */
export function flattenState(state) {
  const items = [];
  for (const branch of Object.keys(state || {})) {
    for (const [unit, lessons] of Object.entries(state[branch] || {})) {
      for (const [lesson, data] of Object.entries(lessons || {})) {
        const title = (data && data.title) || lesson;
        for (const q of (data && data.questions) || []) {
          items.push({
            kind: "question",
            // Scoped to its lesson: the same question can legitimately appear in
            // two lessons, and a bare question key would merge them into one.
            id: `${branch}:${unit}:${lesson}:${String(q.key || q.id || questionKey(q))}`,
            branch,
            unit: Number(unit),
            lesson,
            title,
            stem: q.stem,
            options: q.options,
            correct: q.correct,
            type: q.type || "mcq",
            passage: q.passage || "",
            explanation: q.explanation || "",
            source: q.source || "",
            updatedAt: Number(q.addedAt) || 0,
          });
        }
        for (const w of (data && data.words) || []) {
          items.push({
            kind: "word",
            id: `word:${branch}:${unit}:${lesson}:${String(w.word || "").toLowerCase()}`,
            branch,
            unit: Number(unit),
            lesson,
            title,
            word: w.word,
            pos: w.pos || "",
            meaning: w.meaning || "",
            family: Array.isArray(w.family) ? w.family : [],
            updatedAt: Number(w.addedAt) || 0,
          });
        }
      }
    }
  }
  return items;
}

/** And back: one list of items into the nested state the screen reads. */
export function rebuildState(items) {
  const state = {};
  for (const item of items || []) {
    if (!item || !item.branch) continue;
    const unit = String(item.unit);
    state[item.branch] = state[item.branch] || {};
    state[item.branch][unit] = state[item.branch][unit] || {};
    const lesson = state[item.branch][unit][item.lesson] || { title: item.title || item.lesson, questions: [], words: [] };
    if (item.kind === "word") {
      lesson.words = [...(lesson.words || []), {
        word: item.word,
        pos: item.pos,
        meaning: item.meaning,
        family: item.family || [],
        addedAt: item.updatedAt,
      }];
    } else {
      lesson.questions = [...(lesson.questions || []), {
        id: item.id,
        key: String(item.id).split(":").slice(3).join(":") || item.id,
        stem: item.stem,
        options: item.options,
        correct: item.correct,
        type: item.type,
        passage: item.passage,
        explanation: item.explanation,
        source: item.source,
        addedAt: item.updatedAt,
      }];
    }
    state[item.branch][unit][item.lesson] = lesson;
  }
  return state;
}

function tombstoneMap(list) {
  const out = new Map();
  for (const d of list || []) {
    if (!d || !d.id) continue;
    const at = Number(d.at) || 0;
    const id = String(d.id);
    if (!at) continue;
    if (!out.has(id) || out.get(id) < at) out.set(id, at);
  }
  return out;
}

/**
 * Merge two copies.
 * @returns {{items: object[], deleted: {id: string, at: number}[], changed: boolean}}
 */
export function mergeElMoasserState(local = {}, remote = {}, now = Date.now()) {
  const localItems = Array.isArray(local.items) ? local.items : [];
  const remoteItems = Array.isArray(remote.items) ? remote.items : [];
  const deleted = tombstoneMap([...(local.deleted || []), ...(remote.deleted || [])]);
  const byId = new Map();
  let changed = false;

  const add = (item) => {
    if (!item || !item.id) return;
    const seen = byId.get(String(item.id));
    if (!seen) {
      byId.set(String(item.id), item);
      return;
    }
    if ((Number(item.updatedAt) || 0) > (Number(seen.updatedAt) || 0)) {
      byId.set(String(item.id), item);
      changed = true;
    }
  };
  localItems.forEach(add);
  remoteItems.forEach(add);

  const kept = [];
  for (const [id, item] of byId) {
    const delAt = deleted.get(id) || 0;
    const updatedAt = Number(item.updatedAt) || 0;
    if (delAt && delAt >= updatedAt) {
      changed = true;
      continue;
    }
    if (delAt && delAt < updatedAt) deleted.delete(id);
    kept.push(item);
  }
  const live = new Set(kept.map((i) => String(i.id)));
  for (const id of [...deleted.keys()]) if (live.has(id)) deleted.delete(id);

  const deletedList = [...deleted.entries()]
    .filter(([, at]) => now - at < TOMBSTONE_TTL_MS)
    .map(([id, at]) => ({ id, at }))
    .sort((a, b) => a.at - b.at);

  // Whether anything moved is decided by comparing the result with the local
  // copy, not by the flags above: the flags miss the case where the merge added
  // items that the local copy was missing.
  const signature = (items, del) =>
    JSON.stringify({
      i: (items || []).map((i) => [String(i.id), Number(i.updatedAt) || 0]).sort(),
      d: (del || []).map((d) => [String(d.id), Number(d.at) || 0]).sort(),
    });
  changed = signature(kept, deletedList) !== signature(localItems, local.deleted || []);
  return { items: kept, deleted: deletedList, changed };
}

export function loadLocalElMoasser(code) {
  return {
    items: flattenState(loadElMoasser(code)),
    deleted: (readJson(elMoasserDeletedKey(code)) && readJson(elMoasserDeletedKey(code)).list) || [],
  };
}

export function saveLocalElMoasser(code, state) {
  saveElMoasser(code, rebuildState(state.items || []));
  writeJson(elMoasserDeletedKey(code), { list: state.deleted || [] });
}

/** Server → this device. */
export function hydrateElMoasserFromCloud(code, remoteItems, remoteDeleted) {
  if (!code) return loadLocalElMoasser(code);
  const local = loadLocalElMoasser(code);
  const merged = mergeElMoasserState(local, { items: remoteItems || [], deleted: remoteDeleted || [] });
  if (merged.changed) saveLocalElMoasser(code, merged);
  return merged;
}

/** This device → the account record, right before a save. */
export function attachElMoasserToAccounts(accounts, code) {
  if (!code || !Array.isArray(accounts)) return accounts;
  const local = loadLocalElMoasser(code);
  return accounts.map((a) => {
    if (!a || String(a.code) !== String(code)) return a;
    const merged = mergeElMoasserState(local, {
      items: Array.isArray(a.elMoasser) ? a.elMoasser : [],
      deleted: Array.isArray(a.elMoasserDeleted) ? a.elMoasserDeleted : [],
    });
    if (merged.changed) saveLocalElMoasser(code, merged);
    return {
      ...a,
      elMoasser: merged.items,
      elMoasserDeleted: merged.deleted,
      elMoasserUpdatedAt: Date.now(),
    };
  });
}

/** True when this device holds something the account copy does not. */
export function elMoasserDiffersFromCloud(code, remoteItems, remoteDeleted) {
  const local = loadLocalElMoasser(code);
  const remote = { items: remoteItems || [], deleted: remoteDeleted || [] };
  const merged = mergeElMoasserState(local, remote);
  const signature = (state) =>
    JSON.stringify({
      i: (state.items || []).map((i) => [String(i.id), Number(i.updatedAt) || 0]).sort(),
      d: (state.deleted || []).map((d) => [String(d.id), Number(d.at) || 0]).sort(),
    });
  const remoteMerged = mergeElMoasserState(remote, remote);
  return signature(merged) !== signature(remoteMerged);
}

/** Record a delete so no other device can send the item back. */
export function addElMoasserTombstone(code, id, at = Date.now()) {
  if (!id) return;
  const state = loadLocalElMoasser(code);
  const list = (state.deleted || []).filter((d) => String(d.id) !== String(id));
  list.push({ id: String(id), at });
  const cutoff = at - TOMBSTONE_TTL_MS;
  state.deleted = list.filter((d) => Number(d.at) > cutoff).slice(-2000);
  saveLocalElMoasser(code, state);
}
