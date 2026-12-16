/**
 * To-do sync.
 *
 * The list is the one place in this app where a person's own planning can
 * vanish while their words survive, so it is merged item by item and never
 * replaced wholesale:
 *
 *  - Every task carries `id` and `updatedAt`; on a conflict the later edit wins
 *    and the task is never duplicated.
 *  - A delete leaves a tombstone `{id, at}`, because a device that still holds
 *    the old list would otherwise send the task straight back. A tombstone only
 *    wins against an edit that is older than it, so "delete, then edit again"
 *    on another device still keeps the edit.
 *  - `activeSince` is a per-device running clock and never leaves the device:
 *    syncing it would show a task as "working" on a phone that is not working.
 *
 * Local storage stays the source of truth for the screen; the cloud copy is
 * merged into it on load and back out on the next change.
 */

export const TODOS_MAX = 200;
const TOMBSTONE_TTL_MS = 90 * 24 * 60 * 60 * 1000;

export function todoKey(code) {
  return code ? `twoTongues.todos.${code}` : "twoTongues.todos";
}
export function todoDeletedKey(code) {
  return code ? `twoTongues.todosDeleted.${code}` : "twoTongues.todosDeleted";
}

/** The fields worth sending. Anything a screen keeps for itself stays local. */
export function toCloudTodo(t) {
  if (!t || typeof t !== "object" || !t.id) return null;
  const out = {
    id: String(t.id),
    text: String(t.text || "").slice(0, 200),
    done: !!t.done,
    createdAt: Number(t.createdAt) || 0,
    updatedAt: Number(t.updatedAt) || 0,
    priority: ["high", "medium", "low"].includes(t.priority) ? t.priority : "medium",
    workedMs: Math.max(0, Number(t.workedMs) || 0),
  };
  if (t.note) out.note = String(t.note).slice(0, 800);
  if (t.dueDate) out.dueDate = String(t.dueDate);
  if (t.categoryId) out.categoryId = String(t.categoryId);
  if (Array.isArray(t.subtasks) && t.subtasks.length) {
    out.subtasks = t.subtasks
      .filter((s) => s && typeof s.text === "string")
      .slice(0, 30)
      .map((s) => ({ id: String(s.id || ""), text: String(s.text).slice(0, 120), done: !!s.done }));
  }
  return out;
}

function tombstoneMap(list) {
  const out = new Map();
  if (!Array.isArray(list)) return out;
  for (const d of list) {
    if (!d || !d.id) continue;
    const at = Number(d.at) || 0;
    const id = String(d.id);
    if (!at) continue;
    if (!out.has(id) || out.get(id) < at) out.set(id, at);
  }
  return out;
}

/**
 * Merge two copies of the list.
 * @returns {{todos: object[], deleted: {id: string, at: number}[], changed: boolean}}
 */
export function mergeTodoState(local = {}, remote = {}, now = Date.now()) {
  const localTodos = Array.isArray(local.todos) ? local.todos : [];
  const remoteTodos = Array.isArray(remote.todos) ? remote.todos : [];
  const deleted = tombstoneMap([...(local.deleted || []), ...(remote.deleted || [])]);
  const byId = new Map();
  let changed = false;

  const add = (t) => {
    const clean = toCloudTodo(t);
    if (!clean) return;
    const seen = byId.get(clean.id);
    if (!seen) {
      byId.set(clean.id, t);
      return;
    }
    const seenAt = Number(seen.updatedAt) || 0;
    const thisAt = clean.updatedAt || 0;
    // Later edit wins; on a tie the local copy stays, so a device cannot keep
    // flip-flopping an identical task between two renders.
    if (thisAt > seenAt) {
      byId.set(clean.id, t);
      changed = true;
    }
  };
  localTodos.forEach(add);
  remoteTodos.forEach(add);

  const kept = [];
  for (const [id, t] of byId) {
    const delAt = deleted.get(id) || 0;
    const updatedAt = Number(t.updatedAt) || 0;
    if (delAt && delAt >= updatedAt) {
      changed = true;
      continue; // deleted, and not edited since
    }
    if (delAt && delAt < updatedAt) deleted.delete(id); // edited after the delete
    kept.push(t);
  }

  const live = new Set(kept.map((t) => String(t.id)));
  for (const id of [...deleted.keys()]) {
    if (live.has(id)) deleted.delete(id);
  }

  // Bound both sides: a task list is a list, not a log.
  const sorted = kept.sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0));
  const trimmed = sorted.length > TODOS_MAX ? sorted.slice(sorted.length - TODOS_MAX) : sorted;
  if (trimmed.length !== sorted.length) changed = true;

  const deletedList = [...deleted.entries()]
    .filter(([, at]) => now - at < TOMBSTONE_TTL_MS)
    .map(([id, at]) => ({ id, at }))
    .sort((a, b) => a.at - b.at);

  if (deletedList.length !== deleted.size) changed = true;
  if (!changed) {
    // Nothing moved: report the caller's own objects so it can skip a write.
    changed =
      localTodos.length !== trimmed.length ||
      deletedList.length !== (Array.isArray(local.deleted) ? local.deleted.length : 0);
  }

  return { todos: trimmed, deleted: deletedList, changed };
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

export function loadLocalTodoState(code) {
  const todos = readJson(todoKey(code));
  const deleted = readJson(todoDeletedKey(code));
  return {
    todos: Array.isArray(todos) ? todos : [],
    deleted: Array.isArray(deleted) ? deleted : [],
  };
}

export function saveLocalTodoState(code, state) {
  writeJson(todoKey(code), (state.todos || []).slice(0, TODOS_MAX));
  writeJson(todoDeletedKey(code), state.deleted || []);
}

/** Server → this device. */
export function hydrateTodosFromCloud(code, remoteTodos, remoteDeleted) {
  if (!code) return loadLocalTodoState(code);
  const local = loadLocalTodoState(code);
  const merged = mergeTodoState(local, { todos: remoteTodos || [], deleted: remoteDeleted || [] });
  if (merged.changed) saveLocalTodoState(code, merged);
  return merged;
}

/** This device → the account record, right before a save. */
export function attachTodosToAccounts(accounts, code) {
  if (!code || !Array.isArray(accounts)) return accounts;
  const local = loadLocalTodoState(code);
  return accounts.map((a) => {
    if (!a || String(a.code) !== String(code)) return a;
    const merged = mergeTodoState(local, { todos: a.todos || [], deleted: a.todosDeleted || [] });
    if (merged.changed) saveLocalTodoState(code, merged);
    return {
      ...a,
      todos: merged.todos.map(toCloudTodo).filter(Boolean),
      todosDeleted: merged.deleted,
      todosUpdatedAt: Date.now(),
    };
  });
}


/** Record a delete so no other device can send the task back. */
export function addTodoTombstone(code, id, at = Date.now()) {
  if (!id) return;
  const state = loadLocalTodoState(code);
  const list = state.deleted.filter((d) => String(d.id) !== String(id));
  list.push({ id: String(id), at });
  const cutoff = at - TOMBSTONE_TTL_MS;
  state.deleted = list.filter((d) => Number(d.at) > cutoff).slice(-500);
  saveLocalTodoState(code, state);
}

/** True when this device has already recorded that task as deleted. */
export function isTodoDeleted(code, id) {
  return loadLocalTodoState(code).deleted.some((d) => String(d.id) === String(id));
}

/**
 * True when this device holds something the cloud copy does not: a task the
 * server is missing, a newer edit, or a delete it has not heard about yet.
 */
export function todosDifferFromCloud(code, remoteTodos, remoteDeleted) {
  const local = loadLocalTodoState(code);
  const remote = { todos: remoteTodos || [], deleted: remoteDeleted || [] };
  const merged = mergeTodoState(local, remote);
  const signature = (state) =>
    JSON.stringify({
      t: (state.todos || []).map((t) => [String(t.id), Number(t.updatedAt) || 0, !!t.done]).sort(),
      d: (state.deleted || []).map((d) => [String(d.id), Number(d.at) || 0]).sort(),
    });
  const remoteMerged = mergeTodoState(remote, remote);
  return signature(merged) !== signature(remoteMerged);
}
