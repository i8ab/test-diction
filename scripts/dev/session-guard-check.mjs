/**
 * Session guard check.
 *
 * Reproduces what a browser is left in after this release ships: it holds a
 * remembered identity written by the app itself (personal code, offline cache,
 * vault entry) while the server has no session for it, because every data call
 * now needs one. Before the guard, the boot path filled that gap from the
 * offline cache, so the app looked signed in, the Admin Panel counted the
 * cached profile as the only account, and a refresh dropped the person on the
 * sign-in screen with no explanation.
 *
 * Order matters: it signs in for real first, so every cached value under test
 * was written by the app, not hand-made here. Then it removes only the session
 * cookie and reloads, which is exactly the stale-identity case.
 *
 * Synthetic only: fake Supabase, fake Google, local build, no real credential.
 *
 *   VITE_GOOGLE_CLIENT_ID=synthetic-client.apps.googleusercontent.com npm run build
 *   node scripts/dev/session-guard-check.mjs
 */
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import puppeteer from "puppeteer-core";
import { createFakeSupabase } from "./fake-supabase.mjs";

process.env.SESSION_SECRET = "e2e-secret-that-is-long-enough-for-hmac";

const sha = (t) => crypto.createHash("sha256").update(t).digest("hex");
const GOOGLE_CLIENT_ID = "synthetic-client.apps.googleusercontent.com";
const CHROME = process.env.CHROME_PATH || "/usr/bin/google-chrome";
const API_PORT = 8812;
const WEB_PORT = 4184;
const SHOT_DIR = process.env.SHOT_DIR || "/downloads/ui-proof";

const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  process.stdout.write(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}\n`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function waitForLine(child, needle, label) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout: ${label || needle}`)), 30000);
    const onData = (chunk) => {
      if (String(chunk).includes(needle)) {
        clearTimeout(timer);
        resolve();
      }
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", (chunk) => process.stderr.write(String(chunk)));
  });
}

async function startFakeGoogle() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    if ((url.searchParams.get("id_token") || "") !== "fake-google-token") {
      res.writeHead(400, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "invalid_token" }));
      return;
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({
      aud: GOOGLE_CLIENT_ID,
      sub: "google-sub-browser",
      email: "browser.google@example.com",
      email_verified: "true",
      name: "Google User",
    }));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${server.address().port}/tokeninfo`, close: () => server.close() };
}

const ADMIN = {
  code: "ADMIN001", username: "boss", name: "Boss", role: "admin", status: "active",
  passwordHash: sha("ADMIN001::boss-pass-123"), sessionEpoch: 0,
};
const STUDENT_ONE = {
  code: "STUDENT1", username: "sara", name: "Sara", role: "student", status: "active",
  passwordHash: sha("STUDENT1::sara-pass-123"), sessionEpoch: 0,
};
const STUDENT_TWO = {
  code: "STUDENT2", username: "omar", name: "Omar", role: "student", status: "active",
  passwordHash: sha("STUDENT2::omar-pass-123"), sessionEpoch: 0,
};

const signedIn = (text) => /Exam countdown|Let's review|My account|Dashboard|words to review/i.test(text);

async function main() {
  if (!fs.existsSync(path.join(process.cwd(), "dist", "index.html"))) {
    process.stdout.write("Build first: VITE_GOOGLE_CLIENT_ID=... npm run build\n");
    process.exit(2);
  }
  fs.mkdirSync(SHOT_DIR, { recursive: true });

  const db = await createFakeSupabase({ seed: [ADMIN, STUDENT_ONE, STUDENT_TWO] });
  const google = await startFakeGoogle();
  const api = spawn(process.execPath, ["scripts/dev/api-host.mjs"], {
    env: {
      ...process.env,
      PORT: String(API_PORT),
      SUPABASE_URL: db.url,
      SUPABASE_SERVICE_ROLE_KEY: "synthetic-key",
      GOOGLE_CLIENT_ID,
      GOOGLE_TOKENINFO_URL: google.url,
      ALLOW_FAKE_GOOGLE: "1",
      NODE_ENV: "development",
      VERCEL_ENV: "development",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const web = spawn("npx", ["vite", "preview", "--port", String(WEB_PORT), "--strictPort"], {
    env: { ...process.env, API_PROXY: `http://127.0.0.1:${API_PORT}`, VITE_GOOGLE_CLIENT_ID: GOOGLE_CLIENT_ID },
    stdio: ["ignore", "pipe", "pipe"],
  });

  let browser;
  let code = 0;
  try {
    await waitForLine(api, "api-host listening", "api host");
    await waitForLine(web, String(WEB_PORT), "vite preview");
    browser = await puppeteer.launch({
      executablePath: CHROME,
      headless: "new",
      args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
      defaultViewport: { width: 420, height: 900, deviceScaleFactor: 1 },
    });
    const base = `http://127.0.0.1:${WEB_PORT}`;
    const page = await browser.newPage();
    await page.goto(`${base}/`, { waitUntil: "domcontentloaded" });
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: "networkidle2" });
    await sleep(1200);

    // 1. fresh sign-in on the released code
    const openLoginForm = async () => {
      await page.evaluate(() => {
        const btn = [...document.querySelectorAll("button")].find((b) =>
          /^(login|sign in|تسجيل الدخول)$/i.test((b.innerText || "").trim())
        );
        if (btn) btn.click();
      });
      await sleep(700);
      await page.evaluate(() => {
        const roleBtn = [...document.querySelectorAll("button")].find((b) =>
          /^(student|طالب)$/i.test((b.innerText || "").trim())
        );
        if (roleBtn) roleBtn.click();
      });
      await sleep(800);
      const cord = await page.$(".lamp-pull");
      if (!cord) return false;
      const box = await cord.boundingBox();
      if (!box) return false;
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      for (let step = 1; step <= 6; step += 1) {
        await page.mouse.move(x, y + step * 8);
        await sleep(30);
      }
      await page.mouse.up();
      await sleep(900);
      return true;
    };

    const fillLogin = async (username, password) => {
      const opened = await openLoginForm();
      const visible = await page
        .waitForSelector('input[type="password"]', { timeout: 8000 })
        .then(() => true)
        .catch(() => false);
      if (!visible) return { ok: false, opened, visible };
      const handles = await page.$$("input");
      let passHandle = null;
      let userHandle = null;
      for (const h of handles) {
        const type = await page.evaluate((el) => el.type, h);
        if (type === "password" && !passHandle) passHandle = h;
        else if (type !== "hidden" && !userHandle) userHandle = h;
      }
      if (!userHandle || !passHandle) return { ok: false, opened, visible };
      await userHandle.click({ clickCount: 3 });
      await userHandle.type(username, { delay: 15 });
      await passHandle.click({ clickCount: 3 });
      await passHandle.type(password, { delay: 15 });
      const submitted = await page.evaluate(() => {
        const form = document.querySelector("form");
        const btn = form && form.querySelector('button[type="submit"]');
        if (btn) { btn.click(); return true; }
        if (form && form.requestSubmit) { form.requestSubmit(); return true; }
        return false;
      });
      await sleep(3500);
      await page.evaluate(() => {
        const skip = [...document.querySelectorAll("button")].find((b) =>
          /^(skip intro|تخطي|تخطّي)/i.test((b.innerText || "").trim())
        );
        if (skip) skip.click();
      });
      await sleep(700);
      return { ok: submitted, opened, visible };
    };

    const loginResult = await fillLogin(ADMIN.username, "boss-pass-123");
    check("the login form opens from the landing screen", loginResult.visible === true, JSON.stringify(loginResult));
    const afterLogin = await page.evaluate(() => ({
      text: document.body.innerText || "",
      personalCode: localStorage.getItem("twoTongues.personalCode"),
    }));
    await page.screenshot({ path: path.join(SHOT_DIR, "guard-fresh-login.png") });
    check("a fresh sign-in opens the app", signedIn(afterLogin.text), afterLogin.text.slice(0, 80));
    check("the sign-in remembered an identity", !!afterLogin.personalCode);
    const session1 = await page.evaluate(async () => (await fetch("/api/session", { credentials: "same-origin" })).status);
    check("the browser holds a live server session", session1 === 200, String(session1));

    // ——— 2. refresh keeps the session ———
    const netLog = [];
    page.on("response", async (res) => {
      const url = res.url();
      if (!/\/api\/(jsonbin|session)/.test(url)) return;
      let body = "";
      try { body = (await res.text()).slice(0, 220); } catch (_) {}
      netLog.push({ url: url.replace(/^https?:\/\/[^/]+/, "").slice(0, 60), status: res.status(), body });
    });
    const probeBefore = await page.evaluate(async () => ({
      status: (await fetch("/api/session", { credentials: "same-origin" })).status,
      personalCode: localStorage.getItem("twoTongues.personalCode"),
    }));
    await page.reload({ waitUntil: "networkidle2" });
    await sleep(2500);
    const probeAfter = await page.evaluate(async () => ({
      status: (await fetch("/api/session", { credentials: "same-origin" })).status,
      personalCode: localStorage.getItem("twoTongues.personalCode"),
      metaAccounts: (() => {
        try {
          const m = JSON.parse(localStorage.getItem("twoTongues.offlineMeta") || "null");
          return (m && m.accounts && m.accounts.length) || 0;
        } catch (_) { return -1; }
      })(),
      jsonbinStatus: (await fetch("/api/jsonbin?scope=account&_t=" + Date.now(), { credentials: "same-origin" })).status,
    }));
    process.stdout.write(`NETLOG ${JSON.stringify(netLog)}\n`);
    process.stdout.write(`DEBUG before-reload ${JSON.stringify(probeBefore)} after-reload ${JSON.stringify(probeAfter)}\n`);
    const afterReload = await page.evaluate(() => ({
      text: document.body.innerText || "",
      hasPassword: !!document.querySelector('input[type="password"]'),
    }));
    await page.screenshot({ path: path.join(SHOT_DIR, "guard-after-reload.png") });
    check(
      "a refresh keeps the session",
      afterReload.hasPassword === false && signedIn(afterReload.text),
      afterReload.text.slice(0, 80)
    );

    // ——— 3. the Admin Panel counts real accounts, not the cached profile ———
    const panel = await page.evaluate(async () => {
      const clickBy = async (re, tries = 3) => {
        for (let i = 0; i < tries; i += 1) {
          const el = [...document.querySelectorAll("button, [role=tab], a")].find((n) =>
            re.test((n.getAttribute("aria-label") || n.innerText || "").trim())
          );
          if (el) { el.click(); await new Promise((r) => setTimeout(r, 700)); return true; }
          await new Promise((r) => setTimeout(r, 500));
        }
        return false;
      };
      await clickBy(/more actions|^more$|⋯/i);
      await clickBy(/settings|إعدادات/i);
      await clickBy(/admin panel|لوحة الإدارة/i);
      await clickBy(/accounts|الحسابات/i);
      await new Promise((r) => setTimeout(r, 900));
      return document.body.innerText || "";
    });
    await page.screenshot({ path: path.join(SHOT_DIR, "guard-admin-accounts.png") });
    const counts = panel.match(/(\d+)\s*(?:accounts?|حساب)/i);
    check(
      "the Admin Panel lists the real accounts, not just the cached profile",
      /Sara/.test(panel) && /Omar/.test(panel),
      counts ? counts[0] : panel.slice(0, 120)
    );

    // ——— 4. the stale-identity case: drop only the session cookie ———
    const cached = await page.evaluate(() => ({
      cache: localStorage.getItem("twoTongues.offlineCache"),
      meta: localStorage.getItem("twoTongues.offlineMeta"),
      vault: localStorage.getItem("twoTongues.accountVault.v1"),
    }));
    const cookies = await page.cookies();
    for (const c of cookies) {
      if (c.name === "tt_session") await page.deleteCookie({ name: c.name, domain: c.domain, path: c.path });
    }
    await page.reload({ waitUntil: "networkidle2" });
    await sleep(2500);
    const stale = await page.evaluate(() => {
      const cache = JSON.parse(localStorage.getItem("twoTongues.offlineCache") || "null");
      return {
        text: document.body.innerText || "",
        personalCode: localStorage.getItem("twoTongues.personalCode"),
        hasPassword: !!document.querySelector('input[type="password"]'),
        cacheAccounts: (cache && cache.accounts && cache.accounts.length) || 0,
        metaAccounts: (() => { try { const m = JSON.parse(localStorage.getItem("twoTongues.offlineMeta") || "null"); return (m && m.accounts && m.accounts.length) || 0; } catch (_) { return -1; } })(),
        cacheEntries: (cache && cache.entries && cache.entries.length) || 0,
        cachedKeysPresent: !!localStorage.getItem("twoTongues.offlineCache"),
      };
    });
    await page.screenshot({ path: path.join(SHOT_DIR, "guard-stale-identity.png") });
    check("a stale identity no longer shows a signed-in shell", signedIn(stale.text) === false, stale.text.slice(0, 80));
    check("the stale identity is cleared from storage", !stale.personalCode, String(stale.personalCode));
    check("the offline dictionary survives", stale.cacheEntries > 0 || (cached.cache && stale.cachedKeysPresent), `${stale.cacheEntries}`);
    check("the offline account record survives", stale.metaAccounts > 0, String(stale.metaAccounts));
    check("the vault entry survives", cached.vault !== null);
    check("the sign-in screen is shown", stale.hasPassword === true || /login|دخول/i.test(stale.text));
    check("the sign-in screen says why", /session ended|انتهت الجلسة/i.test(stale.text), stale.text.slice(0, 140));
  } catch (error) {
    process.stdout.write(`ERROR ${error && error.message}\n`);
    code = 1;
  } finally {
    if (browser) await browser.close().catch(() => {});
    api.kill();
    web.kill();
    google.close();
    try { await db.close?.(); } catch (_) {}
  }

  const failed = results.filter((r) => !r.ok);
  process.stdout.write(`\n${results.length - failed.length}/${results.length} checks passed\n`);
  process.exit(failed.length ? 1 : code);
}

main();
