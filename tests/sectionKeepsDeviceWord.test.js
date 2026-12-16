import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { mergeSectionKeepingLocal } from "../src/lib/state/localOnlyEntries.js";

/**
 * A section is replaced whenever the app loads it: at boot, when the person
 * switches section, when the soft sync refreshes, when the admin panel loads
 * everything. Replacing it by id alone lost two kinds of row: the same word
 * under an id a restore changed (so it showed twice, and deleting the device's
 * copy deleted nothing on the server) and a word only this device has.
 */

const serverRow = (id, word, meaning) => ({ id, section: "en-ar", word, meaning });

describe("mergeSectionKeepingLocal", () => {
  it("adopts the server's row when the device holds the same word under another id", () => {
    const current = [serverRow("old1", "apple", "تفاحة")];
    const incoming = [serverRow("srv1", "apple", "تفاحة")];
    const out = mergeSectionKeepingLocal(current, incoming, "en-ar");
    expect(out.entries.map((e) => e.id)).toEqual(["srv1"]);
    expect(out.adopted.map((e) => e.id)).toEqual(["old1"]);
    expect(out.localOnly).toHaveLength(0);
  });

  it("keeps a word only this device has, and hands it back to be sent", () => {
    const current = [
      serverRow("srv1", "apple", "تفاحة"),
      { id: "dev1", section: "en-ar", word: "zzz only here", meaning: "" },
    ];
    const incoming = [serverRow("srv1", "apple", "تفاحة")];
    const out = mergeSectionKeepingLocal(current, incoming, "en-ar");
    expect(out.entries.map((e) => e.id)).toEqual(["srv1", "dev1"]);
    expect(out.localOnly.map((e) => e.id)).toEqual(["dev1"]);
  });

  it("leaves the other sections alone", () => {
    const current = [
      serverRow("srv1", "apple", "تفاحة"),
      { id: "ar1", section: "ar-ar", word: "كتاب", meaning: "book" },
    ];
    const incoming = [serverRow("srv1", "apple", "تفاحة")];
    const out = mergeSectionKeepingLocal(current, incoming, "en-ar");
    expect(out.entries.map((e) => e.id).sort()).toEqual(["ar1", "srv1"]);
    expect(out.localOnly).toHaveLength(0);
  });

  it("a row the server no longer lists is kept, not deleted by the load", () => {
    const current = [serverRow("srv1", "apple", "تفاحة")];
    const out = mergeSectionKeepingLocal(current, [], "en-ar");
    expect(out.entries.map((e) => e.id)).toEqual(["srv1"]);
    expect(out.localOnly.map((e) => e.id)).toEqual(["srv1"]);
  });

  it("uses the caller's merge so a light server list does not strip heavy fields", () => {
    const current = [{ id: "srv1", section: "en-ar", word: "apple", meaning: "تفاحة", studied: true }];
    const incoming = [{ id: "srv1", section: "en-ar", word: "apple", meaning: "تفاحة" }];
    const heavyMerge = (cur, list, sec) => [
      ...(cur || [])
        .filter((e) => e && e.section !== sec)
        .concat((list || []).map((e) => {
          const old = (cur || []).find((c) => c && String(c.id) === String(e.id));
          return old ? { ...old, ...e } : e;
        })),
    ];
    const out = mergeSectionKeepingLocal(current, incoming, "en-ar", heavyMerge);
    expect(out.entries[0].studied).toBe(true);
  });
});

describe("every place that replaces a section uses it", () => {
  const app = readFileSync(fileURLToPath(new URL("../src/App.jsx", import.meta.url)), "utf8");

  it("the section switch, the soft sync and the admin load do not merge by id alone", () => {
    // Three replacements: changeSection, the soft-sync refresh loop, the admin
    // load. Each one has to go through the reconciling merge.
    const calls = app.match(/mergeSectionKeepingLocal\(/g) || [];
    expect(calls.length).toBeGreaterThanOrEqual(4); // definition + three call sites
    // The raw merge is only reached through the reconciling one.
    const rawCalls = (app.match(/mergeSectionEntries\(/g) || []).length;
    expect(rawCalls).toBeLessThanOrEqual(3); // definition + boot ctx + the wrapper
  });
});
