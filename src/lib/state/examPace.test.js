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
