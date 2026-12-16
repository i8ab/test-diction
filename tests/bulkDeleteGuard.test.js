import { describe, it, expect } from "vitest";
import { bulkDeleteEmptiesCollection } from "../lib/bulkDeleteGuard.js";

describe("a bulk delete cannot empty the dictionary", () => {
  it("refuses a diff-computed delete of every row", () => {
    expect(bulkDeleteEmptiesCollection({ totalRows: 216, removableRows: 216, allowEmpty: false })).toBe(true);
    expect(bulkDeleteEmptiesCollection({ totalRows: 216, removableRows: 216, allowEmpty: undefined })).toBe(true);
  });
  it("allows it when the delete-all confirmation sets the flag", () => {
    expect(bulkDeleteEmptiesCollection({ totalRows: 216, removableRows: 216, allowEmpty: true })).toBe(false);
  });
  it("allows deleting part of the dictionary", () => {
    expect(bulkDeleteEmptiesCollection({ totalRows: 216, removableRows: 98, allowEmpty: false })).toBe(false);
  });
  it("does nothing when there is nothing to delete", () => {
    expect(bulkDeleteEmptiesCollection({ totalRows: 0, removableRows: 0, allowEmpty: false })).toBe(false);
  });
});
