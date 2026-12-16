#!/usr/bin/env node
/**
 * Startup smoke check.
 *
 * Loads the built bundle in a headless browser, signed out, and fails if the
 * app throws before it renders anything. Unit tests cannot see this: a
 * temporal-dead-zone error at module initialisation, a bad import order or a
 * circular dependency all build fine, pass every test, and leave a blank or
 * "Something went wrong" screen in production. That is exactly what shipped on
 * 17 Dec 2026 and took the live app down until it was reverted.
 *
 * No session and no network: it serves dist/ itself, so it works offline.
 *
 *   node scripts/dev/boot-smoke.mjs            (builds first unless --no-build)
 */
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DIST = path.join(ROOT, "dist");
const CHROME = process.env.CHROME_BIN || "google-chrome";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

function run(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { stdio: "inherit", ...opts });
    child.on("close", (code) => resolve(code ?? 1));
    child.on("error", () => resolve(1));
  });
}

function serveDist() {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://localhost");
      let file = path.join(DIST, decodeURIComponent(url.pathname));
      if (!file.startsWith(DIST)) {
        res.writeHead(403).end();
        return;
      }
      try {
        const s = await stat(file);
        if (s.isDirectory()) file = path.join(file, "index.html");
      } catch {
        file = path.join(DIST, "index.html"); // SPA fallback
      }
      const body = await readFile(file);
      res.writeHead(200, { "content-type": MIME[path.extname(file)] || "application/octet-stream" });
      res.end(body);
    } catch (e) {
      res.writeHead(500).end(String(e));
    }
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port }));
  });
}

function dumpDom(url) {
  return new Promise((resolve) => {
    const args = [
      "--headless=new",
      "--no-sandbox",
      "--disable-gpu",
      "--virtual-time-budget=12000",
      "--dump-dom",
      url,
    ];
    const child = spawn(CHROME, args, { stdio: ["ignore", "pipe", "ignore"] });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.on("close", () => resolve(out));
    child.on("error", () => resolve(""));
  });
}

const visibleText = (html) =>
  html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const FAILURES = [
  { test: /Something went wrong/i, why: "the app's error boundary rendered" },
  { test: /Cannot access .* before initialization/i, why: "a value was used before it was initialised" },
  { test: /is not a function|undefined is not an object/i, why: "a runtime type error at startup" },
];

async function main() {
  const urlArg = process.argv.find((a) => a.startsWith("--url="));
  if (urlArg) {
    // Check a deployed URL instead of dist/: same assertions, no build.
    const url = urlArg.slice("--url=".length);
    const html = await dumpDom(url);
    if (!html || html.length < 200) {
      console.error("boot-smoke: FAIL — the browser returned no document");
      process.exit(1);
    }
    const text = visibleText(html);
    for (const f of FAILURES) {
      const m = text.match(f.test);
      if (m) {
        console.error(`boot-smoke: FAIL (${url}) — ${f.why}: "${m[0]}"`);
        process.exit(1);
      }
    }
    const rootMatch = html.match(/<div id="root"[^>]*>([\s\S]*?)<\/div>\s*<script/i) || html.match(/<div id="root"[^>]*>([\s\S]*)/i);
    const rootContent = rootMatch ? rootMatch[1].replace(/\s+/g, "") : "";
    if (rootContent.length < 20) {
      console.error(`boot-smoke: FAIL (${url}) — the app root is empty`);
      process.exit(1);
    }
    console.log(`boot-smoke: PASS (${url}) — rendered ${text.length} characters of app, no startup error`);
    return;
  }
  const noBuild = process.argv.includes("--no-build");
  if (!noBuild) {
    const code = await run("npm", ["run", "build"], { cwd: ROOT });
    if (code !== 0) {
      console.error("boot-smoke: build failed");
      process.exit(1);
    }
  }
  if (!existsSync(path.join(DIST, "index.html"))) {
    console.error("boot-smoke: no dist/index.html — build first");
    process.exit(1);
  }

  const { server, port } = await serveDist();
  const url = `http://127.0.0.1:${port}/`;
  const html = await dumpDom(url);
  server.close();

  if (!html || html.length < 200) {
    console.error("boot-smoke: FAIL — the browser returned no document (the bundle did not run at all)");
    process.exit(1);
  }

  const text = visibleText(html);
  for (const f of FAILURES) {
    const m = text.match(f.test);
    if (m) {
      console.error(`boot-smoke: FAIL — ${f.why}: "${m[0]}"`);
      process.exit(1);
    }
  }

  const rootMatch = html.match(/<div id="root"[^>]*>([\s\S]*?)<\/div>\s*<script/i) || html.match(/<div id="root"[^>]*>([\s\S]*)/i);
  const rootContent = rootMatch ? rootMatch[1].replace(/\s+/g, "") : "";
  if (rootContent.length < 20) {
    console.error("boot-smoke: FAIL — the app root is empty; nothing rendered");
    process.exit(1);
  }

  console.log(`boot-smoke: PASS — rendered ${text.length} characters of app, no startup error`);
}

main().catch((e) => {
  console.error("boot-smoke: crashed", e);
  process.exit(1);
});
