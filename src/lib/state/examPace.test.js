import { describe, it, expect } from "vitest";
import { examPace } from "./exam";

const DAY = 86400000;

describe("examPace", () => {
  it("spreads what is left over the days left, rounding up", () => {
    const p = examPace({ toLearn: 100, msLeft: 10 * DAY, doneToday: 0 });
    expect(p.daysLeft).toBe(10);
    expect(p.perDay).toBe(10);
    expect(p.remaining).toBe(100);
  });

  it("rounds up so the total is reachable", () => {
    expect(examPace({ toLearn: 101, msLeft: 10 * DAY }).perDay).toBe(11);
  });

  it("treats part of a day as a whole day", () => {
    const p = examPace({ toLearn: 9, msLeft: 2.2 * DAY });
    expect(p.daysLeft).toBe(3);
    expect(p.perDay).toBe(3);
  });

  it("never divides by zero when the exam is today", () => {
    const p = examPace({ toLearn: 5, msLeft: 60000 });
    expect(p.daysLeft).toBe(1);
    expect(p.perDay).toBe(5);
  });

  it("asks for nothing when there is nothing left to learn", () => {
    const p = examPace({ toLearn: 0, msLeft: 5 * DAY, doneToday: 4 });
    expect(p.perDay).toBe(0);
    expect(p.onTrack).toBe(true);
  });

  it("says whether today already covers the pace", () => {
    expect(examPace({ toLearn: 30, msLeft: 3 * DAY, doneToday: 10 }).onTrack).toBe(true);
    expect(examPace({ toLearn: 30, msLeft: 3 * DAY, doneToday: 9 }).onTrack).toBe(false);
  });
});

describe("daysUntilActiveExam", () => {
  it("counts from the active exam's own time, not from midnight", async () => {
    const { daysUntilActiveExam } = await import("./exam");
    const now = new Date("2026-12-17T12:00:00").getTime();
    const cfg = { enabled: true, exams: [{ id: "e1", date: "2026-12-27", time: "09:00", labelEn: "x" }] };
    const days = daysUntilActiveExam(cfg, now);
    // 9.875 whole days left, floored the way the banner floors it.
    expect(days).toBe(9);
  });

  it("returns nothing when the queue is off or empty", async () => {
    const { daysUntilActiveExam } = await import("./exam");
    expect(daysUntilActiveExam({ enabled: false, exams: [] })).toBeNull();
    expect(daysUntilActiveExam(null)).toBeNull();
  });
});

describe("one day count everywhere", () => {
  it("takes the countdown's whole days when they are given", () => {
    const DAY = 86400000;
    // 2.2 days of time left: the countdown strip shows 2 whole days.
    const p = examPace({ toLearn: 6, msLeft: 2.2 * DAY, daysLeft: 2 });
    expect(p.daysLeft).toBe(2);
    expect(p.perDay).toBe(3);
  });
});
