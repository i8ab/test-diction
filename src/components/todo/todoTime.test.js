import { describe, it, expect } from "vitest";
import { closeStaleRunning, dueLabel, isOverdue, dueRank, daysBetween } from "./todoTime.js";

describe("closeStaleRunning", () => {
  it("credits a run only up to the last time the page was open", () => {
    const start = 1000000;
    const lastSeen = start + 20 * 60000; // page closed 20 minutes in
    const now = start + 12 * 3600000; // ...and reopened twelve hours later
    const { list, changed } = closeStaleRunning(
      [{ id: "a", activeSince: start, workedMs: 0 }],
      { lastSeen, now }
    );
    expect(changed).toBe(true);
    expect(list[0].activeSince).toBeNull();
    expect(list[0].workedMs).toBe(20 * 60000);
  });

  it("credits nothing when the page was never seen running", () => {
    const start = 5000000;
    const { list } = closeStaleRunning([{ id: "a", activeSince: start, workedMs: 3000 }], { lastSeen: 0, now: start + 3600000 });
    expect(list[0].workedMs).toBe(3000);
    expect(list[0].activeSince).toBeNull();
  });

  it("never credits a negative span when the clock disagrees", () => {
    const start = 9000000;
    const { list } = closeStaleRunning([{ id: "a", activeSince: start, workedMs: 0 }], { lastSeen: start - 5000, now: start + 5000 });
    expect(list[0].workedMs).toBe(0);
  });

  it("leaves stopped tasks and the input untouched", () => {
    const todos = [{ id: "a", activeSince: null, workedMs: 10 }, { id: "b", activeSince: null, workedMs: 0 }];
    const { list, changed } = closeStaleRunning(todos, { lastSeen: 1, now: 2 });
    expect(changed).toBe(false);
    expect(list[0]).toBe(todos[0]);
  });
});

describe("due dates", () => {
  it("counts whole days between day keys", () => {
    expect(daysBetween("2026-12-16", "2026-12-18")).toBe(2);
    expect(daysBetween("2026-12-31", "2027-01-01")).toBe(1);
    expect(daysBetween("nope", "2026-12-18")).toBeNull();
  });

  it("names today, tomorrow, yesterday and the rest", () => {
    expect(dueLabel("2026-12-16", "2026-12-16")).toBe("Today");
    expect(dueLabel("2026-12-17", "2026-12-16")).toBe("Tomorrow");
    expect(dueLabel("2026-12-15", "2026-12-16")).toBe("Yesterday");
    expect(dueLabel("2026-12-19", "2026-12-16")).toBe("Saturday");
    expect(dueLabel("2026-12-30", "2026-12-16")).toBe("30 Dec");
    expect(dueLabel("2026-12-14", "2026-12-16")).toBe("Overdue · 14 Dec");
  });

  it("translates the same labels for Arabic", () => {
    expect(dueLabel("2026-12-16", "2026-12-16", true)).toBe("النهارده");
    expect(dueLabel("2026-12-17", "2026-12-16", true)).toBe("بكرة");
  });

  it("treats today as due, not late", () => {
    expect(isOverdue("2026-12-16", "2026-12-16")).toBe(false);
    expect(isOverdue("2026-12-15", "2026-12-16")).toBe(true);
    expect(isOverdue(null, "2026-12-16")).toBe(false);
  });

  it("ranks due-or-late above upcoming above undated", () => {
    expect(dueRank("2026-12-15", "2026-12-16")).toBe(0);
    expect(dueRank("2026-12-16", "2026-12-16")).toBe(0);
    expect(dueRank("2026-12-20", "2026-12-16")).toBe(1);
    expect(dueRank(null, "2026-12-16")).toBe(2);
  });
});
