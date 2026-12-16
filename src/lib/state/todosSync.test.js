import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  mergeTodoState,
  toCloudTodo,
  hydrateTodosFromCloud,
  loadLocalTodoState,
  saveLocalTodoState,
  attachTodosToAccounts,
  todosDifferFromCloud,
} from "./todosSync.js";

function installStorage() {
  const store = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (k) => (store.has(String(k)) ? store.get(String(k)) : null),
    setItem: (k, v) => store.set(String(k), String(v)),
    removeItem: (k) => store.delete(String(k)),
    clear: () => store.clear(),
  });
  return store;
}

const NOW = Date.now();
const task = (id, updatedAt, extra = {}) => ({ id, text: id, createdAt: 1, updatedAt: NOW + updatedAt, ...extra });

describe("mergeTodoState", () => {
  it("keeps the later edit and does not duplicate the task", () => {
    const local = { todos: [task("a", 100, { text: "older" })], deleted: [] };
    const remote = { todos: [task("a", 200, { text: "newer" })], deleted: [] };
    const out = mergeTodoState(local, remote);
    expect(out.todos).toHaveLength(1);
    expect(out.todos[0].text).toBe("newer");
  });

  it("does not let a device with an old list overwrite a newer one", () => {
    const stale = { todos: [task("a", 50, { text: "stale" })], deleted: [] };
    const fresh = { todos: [task("a", 500, { text: "fresh" })], deleted: [] };
    expect(mergeTodoState(stale, fresh).todos[0].text).toBe("fresh");
  });

  it("keeps a task deleted on another device deleted (tombstone wins)", () => {
    // Device A deleted the task at t=300. Device B still holds the old copy.
    const a = { todos: [], deleted: [{ id: "a", at: NOW + 300 }] };
    const b = { todos: [task("a", 100)], deleted: [] };
    const out = mergeTodoState(b, a);
    expect(out.todos).toHaveLength(0);
    expect(out.deleted).toEqual([{ id: "a", at: NOW + 300 }]);
  });

  it("keeps a task that was edited after it was deleted", () => {
    const deleted = { todos: [], deleted: [{ id: "a", at: NOW + 300 }] };
    const edited = { todos: [task("a", 400, { text: "edited later" })], deleted: [] };
    const out = mergeTodoState(edited, deleted);
    expect(out.todos).toHaveLength(1);
    expect(out.todos[0].text).toBe("edited later");
    expect(out.deleted).toHaveLength(0);
  });

  it("keeps this device's tasks when the cloud copy is empty (first upload)", () => {
    const local = { todos: [task("a", 10), task("b", 20)], deleted: [] };
    const out = mergeTodoState(local, { todos: [], deleted: [] });
    expect(out.todos.map((t) => t.id)).toEqual(["a", "b"]);
  });

  it("never sends a per-device running clock", () => {
    const out = mergeTodoState({ todos: [task("a", 10, { activeSince: 123, workedMs: 5000 })], deleted: [] }, {});
    expect(toCloudTodo(out.todos[0]).activeSince).toBeUndefined();
    expect(toCloudTodo(out.todos[0]).workedMs).toBe(5000);
  });
});

describe("todos and the account record", () => {
  let store;
  beforeEach(() => {
    store = installStorage();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("uploads this device's list on the first sync after it ships", () => {
    saveLocalTodoState("CODE", { todos: [task("a", 10)], deleted: [] });
    const accounts = attachTodosToAccounts([{ code: "CODE", todos: [] }], "CODE");
    expect(accounts[0].todos.map((t) => t.id)).toEqual(["a"]);
  });

  it("merges the cloud copy into the device without losing local tasks", () => {
    saveLocalTodoState("CODE", { todos: [task("local", 10)], deleted: [] });
    const out = hydrateTodosFromCloud("CODE", [task("remote", 20)], []);
    expect(out.todos.map((t) => t.id).sort()).toEqual(["local", "remote"]);
    expect(loadLocalTodoState("CODE").todos.map((t) => t.id).sort()).toEqual(["local", "remote"]);
  });

  it("reports when this device holds something the cloud does not", () => {
    saveLocalTodoState("CODE", { todos: [task("a", 10)], deleted: [] });
    expect(todosDifferFromCloud("CODE", [], [])).toBe(true);
    expect(todosDifferFromCloud("CODE", [task("a", 10)], [])).toBe(false);
  });

  it("sends a delete as a tombstone, not as an empty list", () => {
    saveLocalTodoState("CODE", { todos: [], deleted: [{ id: "a", at: NOW + 500 }] });
    const accounts = attachTodosToAccounts([{ code: "CODE", todos: [task("a", 100)] }], "CODE");
    expect(accounts[0].todos).toHaveLength(0);
    expect(accounts[0].todosDeleted).toEqual([{ id: "a", at: NOW + 500 }]);
  });
});

describe("what actually leaves the device", () => {
  let store;
  beforeEach(() => {
    store = installStorage();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("puts the list into the progress patch that is sent to the account", async () => {
    const { PROGRESS_KEYS } = await import("./storage.js");
    expect(PROGRESS_KEYS).toContain("todos");
    expect(PROGRESS_KEYS).toContain("todosDeleted");
    saveLocalTodoState("CODE", { todos: [task("a", 10)], deleted: [] });
    const accounts = attachTodosToAccounts([{ code: "CODE" }], "CODE");
    const { progressPatchFromAccount } = await import("./cloudFlush.js");
    const patch = progressPatchFromAccount(accounts[0]);
    expect(patch.todos.map((t) => t.id)).toEqual(["a"]);
    expect(patch.todosDeleted).toEqual([]);
  });
});
