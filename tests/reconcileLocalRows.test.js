import { describe, it, expect } from "vitest";
import { reconcileLocalRows, localOnlyRows, rowIdentity } from "../src/lib/state/localOnlyEntries.js";

/**
 * What a restore leaves behind: the same word on the device under an old id and
 * on the server under a new one. Keeping the device's copy showed the word
 * twice, and deleting it deleted an id the server never had, so the server's
 * copy came straight back and the delete looked broken.
 */

const server = [
  { id: "s1", word: "lantern", meaning: "فانوس", section: "en-ar" },
  { id: "s2", word: "harbour", meaning: "ميناء", section: "en-ar" },
];

describe("reconcileLocalRows", () => {
  it("adopts the server's row when word, meaning and section all match", () => {
    const device = [{ id: "old1", word: "Lantern", meaning: "فانوس", section: "en-ar" }];
    const { adopted, localOnly } = reconcileLocalRows(device, server, "en-ar");
    expect(adopted.map((e) => e.id)).toEqual(["old1"]);
    expect(localOnly).toEqual([]);
  });

  it("keeps a device row whose meaning differs: that is a different entry", () => {
    const device = [{ id: "old2", word: "lantern", meaning: "قنديل", section: "en-ar" }];
    const { adopted, localOnly } = reconcileLocalRows(device, server, "en-ar");
    expect(adopted).toEqual([]);
    expect(localOnly.map((e) => e.id)).toEqual(["old2"]);
  });

  it("keeps a device row the server does not have at all", () => {
    const device = [{ id: "old3", word: "compass", meaning: "بوصلة", section: "en-ar" }];
    const { localOnly } = reconcileLocalRows(device, server, "en-ar");
    expect(localOnly.map((e) => e.id)).toEqual(["old3"]);
  });

  it("ignores rows from another section, which this load did not fetch", () => {
    const device = [{ id: "old4", word: "lantern", meaning: "فانوس", section: "ar-ar" }];
    const { adopted, localOnly } = reconcileLocalRows(device, server, "en-ar");
    expect(adopted).toEqual([]);
    expect(localOnly).toEqual([]);
  });

  it("leaves a row the server already has by id alone", () => {
    const device = [{ id: "s1", word: "lantern", meaning: "فانوس", section: "en-ar" }];
    const { adopted, localOnly } = reconcileLocalRows(device, server, "en-ar");
    expect(adopted).toEqual([]);
    expect(localOnly).toEqual([]);
  });

  it("still reports a device-only row through localOnlyRows", () => {
    const device = [
      { id: "old1", word: "lantern", meaning: "فانوس", section: "en-ar" },
      { id: "old3", word: "compass", meaning: "بوصلة", section: "en-ar" },
    ];
    expect(localOnlyRows(device, server, "en-ar").map((e) => e.id)).toEqual(["old3"]);
  });

  it("compares words case-insensitively and trims the meaning", () => {
    expect(rowIdentity({ word: " Lantern ", meaning: " فانوس ", section: "en-ar" })).toBe(
      rowIdentity({ word: "lantern", meaning: "فانوس", section: "en-ar" })
    );
  });
});
