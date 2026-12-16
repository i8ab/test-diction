import { describe, it, expect } from "vitest";
import { mergeLearningProgress } from "../lib/progressMerge.js";

const NOW = Date.now();
const task = (id, at, extra = {}) => ({ id, text: id, createdAt: NOW, updatedAt: NOW + at, ...extra });

describe("server-side to-do merge", () => {
  it("keeps the later edit instead of replacing the list", () => {
    const out = mergeLearningProgress(
      { todos: [task("a", 10, { text: "old" })] },
      { todos: [task("a", 20, { text: "new" })] }
    );
    expect(out.todos).toHaveLength(1);
    expect(out.todos[0].text).toBe("new");
  });

  it("never resurrects a task deleted on another device", () => {
    const out = mergeLearningProgress(
      { todos: [task("a", 10)], todosDeleted: [{ id: "a", at: NOW + 20 }] },
      { todos: [task("a", 10)], todosDeleted: [] }
    );
    expect(out.todos).toHaveLength(0);
    expect(out.todosDeleted.map((d) => d.id)).toEqual(["a"]);
  });

  it("keeps an edit made after the delete", () => {
    const out = mergeLearningProgress(
      { todos: [task("a", 10)], todosDeleted: [{ id: "a", at: NOW + 20 }] },
      { todos: [task("a", 30, { text: "edited" })], todosDeleted: [] }
    );
    expect(out.todos.map((t) => t.text)).toEqual(["edited"]);
    expect(out.todosDeleted).toHaveLength(0);
  });

  it("unions two devices' tasks without duplicating an id", () => {
    const out = mergeLearningProgress({ todos: [task("a", 10)] }, { todos: [task("a", 10), task("b", 5)] });
    expect(out.todos.map((t) => t.id).sort()).toEqual(["a", "b"]);
  });

  it("leaves other progress fields untouched", () => {
    const out = mergeLearningProgress({ studied: ["w1"], todos: [] }, { todos: [task("a", 1)] });
    expect(out.studied).toEqual(["w1"]);
  });
});
