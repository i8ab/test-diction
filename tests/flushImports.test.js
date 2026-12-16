import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * `export { x } from "./y"` re-exports x but does NOT create a local binding,
 * so a module that also calls x() throws a ReferenceError at runtime. That is
 * how studied toggles stopped saving after the delta-progress change: the
 * flush called progressPatchFromAccount() that it only re-exported. The build
 * and the unit tests were both green, so this check is the guard.
 */

const source = readFileSync(
  fileURLToPath(new URL("../src/lib/state/cloudFlush.js", import.meta.url)),
  "utf8"
);

const calledNames = [...source.matchAll(/\b([a-zA-Z_$][\w$]*)\s*\(/g)].map((m) => m[1]);

describe("cloudFlush bindings", () => {
  it("imports progressPatchFromAccount before calling it", () => {
    const importBlock = source.slice(0, source.indexOf('from "./progressPatch"'));
    expect(importBlock).toContain("progressPatchFromAccount");
  });

  it("does not call a name it only re-exports", () => {
    const reexported = [...source.matchAll(/export \{([^}]+)\}\s*(?:from\s*"[^"]+")?/g)]
      .flatMap((m) => m[1].split(",").map((s) => s.trim()))
      .filter(Boolean);
    const calledOnlyViaReexport = reexported.filter((name) => {
      const importLine = new RegExp(`import[^;]*\\b${name}\\b[^;]*;`, "s");
      return calledNames.includes(name) && !importLine.test(source);
    });
    expect(calledOnlyViaReexport).toEqual([]);
  });
});
