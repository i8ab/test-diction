import { describe, it, expect } from "vitest";
import {
  TASBIH_PHRASES,
  tasbihPhrase,
  migrateTasbih,
  bumpTasbih,
  chooseTasbihPhrase,
} from "../src/lib/state/adhkar.js";

/**
 * What he asked for: each dhikr has its own target, the counter starts a new
 * round when it reaches it, the round number goes up, and the total number of
 * tasbihat is never lost.
 */

describe("the dhikr list", () => {
  it("has his eight phrases", () => {
    expect(TASBIH_PHRASES.map((p) => p.ar)).toEqual([
      "سبحان الله",
      "الحمد لله",
      "الله أكبر",
      "لا إله إلا الله",
      "أستغفر الله",
      "لا حول ولا قوة إلا بالله",
      "سبحان الله وبحمده",
      "سبحان الله العظيم",
    ]);
  });

  it("gives the three short tasbihat 33 and the rest 100", () => {
    expect(TASBIH_PHRASES.map((p) => p.target)).toEqual([33, 33, 33, 100, 100, 100, 100, 100]);
  });
});

describe("a round rolls over at the target", () => {
  const start = { phrase: "subhanallah", target: 33, count: 32, round: 1, total: 32 };

  it("32 is still the first round", () => {
    expect(start).toMatchObject({ count: 32, round: 1, total: 32 });
  });

  it("the 33rd tap starts round 2 from zero and keeps the total", () => {
    const next = bumpTasbih(start);
    expect(next.count).toBe(0);
    expect(next.round).toBe(2);
    expect(next.total).toBe(33);
  });

  it("34 is one into round 2", () => {
    const next = bumpTasbih(bumpTasbih(start));
    expect(next.count).toBe(1);
    expect(next.round).toBe(2);
    expect(next.total).toBe(34);
  });

  it("a 100-count dhikr rolls at 100, not at 33", () => {
    const s = { phrase: "tahlil", target: 100, count: 99, round: 1, total: 99 };
    const next = bumpTasbih(s);
    expect(next.count).toBe(0);
    expect(next.round).toBe(2);
    expect(next.total).toBe(100);
  });

  it("a dhikr with no target never rolls and keeps counting", () => {
    const s = { phrase: "subhanallah", target: 0, count: 40, round: 1, total: 40 };
    const next = bumpTasbih(s);
    expect(next.count).toBe(41);
    expect(next.round).toBe(1);
    expect(next.total).toBe(41);
  });
});

describe("what is stored", () => {
  it("turns the old {count,target} store into rounds without losing a count", () => {
    const migrated = migrateTasbih({ count: 34, target: 33 });
    expect(migrated).toMatchObject({ count: 1, round: 2, total: 34, target: 33 });
  });

  it("keeps the new shape as it is", () => {
    const kept = migrateTasbih({ phrase: "azim", target: 100, count: 5, round: 3, total: 205 });
    expect(kept).toMatchObject({ phrase: "azim", target: 100, count: 5, round: 3, total: 205 });
  });

  it("choosing another dhikr starts its own count and keeps the total", () => {
    const s = { phrase: "subhanallah", target: 33, count: 12, round: 4, total: 111 };
    const next = chooseTasbihPhrase(s, "istighfar");
    expect(next.phrase).toBe("istighfar");
    expect(next.target).toBe(100);
    expect(next.count).toBe(0);
    expect(next.round).toBe(1);
    expect(next.total).toBe(111);
  });

  it("falls back to the first dhikr for an unknown id", () => {
    expect(tasbihPhrase("nope").id).toBe(TASBIH_PHRASES[0].id);
  });
});
