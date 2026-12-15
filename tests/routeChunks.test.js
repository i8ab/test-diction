/**
 * Route-chunk guards.
 *
 * Two things keep the signed-in first paint small, and both are easy to undo by
 * accident, so they are checked here:
 *
 *  1. The header panels (settings / appearance / notifications / admin banner)
 *     must stay dynamic imports. If one goes back to a static import in
 *     HeaderMenu, it silently returns to the MainView chunk that every
 *     signed-in load downloads, which is what this work removed.
 *  2. The post-build preload hint must point at the built chunk URLs for the
 *     branch the visitor will see, stay a single script tag, and do nothing at
 *     all when the chunk graph is missing.
 *
 * Synthetic data only: a hand-written manifest, no build required.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  collectChunkFiles,
  findChunkKey,
  injectRouteChunkPreload,
} from "../scripts/preload-route-chunk.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(ROOT, p), "utf8");

const MANIFEST = {
  "index.html": { file: "index.html", isEntry: true, imports: ["_index-abc.js"] },
  "_index-abc.js": { file: "assets/index-abc.js", imports: ["index.html", "_vendor-react-x.js"] },
  "_vendor-react-x.js": { file: "assets/vendor-react-x.js", imports: ["index.html"] },
  "_Icons-ghi.js": { file: "assets/Icons-ghi.js", imports: ["index.html", "_vendor-react-x.js"] },
  "_MainView-def.js": {
    file: "assets/MainView-def.js",
    isDynamicEntry: true,
    imports: ["index.html", "_vendor-react-x.js", "_Icons-ghi.js"],
  },
  "src/components/auth/AuthScreens.jsx": {
    file: "assets/AuthScreens-jkl.js",
    isDynamicEntry: true,
    imports: ["index.html", "_vendor-react-x.js"],
  },
};

describe("first-screen preload hint", () => {
  it("finds both branch chunks by their emitted file name", () => {
    expect(findChunkKey(MANIFEST, "MainView")).toBe("_MainView-def.js");
    expect(findChunkKey(MANIFEST, "AuthScreens")).toBe("src/components/auth/AuthScreens.jsx");
    expect(findChunkKey(MANIFEST, "Nope")).toBeNull();
  });

  it("collects the chunk plus its static imports, never the HTML entry", () => {
    const files = collectChunkFiles(MANIFEST, findChunkKey(MANIFEST, "MainView"));
    expect(files).toEqual([
      "assets/MainView-def.js",
      "assets/vendor-react-x.js",
      "assets/Icons-ghi.js",
    ]);
  });

  it("injects one script with absolute asset URLs for both branches", () => {
    const { html, injected } = injectRouteChunkPreload("<head>\n</head>", {
      signedIn: ["assets/MainView-def.js"],
      signedOut: ["assets/AuthScreens-jkl.js"],
    });
    expect(injected).toBe(true);
    expect(html.match(/data-route-chunk-preload/g)).toHaveLength(1);
    expect(html).toContain('"/assets/MainView-def.js"');
    expect(html).toContain('"/assets/AuthScreens-jkl.js"');
    // no doubled /assets/assets/ path
    expect(html).not.toContain("/assets/assets/");
    // the choice is the same flag App.jsx boots from
    expect(html).toContain("twoTongues.personalCode");
    // and it must sit in <head>, before the module script is parsed
    expect(html.indexOf("data-route-chunk-preload")).toBeLessThan(html.indexOf("</head>"));
  });

  it("replaces instead of stacking when a build runs twice", () => {
    const first = injectRouteChunkPreload("<head>\n</head>", {
      signedIn: ["assets/MainView-old.js"],
      signedOut: ["assets/AuthScreens-old.js"],
    }).html;
    const second = injectRouteChunkPreload(first, {
      signedIn: ["assets/MainView-new.js"],
      signedOut: ["assets/AuthScreens-new.js"],
    }).html;
    expect(second.match(/data-route-chunk-preload/g)).toHaveLength(1);
    expect(second).toContain("MainView-new.js");
    expect(second).not.toContain("MainView-old.js");
  });

  it("leaves the HTML untouched when a branch chunk is missing", () => {
    const html = "<head>\n</head>";
    expect(injectRouteChunkPreload(html, { signedIn: [], signedOut: ["assets/AuthScreens-jkl.js"] })).toEqual({
      html,
      injected: false,
    });
    expect(injectRouteChunkPreload("<html></html>", {
      signedIn: ["assets/MainView-def.js"],
      signedOut: ["assets/AuthScreens-jkl.js"],
    }).injected).toBe(false);
  });
});

describe("header panels stay out of the MainView chunk", () => {
  const PANELS = ["SettingsModal", "AppearanceModal", "NotificationsModal", "SiteBannerAdminModal"];

  it("HeaderMenu imports them from lazyModals, not as static modules", () => {
    const src = read("src/components/layout/HeaderMenu.jsx");
    for (const panel of PANELS) {
      expect(src).not.toMatch(new RegExp(`import\\s+${panel}\\s+from`));
      expect(src).toMatch(new RegExp(`\\b${panel},`));
    }
  });

  it("every panel is a lazy export with a preload entry", () => {
    const src = read("src/components/modals/lazyModals.js");
    for (const panel of PANELS) {
      expect(src).toMatch(new RegExp(`export const ${panel} = safeLazy\\(\\(\\) => import\\("\\.\\./layout/${panel}"\\)\\)`));
    }
    expect(src).toMatch(/export function preloadSettingsModal\(/);
    expect(src).toMatch(/export function preloadSiteBannerAdminModal\(/);
  });

  it("mounts each panel only once it is open, inside a Suspense boundary", () => {
    const src = read("src/components/layout/HeaderMenu.jsx");
    expect(src).toMatch(/\{settingsOpen && \(\s*<Suspense/);
    expect(src).toMatch(/\{notifOpen && \(\s*<Suspense/);
    expect(src).toMatch(/\{bannerOpen && \(\s*<Suspense/);
    expect(src).toMatch(/\{appearanceModalOpen && \(\s*<Suspense/);
  });
});
