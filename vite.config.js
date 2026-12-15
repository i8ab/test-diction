import fs from "node:fs";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

/**
 * Vite build tuned for Bacaloria Community PWA.
 * Goals: small initial JS, stable hashed assets, clean code-splitting so
 * heavy features (auth, study tools, transformers) never block first paint.
 */

/**
 * Give every build its own service worker cache name.
 *
 * The worker prunes any `bacaloria-*` bucket that is not the current one, so a
 * unique name per build is what makes that pruning work: without it the same
 * bucket is reused forever and each deploy's hashed chunks pile up inside it.
 */
function swBuildId() {
  return {
    name: "sw-build-id",
    apply: "build",
    closeBundle() {
      try {
        const file = "dist/sw.js";
        if (!fs.existsSync(file)) return;
        const id = Date.now().toString(36);
        const src = fs.readFileSync(file, "utf8").split("__BUILD_ID__").join(id);
        fs.writeFileSync(file, src);
      } catch (_) {}
    },
  };
}

export default defineConfig({
  plugins: [react(), swBuildId()],
  build: {
    target: "es2020",
    // Chunk graph for the post-build first-screen preload hint
    // (scripts/preload-route-chunk.mjs reads it, then removes it from dist).
    manifest: true,
    cssCodeSplit: true,
    sourcemap: false,
    minify: "esbuild",
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        // Stable, readable chunk names help caching and debugging.
        manualChunks(id) {
          if (!id.includes("node_modules")) return;
          // Keep React in its own long-lived chunk (rarely changes).
          if (id.includes("react-dom") || id.includes("/react/") || id.includes("\\react\\")) {
            return "vendor-react";
          }
          // Transformers / ONNX are multi-MB — isolate so the main app never pays the cost.
          if (
            id.includes("@huggingface") ||
            id.includes("onnxruntime") ||
            id.includes("transformers")
          ) {
            return "vendor-ml";
          }
          // Everything else from node_modules.
          return "vendor";
        },
      },
    },
  },
  server: {
    port: 5173,
    strictPort: false,
  },
  preview: {
    port: 4173,
    // Local end-to-end runs point the built client at the synthetic API host.
    // Set API_PROXY=http://127.0.0.1:8799 to use it; unset for a plain preview.
    proxy: process.env.API_PROXY
      // changeOrigin is off on purpose: the API checks that Origin and Host
      // agree, so rewriting Host would look like a cross-site request.
      ? { "/api": { target: process.env.API_PROXY, changeOrigin: false } }
      : undefined,
  },
  // Ensure public/sw.js is copied as-is (not hashed) so registration stays /sw.js
  publicDir: "public",
});
