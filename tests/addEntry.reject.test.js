import { describe, it, expect, vi } from "vitest";
import { addEntry } from "../src/lib/state/entryMutations.js";

/**
 * The extractor is not the only door into the shared dictionary: the manual add
 * and the CSV import both write rows too. These pin the rule at that door, and
 * that a refusal is said out loud instead of dropping the row.
 */
function harness(entries = []) {
  const toasts = [];
  const writes = [];
  return {
    toasts,
    writes,
    args: {
      newEntry: {},
      section: "en-ar",
      sectionEntries: entries,
      entries,
      accountCode: "A",
      name: "Test",
      cfg: { shortLabel: "EN-AR" },
      appIsAr: false,
      persistEntries: async (fn, logFn) => {
        const next = fn(entries);
        if (next !== entries) writes.push(next[next.length - 1]);
        if (typeof logFn === "function") logFn();
      },
      onCloseAdd: () => {},
      showToast: (m) => toasts.push(m),
    },
  };
}

const base = { word: "achieve", meaning: "يحقق", pos: "verb" };

describe("addEntry refuses what is not a word", () => {
  it("rejects page markup and says why", async () => {
    const h = harness();
    const res = await addEntry({ ...h.args, newEntry: { ...base, word: "DOCTYPE" } });
    expect(res.rejected).toBe("markup");
    expect(h.writes).toHaveLength(0);
    expect(h.toasts[0]).toMatch(/markup|stylesheet/i);
  });

  it("rejects a row with no meaning and writes nothing", async () => {
    const h = harness();
    const res = await addEntry({ ...h.args, newEntry: { word: "achieve", pos: "verb" } });
    expect(res.rejected).toBe("no_meaning");
    expect(h.writes).toHaveLength(0);
    expect(h.toasts[0]).toMatch(/meaning/i);
  });

  it("rejects a random id token", async () => {
    const h = harness();
    const res = await addEntry({ ...h.args, newEntry: { ...base, word: "mxpdj57myeu6oonp" } });
    expect(res.rejected).toBe("random_id");
    expect(h.writes).toHaveLength(0);
  });

  it("accepts a real word and stores a valid pos even when none was picked", async () => {
    const h = harness();
    const res = await addEntry({ ...h.args, newEntry: { word: "achieve", meaning: "يحقق" } });
    expect(res.ok).toBe(true);
    expect(h.writes).toHaveLength(1);
    expect(h.writes[0].pos).toBe("unclassified");
  });

  it("still refuses a duplicate headword in the same section", async () => {
    const h = harness([{ id: "e1", section: "en-ar", word: "achieve", meaning: "يحقق", pos: "verb" }]);
    const res = await addEntry({ ...h.args, newEntry: base });
    expect(res.duplicate && res.duplicate.word).toBe("achieve");
    expect(h.writes).toHaveLength(0);
  });
});
