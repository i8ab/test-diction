import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mergeLearningProgress } from "../lib/progressMerge.js";
import {
  attachTodosToAccounts,
  hydrateTodosFromCloud,
  addTodoTombstone,
  saveLocalTodoState,
  loadLocalTodoState,
  toCloudTodo,
} from "../src/lib/state/todosSync.js";
import { progressPatchFromAccount } from "../src/lib/state/cloudFlush.js";
import { sanitizeAccount } from "../lib/accountSanitize.js";

/**
 * The whole path a task takes, minus the HTTP: device → account patch → the
 * server's merge → another device's load. This is the part unit tests on one
 * side of the wire cannot see.
 */

const CODE = "e1KEKotH6SvnPjTH";
const NOW = Date.now();
const task = (id, at, extra = {}) => ({ id, text: id, createdAt: NOW, updatedAt: NOW + at, ...extra });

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

/** What the client sends for this device. */
function sendFromDevice(row) {
  const accounts = attachTodosToAccounts([{ code: CODE, ...row }], CODE);
  const patch = progressPatchFromAccount(accounts[0]);
  return patch || {};
}

/** What the server stores after receiving a patch. */
function serverApply(row, patch) {
  return mergeLearningProgress(row, { ...patch, code: CODE });
}

describe("a task's round trip through the account", () => {
  let store;
  beforeEach(() => {
    store = installStorage();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("uploads what is already on the device, then shows it on the other one", () => {
    saveLocalTodoState(CODE, { todos: [task("buy-paper", 0)], deleted: [] });
    let server = serverApply({ code: CODE }, sendFromDevice({}));
    expect(server.todos.map((t) => t.id)).toEqual(["buy-paper"]);

    // A second device with an empty list picks it up.
    store.clear();
    const onPhone = hydrateTodosFromCloud(CODE, server.todos, server.todosDeleted);
    expect(onPhone.todos.map((t) => t.id)).toEqual(["buy-paper"]);
  });

  it("keeps a delete deleted when the other device still holds the task", () => {
    // Both devices start with the task.
    const shared = [task("buy-paper", 0)];
    let server = serverApply({ code: CODE }, sendFromDevice({ todos: shared }));

    // Device B deletes it and syncs.
    saveLocalTodoState(CODE, { todos: [], deleted: [] });
    addTodoTombstone(CODE, "buy-paper", NOW + 5000);
    server = serverApply(server, sendFromDevice(server));

    // Device A still holds the old list and syncs its copy back.
    store.clear();
    saveLocalTodoState(CODE, { todos: [task("buy-paper", 0)], deleted: [] });
    server = serverApply(server, sendFromDevice(server));
    expect(server.todos).toHaveLength(0);

    // ...and the task does not come back on the next load either.
    store.clear();
    const onDeviceA = hydrateTodosFromCloud(CODE, server.todos, server.todosDeleted);
    expect(onDeviceA.todos).toHaveLength(0);
  });

  it("keeps the later edit from two devices and never duplicates the task", () => {
    let server = serverApply({ code: CODE }, sendFromDevice({ todos: [task("a", 10, { text: "first" })] }));

    saveLocalTodoState(CODE, { todos: [task("a", 10, { text: "first" })], deleted: [] });
    server = serverApply(server, sendFromDevice(server));

    // Second device edits it later.
    store.clear();
    saveLocalTodoState(CODE, { todos: [task("a", 900, { text: "edited later" })], deleted: [] });
    server = serverApply(server, sendFromDevice(server));
    expect(server.todos).toHaveLength(1);
    expect(server.todos[0].text).toBe("edited later");

    // First device, still holding its older copy, cannot undo it.
    store.clear();
    saveLocalTodoState(CODE, { todos: [task("a", 10, { text: "first" })], deleted: [] });
    server = serverApply(server, sendFromDevice(server));
    expect(server.todos).toHaveLength(1);
    expect(server.todos[0].text).toBe("edited later");
  });

  it("carries the list back to its owner and to nobody else", () => {
    const row = { code: CODE, todos: [toCloudTodo(task("a", 0))], todosDeleted: [] };
    expect(sanitizeAccount(row, { includePrivateProgress: true }).todos).toHaveLength(1);
    expect(sanitizeAccount(row, { includePrivateProgress: false }).todos).toBeUndefined();
  });

  it("does not lose a task whose upload failed partway", () => {
    // The save never reached the server: the device still holds everything.
    saveLocalTodoState(CODE, { todos: [task("a", 0), task("b", 0)], deleted: [] });
    const server = { code: CODE }; // upload failed
    expect(loadLocalTodoState(CODE).todos).toHaveLength(2);
    // The retry sends both.
    const retried = serverApply(server, sendFromDevice(server));
    expect(retried.todos.map((t) => t.id).sort()).toEqual(["a", "b"]);
  });
});
