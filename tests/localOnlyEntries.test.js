import { describe, it, expect } from "vitest";
import { localOnlyRows } from "../src/lib/state/localOnlyEntries.js";

/**
 * A load with an empty server answer used to drop the device's own words and
 * then overwrite the cache with the empty list. These are the rows that have to
 * be queued as inserts instead.
 */

const word = (id, section = "en-ar") => ({ id, word: id, section });

describe("words the server did not return", () => {
  it("returns all three when the server holds none", () => {
    const local = [word("a"), word("b"), word("c")];
    expect(localOnlyRows(local, [], "en-ar").map((e) => e.id)).toEqual(["a", "b", "c"]);
  });

  it("returns only the rows the server is missing", () => {
    const local = [word("a"), word("b"), word("c")];
    const server = [word("a"), word("c")];
    expect(localOnlyRows(local, server, "en-ar").map((e) => e.id)).toEqual(["b"]);
  });

  it("returns nothing when the server already has them", () => {
    const local = [word("a"), word("b")];
    expect(localOnlyRows(local, [word("a"), word("b")], "en-ar")).toEqual([]);
  });

  it("ignores rows from another section", () => {
    const local = [word("a"), word("z", "ar-ar")];
    expect(localOnlyRows(local, [], "en-ar").map((e) => e.id)).toEqual(["a"]);
  });

  it("ignores rows without an id and duplicates", () => {
    const local = [word("a"), word("a"), { word: "no-id" }, null];
    expect(localOnlyRows(local, [], "en-ar").map((e) => e.id)).toEqual(["a"]);
  });
});
