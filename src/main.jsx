// The page's boot watchdog reads this. It is set the moment this file runs, so
// the watchdog can tell "the build never loaded" (a stale chunk: reload) from
// "the build is loading, it is just slow on this device" (leave it alone).
try {
  window.__bacaloriaEntryStarted = Date.now();
} catch (_) {}

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import DictionaryApp from "./App.jsx";
import ErrorBoundary from "./components/layout/ErrorBoundary.jsx";
import { installChunkReloadGuard } from "./lib/utils/chunkReload.js";

/* Design system — tokens → base → components → overrides → modals → index.css LAST
   index.css is the final authority (legacy + contrast/visibility fixes). */
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/components/entry-cards.css";
import "./styles/components/buttons.css";
import "./styles/overrides.css";
import "./styles/components/modals.css";
import "./index.css"; /* LAST — wins over overrides for text/icon/number visibility */


// The Arabic face (Amiri) is no longer preloaded on an English UI, so the first
// Arabic paint — the gloss under a headword — could land in a fallback face and
// look detached until the swap. Ask for it as soon as the app boots: it still
// does not block the first render, but it is in place before a card paints.
(function warmArabicFace() {
  if (typeof document === "undefined" || !document.fonts || !document.fonts.load) return;
  try {
    document.fonts.load("400 16px Amiri").catch(() => {});
    document.fonts.load("700 16px Amiri").catch(() => {});
  } catch (_) {}
})();

// Keep focused inputs visible above the mobile keyboard
(function setupKeyboardInset() {
  if (typeof window === "undefined" || !window.visualViewport) return;
  const vv = window.visualViewport;
  function update() {
    const inset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    document.documentElement.style.setProperty("--kb-inset", inset + "px");
  }
  vv.addEventListener("resize", update);
  vv.addEventListener("scroll", update);
  update();
  document.addEventListener("focusin", (e) => {
    const t = e.target;
    if (!t || !/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
    setTimeout(() => {
      try { t.scrollIntoView({ block: "center", behavior: "smooth" }); } catch (_) { t.scrollIntoView(true); }
    }, 280);
  });
})();

// A deploy replaces the build under an open tab; reload once instead of
// leaving a panel stuck on its loading line.
installChunkReloadGuard();

const rootEl = document.getElementById("root");
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <ErrorBoundary>
        <main id="app-main" aria-label="Bacaloria Community">
          <DictionaryApp />
        </main>
      </ErrorBoundary>
    </StrictMode>
  );
}
