import { describe, it, expect } from "vitest";
import { buildStudyPlan } from "./studyPlan";

const DAY = 86400000;
const now = Date.UTC(2026, 11, 16, 0, 0, 0);
const entries = Array.from({ length: 30 }, (_, i) => ({ id: "w" + i }));

describe("buildStudyPlan", () => {
  it("puts overdue cards first, most overdue first", () => {
    const studiedIds = new Set(["w1", "w2", "w3"]);
    const srsDueAt = { w1: now - DAY, w2: now - 5 * DAY, w3: now + DAY };
    const r = buildStudyPlan({ entries, studiedIds, srsDueAt, now, dailyTarget: 5 });
    expect(r.due).toEqual(["w2", "w1"]);
    expect(r.ids.slice(0, 2)).toEqual(["w2", "w1"]);
  });

  it("ranks weak words by how often they were answered wrong", () => {
    const studiedIds = new Set(["w1", "w2", "w3"]);
    const wrongCounts = { w1: 1, w2: 4, w3: 0 };
    const r = buildStudyPlan({ entries, studiedIds, srsDueAt: {}, wrongCounts, now, dailyTarget: 10 });
    expect(r.weak.slice(0, 2)).toEqual(["w2", "w1"]);
  });

  it("fills the rest of the plan with words not studied yet", () => {
    const r = buildStudyPlan({ entries, studiedIds: new Set(), now, dailyTarget: 7 });
    expect(r.ids.length).toBe(7);
    expect(r.fresh.length).toBe(7);
    expect(r.due.length).toBe(0);
  });

  it("never exceeds the daily target", () => {
    const studiedIds = new Set(entries.map((e) => e.id));
    const srsDueAt = Object.fromEntries(entries.map((e) => [e.id, now - DAY]));
    const r = buildStudyPlan({ entries, studiedIds, srsDueAt, now, dailyTarget: 4 });
    expect(r.ids.length).toBe(4);
  });

  it("raises the target as the exam gets closer", () => {
    const far = buildStudyPlan({ entries, now, dailyTarget: 10, examDate: now + 30 * DAY });
    const soon = buildStudyPlan({ entries, now, dailyTarget: 10, examDate: now + 5 * DAY });
    expect(far.target).toBe(10);
    expect(soon.target).toBe(20);
    expect(soon.ids.length).toBe(20);
  });

  it("says so when there is nothing to study", () => {
    const r = buildStudyPlan({ entries: [], now });
    expect(r.ids).toEqual([]);
    expect(r.line.en).toMatch(/Nothing to study/);
    expect(r.line.ar).toMatch(/مفيش/);
  });

  it("states the plan in one line, both languages", () => {
    const studiedIds = new Set(["w0"]);
    const srsDueAt = { w0: now - DAY };
    const r = buildStudyPlan({ entries, studiedIds, srsDueAt, now, dailyTarget: 3, examDate: now + 3 * DAY });
    expect(r.line.en).toContain("1 due");
    expect(r.line.ar).toContain("١ مستحقة");
    expect(r.line.en).toContain("3d to the exam");
  });
});
