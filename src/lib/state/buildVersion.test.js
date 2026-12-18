import { describe, it, expect } from "vitest";
import { bundleFromHtml, isStaleBuild } from "./buildVersion";

describe("the build this page runs", () => {
  it("reads the bundle name out of the served page", () => {
    const html = '<html><head><script type="module" crossorigin src="/assets/index-DIrq_d4g.js"></script></head></html>';
    expect(bundleFromHtml(html)).toBe("index-DIrq_d4g.js");
  });

  it("finds nothing rather than guessing when the page has no bundle", () => {
    expect(bundleFromHtml("<html></html>")).toBe("");
    expect(bundleFromHtml("")).toBe("");
  });

  it("is stale only when both names are known and they differ", () => {
    expect(isStaleBuild("index-a.js", "index-b.js")).toBe(true);
    expect(isStaleBuild("index-a.js", "index-a.js")).toBe(false);
    expect(isStaleBuild("index-a.js", "")).toBe(false);
    expect(isStaleBuild("", "index-b.js")).toBe(false);
  });
});
