/**
 * Browser milestone: drive the built client against the synthetic stack.
 *
 * Starts the fake Supabase, the API host, a fake Google token endpoint and
 * `vite preview` of the real build, then walks the flows with a headless
 * Chrome and saves screenshots.
 *
 *   VITE_GOOGLE_CLIENT_ID=$GOOGLE_CLIENT_ID npm run build
 *   node scripts/dev/browser-e2e.mjs
 *
 * Everything is local: no real database, no Google project, no deployment.
 *
 * The Google client id is inlined into the client at BUILD time (Vite replaces
 * import.meta.env.*), so the build must carry it; passing it to `vite preview`
 * below does nothing. One constant here feeds the build check, the API host and
 * the fake verifier, because the fake verifier must answer with the same `aud`
 * the API compares against.
 */
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";
import { createFakeSupabase } from "./fake-supabase.mjs";

process.env.SESSION_SECRET = "e2e-secret-that-is-long-enough-for-hmac";

const sha = (t) => crypto.createHash("sha256").update(t).digest("hex");
const GOOGLE_CLIENT_ID = "synthetic-client.apps.googleusercontent.com";
const OUT_DIR = process.env.SHOT_DIR || "/downloads/ui-proof";
const CHROME = process.env.CHROME_PATH || "/usr/bin/google-chrome";
const API_PORT = 8799;
const WEB_PORT = 4173;

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok });
  process.stdout.write(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}\n`);
}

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

/** Fake Google verifier: answers tokeninfo for the credential "fake-google-token". */
async function startFakeGoogle() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    const token = url.searchParams.get("id_token") || "";
    const body =
      token === "fake-google-token"
        ? {
            aud: GOOGLE_CLIENT_ID,
            sub: "google-sub-browser",
            email: "browser.google@example.com",
            email_verified: "true",
            name: "Browser Google",
          }
        : { error: "invalid_token" };
    const status = token === "fake-google-token" ? 200 : 400;
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return {
    url: `http://127.0.0.1:${server.address().port}/tokeninfo`,
    close: () => new Promise((r) => server.close(r)),
  };
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  // The client only has a Google button when the id was present at build time.
  // Say so plainly instead of letting the Google step fail for a vague reason.
  const assetsDir = new URL("../../dist/assets/", import.meta.url);
  const builtWithGoogle = fs
    .readdirSync(assetsDir)
    .filter((f) => f.endsWith(".js"))
    .some((f) => fs.readFileSync(new URL(f, assetsDir), "utf8").includes(GOOGLE_CLIENT_ID));
  if (!builtWithGoogle) {
    process.stderr.write(
      `dist was built without VITE_GOOGLE_CLIENT_ID=${GOOGLE_CLIENT_ID}; rebuild first:\n` +
        `  VITE_GOOGLE_CLIENT_ID=${GOOGLE_CLIENT_ID} npm run build\n`
    );
    process.exitCode = 2;
    return;
  }

  const admin = {
    code: "ADMIN001",
    username: "boss",
    name: "Boss",
    role: "admin",
    status: "active",
    passwordHash: sha("ADMIN001::boss-pass-123"),
    sessionEpoch: 0,
  };
  const legacy = {
    code: "LEGACY01",
    username: "legacy",
    name: "Legacy",
    role: "student",
    status: "active",
    passwordHash: sha("LEGACY01"),
    sessionEpoch: 0,
  };
  const googleUser = {
    code: "GOOGLE01",
    username: "googler",
    name: "Google User",
    role: "student",
    status: "active",
    authProvider: "google",
    socialId: "google-sub-browser",
    email: "browser.google@example.com",
    passwordHash: sha("GOOGLE01::google-pass-1"),
    sessionEpoch: 0,
  };

  const db = await createFakeSupabase({ seed: [admin, legacy, googleUser] });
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

  const web = spawn(
    "npx",
    ["vite", "preview", "--port", String(WEB_PORT), "--strictPort"],
    {
      env: {
        ...process.env,
        API_PROXY: `http://127.0.0.1:${API_PORT}`,
        VITE_GOOGLE_CLIENT_ID: GOOGLE_CLIENT_ID,
      },
      stdio: ["ignore", "pipe", "pipe"],
    }
  );

  let browser;
  try {
    await waitForLine(api, "api-host listening", "api host");
    await waitForLine(web, String(WEB_PORT), "vite preview");

    browser = await puppeteer.launch({
      executablePath: CHROME,
      headless: "new",
      args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
      defaultViewport: { width: 420, height: 900, deviceScaleFactor: 1 },
    });

    const page = await browser.newPage();
    const base = `http://127.0.0.1:${WEB_PORT}`;
    const shot = async (name) => {
      const file = path.join(OUT_DIR, `${name}.png`);
      await page.screenshot({ path: file, fullPage: false });
      return file;
    };

    // Stub the Google SDK so the client's own sign-in path runs unchanged and
    // posts a credential our fake verifier accepts.
    await page.evaluateOnNewDocument(() => {
      window.__googleCb = null;
      window.google = {
        accounts: {
          id: {
            initialize: (config) => {
              window.__googleCb = config.callback;
            },
            prompt: () => {},
            renderButton: (host) => {
              const btn = document.createElement("button");
              btn.id = "fake-google-button";
              btn.textContent = "Sign in with Google";
              btn.addEventListener("click", () => {
                window.__googleCb?.({ credential: "fake-google-token" });
              });
              host.appendChild(btn);
            },
          },
        },
      };
    });

    // The app's Google button asks the SDK for an account; the SDK answers by
    // calling the callback with a credential. The stub does the same, and the
    // credential still has to pass the server's verification.
    // The app injects Google's SDK script on demand. Fulfilling that one request
    // with a stub keeps the app's own sign-in code path intact (initialize →
    // prompt → callback with a credential) while never leaving the machine.
    const GOOGLE_SDK_STUB = `
      window.google = {
        accounts: {
          id: {
            initialize: function (config) {
              window.__googleCb = config && config.callback;
            },
            prompt: function (notification) {
              setTimeout(function () {
                // The app inspects the notification object; a real One Tap
                // prompt reports "displayed" here.
                if (typeof notification === "function") {
                  notification({
                    isNotDisplayed: function () { return false; },
                    isSkippedMoment: function () { return false; },
                    isDismissedMoment: function () { return false; },
                  });
                }
                if (typeof window.__googleCb === "function") {
                  window.__googleCb({ credential: "fake-google-token" });
                }
              }, 200);
            },
            renderButton: function (host) {
              var b = document.createElement("button");
              b.id = "fake-google-button";
              b.textContent = "Google (stub)";
              b.addEventListener("click", function () {
                if (typeof window.__googleCb === "function") {
                  window.__googleCb({ credential: "fake-google-token" });
                }
              });
              if (host) host.appendChild(b);
            },
            disableAutoSelect: function () {},
            cancel: function () {},
          },
        },
      };
    `;

    await page.setRequestInterception(true);
    page.on("request", (request) => {
      if (request.url().includes("accounts.google.com/gsi/client")) {
        request.respond({
          status: 200,
          contentType: "application/javascript",
          body: GOOGLE_SDK_STUB,
        });
        return;
      }
      request.continue();
    });

    const installGoogleStub = async () => {
      await page.evaluate(() => {
        window.__googleCb = null;
      });
    };

    const deliverGoogleCredential = async () => {
      const delivered = await page.evaluate(() => {
        if (typeof window.__googleCb !== "function") return false;
        window.__googleCb({ credential: "fake-google-token" });
        return true;
      });
      await new Promise((r) => setTimeout(r, 3000));
      return delivered;
    };

    await page.goto(base, { waitUntil: "networkidle2" });
    await page.screenshot({ path: path.join(OUT_DIR, "01-login.png") });

    // ——— 1. code-only sign-in is refused with a recovery message ———
    // The app opens on a landing screen; "Login" opens a role chooser, and the
    // form itself is behind a lamp cord you drag. This pulls it with real
    // pointer events, exactly as a person would.
    const openLoginForm = async () => {
      await page.evaluate(() => {
        const btn = [...document.querySelectorAll("button")].find((b) =>
          /^(login|sign in|تسجيل الدخول)$/i.test((b.innerText || "").trim())
        );
        if (btn) btn.click();
      });
      await new Promise((r) => setTimeout(r, 700));
      await page.evaluate(() => {
        const roleBtn = [...document.querySelectorAll("button")].find((b) =>
          /^(student|طالب)$/i.test((b.innerText || "").trim())
        );
        if (roleBtn) roleBtn.click();
      });
      await new Promise((r) => setTimeout(r, 800));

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
        await new Promise((r) => setTimeout(r, 30));
      }
      await page.mouse.up();
      await new Promise((r) => setTimeout(r, 900));
      return true;
    };

    const fillLogin = async (username, password) => {
      await openLoginForm();
      const visible = await page
        .waitForSelector('input[type="password"]', { timeout: 8000 })
        .then(() => true)
        .catch(() => false);
      if (!visible) return false;

      const handles = await page.$$("input");
      let passHandle = null;
      let userHandle = null;
      for (const h of handles) {
        const type = await page.evaluate((el) => el.type, h);
        if (type === "password" && !passHandle) passHandle = h;
        else if (type !== "hidden" && !userHandle) userHandle = h;
      }
      if (!userHandle || !passHandle) return false;

      await userHandle.click({ clickCount: 3 });
      await userHandle.type(username, { delay: 15 });
      await passHandle.click({ clickCount: 3 });
      await passHandle.type(password, { delay: 15 });

      const submitted = await page.evaluate(() => {
        const form = document.querySelector("form");
        const btn = form?.querySelector('button[type="submit"]');
        if (btn) {
          btn.click();
          return true;
        }
        form?.requestSubmit?.();
        return Boolean(form);
      });
      if (!submitted) return false;
      await new Promise((r) => setTimeout(r, 3500));
      // A first sign-in lands on the intro card, which covers the header.
      await page.evaluate(() => {
        const skip = [...document.querySelectorAll("button")].find((b) =>
          /^(skip intro|تخطي|تخطّي)/i.test((b.innerText || "").trim())
        );
        if (skip) skip.click();
      });
      await new Promise((r) => setTimeout(r, 700));
      return true;
    };

    await page.goto(base, { waitUntil: "networkidle2" });
    await page.screenshot({ path: path.join(OUT_DIR, "01-login.png") });

    // ——— 1. code-only sign-in is refused with a recovery message ———
    await fillLogin("legacy", "LEGACY01");
    const recoveryProbe = await page.evaluate(() => {
      const html = document.documentElement.innerHTML;
      const form = document.querySelector("form");
      const lampForm = document.querySelector(".lamp-form-wrap");
      return {
        text: document.body.innerText,
        htmlHasReset: /needs a password reset|recovery_required/i.test(html),
        hasForm: Boolean(form),
        lampClass: lampForm ? lampForm.className : "",
        visibleInputs: [...document.querySelectorAll("input")].filter(
          (i) => i.offsetParent !== null
        ).length,
      };
    });
    check(
      "code-only sign-in shows the recovery message",
      /password reset|reset|كلمة مرور|recovery/i.test(recoveryProbe.text) ||
        recoveryProbe.htmlHasReset,
      JSON.stringify({
        htmlHasReset: recoveryProbe.htmlHasReset,
        hasForm: recoveryProbe.hasForm,
        lampClass: recoveryProbe.lampClass,
        visibleInputs: recoveryProbe.visibleInputs,
        text: recoveryProbe.text.replace(/\s+/g, " ").slice(0, 90),
      })
    );
    await shot("02-recovery-message");

    // ——— 2. admin signs in ———
    await page.reload({ waitUntil: "networkidle2" });
    await fillLogin("boss", "boss-pass-123");
    const afterAdmin = await page.evaluate(() => document.body.innerText);
    check("admin reaches the app", !/Sign in|تسجيل الدخول/i.test(afterAdmin.slice(0, 400)));
    await shot("03-admin-home");

    // ——— 3. admin creates an account: temporary password, no code ———
    const created = await page.evaluate(async () => {
      const res = await fetch("/api/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          action: "admin-create",
          username: "browserstudent",
          name: "Browser Student",
          role: "student",
          generate: true,
        }),
      });
      return { status: res.status, json: await res.json() };
    });
    check(
      "admin-create returns a temporary password and no code",
      created.status === 200 &&
        typeof created.json.temporaryPassword === "string" &&
        !JSON.stringify(created.json).match(/[A-F0-9]{10}/),
      `status ${created.status}`
    );

    // ——— 4. the new account signs in with the temporary password ———
    await page.evaluate(async () => {
      await fetch("/api/session", { method: "DELETE", credentials: "same-origin" });
    });
    await page.reload({ waitUntil: "networkidle2" });
    await fillLogin("browserstudent", created.json.temporaryPassword);
    const studentIn = await page.evaluate(() => document.body.innerText);
    check("new account signs in with its temporary password", !/Wrong username|غلط/i.test(studentIn));
    await shot("04-student-home");

    // ——— 5. device switch: the vault token re-opens a session ———
    const switchResult = await page.evaluate(async () => {
      const vault = JSON.parse(localStorage.getItem("twoTongues.accountVault.v1") || "{}");
      const entries = Array.isArray(vault.accounts) ? vault.accounts : [];
      const entry = entries.find((e) => e.deviceToken);
      if (!entry) return { ok: false, reason: "no_device_token", entries: entries.length };
      const res = await fetch("/api/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ deviceToken: entry.deviceToken }),
      });
      const body = await res.json().catch(() => null);
      return {
        ok: res.status === 200,
        status: res.status,
        username: body?.account?.username || null,
        entryIdLength: String(entry.code || "").length,
      };
    });
    check(
      "the token the vault stores re-opens that account's session",
      switchResult.ok === true,
      JSON.stringify(switchResult)
    );

    // ——— 6. Google sign-in through the client path ———
    await page.evaluate(async () => {
      await fetch("/api/session", { method: "DELETE", credentials: "same-origin" });
    });
    await page.reload({ waitUntil: "networkidle2" });
    await installGoogleStub();
    // The Google button lives on the login form, so open it first (cord pull).
    await openLoginForm();
    await page.evaluate(() => {
      const btn = [...document.querySelectorAll("button")].find((b) =>
        /^google$/i.test((b.innerText || "").trim())
      );
      if (btn) btn.click();
    });
    await new Promise((r) => setTimeout(r, 2500));
    const delivered = await deliverGoogleCredential();
    check("Google credential delivered through the SDK callback", delivered === true);
    const googleState = await page.evaluate(async () => {
      const res = await fetch("/api/session", { credentials: "same-origin" });
      const body = await res.json().catch(() => null);
      return { status: res.status, username: body?.account?.username || null };
    });
    check(
      "Google sign-in opens a session for the bound account",
      googleState.status === 200 && googleState.username === "googler",
      JSON.stringify(googleState)
    );
    await shot("05-google-signed-in");

    // ——— 7. suspension kills a normal session (independent of Google) ———
    await page.evaluate(async () => {
      await fetch("/api/session", { method: "DELETE", credentials: "same-origin" });
    });
    await page.reload({ waitUntil: "networkidle2" });
    await fillLogin("browserstudent", created.json.temporaryPassword);
    const beforeSuspend = await page.evaluate(async () => {
      const res = await fetch("/api/session", { credentials: "same-origin" });
      return res.status;
    });
    check("session live before suspension", beforeSuspend === 200, `status ${beforeSuspend}`);

    // The admin suspends the account from the server, then the student's own
    // session must be dead on the next request.
    // Admin work happens in a separate browser context so it does not replace
    // the student's cookie in this one.
    const adminContext = await (browser.createBrowserContext
      ? browser.createBrowserContext()
      : browser.createIncognitoBrowserContext());
    const adminPage = await adminContext.newPage();
    await adminPage.goto(base, { waitUntil: "networkidle2" });

    const suspend = await adminPage.evaluate(async (username) => {
      const res = await fetch("/api/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ username: "boss", password: "boss-pass-123" }),
      });
      if (res.status !== 200) return { ok: false, step: "admin_login", status: res.status };
      const version = await fetch("/api/jsonbin?scope=version", { credentials: "same-origin" })
        .then((r) => r.json())
        .then((d) => d.version)
        .catch(() => 0);
      const list = await fetch("/api/jsonbin?scope=accounts&fields=light", {
        credentials: "same-origin",
      }).then((r) => r.json());
      const target = (list.accounts || []).find((a) => a.username === username);
      if (!target) return { ok: false, step: "find_account" };
      const block = await fetch("/api/jsonbin", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          scope: "accountStatus",
          publicId: target.publicId,
          status: "blocked",
          expectedVersion: version,
        }),
      });
      return { ok: block.status === 200, status: block.status };
    }, "browserstudent");
    check("admin suspends the account", suspend.ok === true, JSON.stringify(suspend));

    const afterSuspend = await page.evaluate(async () => {
      const res = await fetch("/api/session", { credentials: "same-origin" });
      return { status: res.status, body: await res.json().catch(() => null) };
    });
    check(
      "the suspended account's session is refused",
      afterSuspend.status === 401 && afterSuspend.body?.error === "session_revoked",
      JSON.stringify(afterSuspend)
    );
  // ——— 8. admin panel: account setup and password reset screens ———
  const clickBy = async (matcher) => {
    const box = await page.evaluate((needle) => {
      const re = new RegExp(needle, "i");
      // Include plain divs: this UI has rows that are clickable divs without a
      // role. Pick the smallest matching element so we never click a container.
      const nodes = [
        ...document.querySelectorAll("button, a, [role='menuitem'], [role='button'], div"),
      ];
      const matches = nodes.filter((el) => {
        // Test each label field on its own: a button can carry aria-label
        // "More actions", title "Tools & more" and text "More" at once, so
        // matching a concatenation would never anchor on any of them.
        const fields = [
          el.getAttribute("aria-label") || "",
          el.getAttribute("title") || "",
          (el.innerText || "").trim(),
        ];
        return fields.some((f) => f && re.test(f.trim())) && el.offsetParent !== null;
      });
      const hit = matches.sort((a, b) => {
        const ra = a.getBoundingClientRect();
        const rb = b.getBoundingClientRect();
        return ra.width * ra.height - rb.width * rb.height;
      })[0];
      if (!hit) return null;
      // A row can be inside a scrolled modal: bring it into view or the click
      // lands on empty space at coordinates outside the viewport.
      hit.scrollIntoView({ block: "center", inline: "center" });
      const r = hit.getBoundingClientRect();
      return {
        x: r.x + r.width / 2,
        y: r.y + r.height / 2,
        w: r.width,
        h: r.height,
        inView: r.top >= 0 && r.bottom <= window.innerHeight,
      };
    }, matcher.source);
    if (!box || box.w < 4 || box.h < 4) return false;
    if (!box.inView) {
      // Scrolling changed the layout; ask again for fresh coordinates.
      await new Promise((r) => setTimeout(r, 250));
    }
    await page.mouse.click(box.x, box.y);
    await new Promise((r) => setTimeout(r, 900));
    return true;
  };

  const clickSelector = async (selector) => {
    const box = await page.evaluate((sel) => {
      const el = [...document.querySelectorAll(sel)].find((n) => n.offsetParent !== null);
      if (!el) return null;
      el.scrollIntoView({ block: "center", inline: "center" });
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height };
    }, selector);
    if (!box || box.w < 4 || box.h < 4) return false;
    await page.mouse.click(box.x, box.y);
    await new Promise((r) => setTimeout(r, 900));
    return true;
  };

  const describe = async (label) => {
    const info = await page.evaluate(() => {
      const vis = (el) => el && el.offsetParent !== null;
      const cands = [...document.querySelectorAll("button, a, [role='menuitem'], [role='button'], div")]
        .filter(vis)
        .map((el) => {
          const r = el.getBoundingClientRect();
          return {
            tag: el.tagName,
            label: el.getAttribute("aria-label") || "",
            text: (el.innerText || "").trim().replace(/\s+/g, " ").slice(0, 40),
            w: Math.round(r.width),
            h: Math.round(r.height),
            x: Math.round(r.x),
            y: Math.round(r.y),
          };
        })
        .filter((c) => c.w > 4 && c.h > 4 && (c.label || c.text));
      const pick = (re) => cands.filter((c) => re.test(c.label) || re.test(c.text)).slice(0, 6);
      return {
        viewport: [window.innerWidth, window.innerHeight],
        dialog: !!document.querySelector("[role='dialog']"),
        settingsTitle: document.querySelector("#settings-modal-title")?.textContent || "",
        head: document.body.innerText.replace(/\s+/g, " ").slice(0, 160),
        settings: pick(/settings/i),
        more: pick(/more|المزيد/i),
        admin: pick(/admin/i),
      };
    });
    console.log("DEBUG " + label + " " + JSON.stringify(info));
  };

  await page.evaluate(async () => {
    await fetch("/api/session", { method: "DELETE", credentials: "same-origin" });
  });
  // The previous step left a blocked account on this page; a plain reload can
  // sit waiting on a redirect, so navigate explicitly and keep going.
  await page
    .goto(base, { waitUntil: "domcontentloaded", timeout: 15000 })
    .catch(() => {});
  await new Promise((r) => setTimeout(r, 1200));
  await fillLogin("boss", "boss-pass-123");

  // The header collapses on a phone viewport: Settings and the Admin Panel live
  // inside the "More" menu.
  await describe("before-settings");
  // The header Settings button is on screen at this width; the "More" panel is
  // a full-screen overlay that would swallow the click, so open Settings first.
  check("admin opens Settings", await clickBy(/^Settings$/));
  const settingsOpen = await page.evaluate(() => {
    const title = document.querySelector("#settings-modal-title");
    return {
      title: title?.textContent?.trim() || "",
      hasAdminRow: /admin panel/i.test(document.body.innerText),
    };
  });
  check("the Settings panel is open", !!settingsOpen.title, JSON.stringify(settingsOpen));
  await shot("06b-settings");
  await describe("after-settings");

  check("admin opens the Admin Panel", await clickBy(/Admin Panel/));
  await describe("after-admin");
  await shot("07-admin-panel");

  check("admin opens the add-account form", await clickBy(/^(Add|Add account)$/));
  await shot("08-admin-add-form");

  const filledAdd = await page.evaluate(() => {
    const set = (el, value) => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
      setter.call(el, value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    };
    const name = document.querySelector("#acct-form-name");
    const username = document.querySelector("#acct-form-username");
    if (name) set(name, "Synthetic Teacher");
    if (username) set(username, "synteacher");
    return {
      name: name?.value || null,
      username: username?.value || null,
      role: document.querySelector("#acct-form-role")?.value || null,
    };
  });
  check(
    "add-account form has fields",
    filledAdd.name === "Synthetic Teacher" && filledAdd.username === "synteacher",
    JSON.stringify(filledAdd)
  );

  check("admin submits the add-account form", await clickSelector("form button[type='submit']"));
  await new Promise((r) => setTimeout(r, 1800));
  const addedText = await page.evaluate(() => document.body.innerText);
  check(
    "the created account screen shows a temporary password, not a code",
    /is ready/i.test(addedText) && /temporary password/i.test(addedText) && !/password is the code/i.test(addedText),
    addedText.replace(/\s+/g, " ").slice(0, 200)
  );
  await shot("09-admin-account-created");

  // Capture the one-time password while it is on screen, so the harness can
  // prove the account really works instead of trusting the panel's snapshot.
  const createdPassword = await page.evaluate(() => {
    const el = [...document.querySelectorAll("div[role='button']")].find((n) =>
      /^[A-Za-z0-9_-]{8,}$/.test((n.innerText || "").trim())
    );
    return el ? el.innerText.trim() : "";
  });
  check("the created screen shows a copyable password", createdPassword.length >= 8, `len ${createdPassword.length}`);

  check("admin leaves the created-account screen", await clickBy(/^Done$/));

  const listedAfterCreate = await page.evaluate(async () => {
    const started = Date.now();
    while (Date.now() - started < 5000) {
      const text = document.body.innerText;
      if (/synteacher/i.test(text)) return { listed: true, ms: Date.now() - started };
      await new Promise((r) => setTimeout(r, 250));
    }
    return { listed: false, head: document.body.innerText.replace(/\s+/g, " ").slice(0, 160) };
  });
  check(
    "the created account appears in the list without a reload",
    listedAfterCreate.listed === true,
    JSON.stringify(listedAfterCreate)
  );

  const createdSignsIn = await page.evaluate(async (password) => {
    const res = await fetch("/api/session", {
      method: "POST",
      credentials: "omit",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "synteacher", password }),
    });
    const body = await res.json().catch(() => null);
    return { status: res.status, username: body?.account?.username || null };
  }, createdPassword);
  check(
    "the account created in the panel signs in with its temporary password",
    createdSignsIn.status === 200 && createdSignsIn.username === "synteacher",
    JSON.stringify(createdSignsIn)
  );

  // Reset a seeded synthetic account, never the admin's own row.
  check("admin opens the reset-password action", await clickBy(/^Reset password for Legacy/i));
  const resetText = await page.evaluate(async () => {
    const started = Date.now();
    let text = "";
    while (Date.now() - started < 8000) {
      text = document.body.innerText;
      // The row reports "Resetting…" first; wait for the one-time password.
      if (/temporary password for Legacy/i.test(text) && /New temporary password/i.test(text)) {
        const shown = [...document.querySelectorAll("div[role='button']")].some((el) =>
          /^[A-Za-z0-9_-]{8,}$/.test((el.innerText || "").trim())
        );
        if (shown) break;
      }
      await new Promise((r) => setTimeout(r, 250));
    }
    return text;
  });
  check(
    "the reset screen shows a one-time password and says sessions ended",
    /temporary password for Legacy/i.test(resetText) && /signed out/i.test(resetText),
    resetText.replace(/\s+/g, " ").slice(-220)
  );
  // The one-time password block sits below the fold in the panel; scroll it
  // into view so the screenshot actually shows what the check asserts.
  await page.evaluate(() => {
    const el = [...document.querySelectorAll("div[role='button']")].find((n) =>
      /^[A-Za-z0-9_-]{8,}$/.test((n.innerText || "").trim())
    );
    if (el) el.scrollIntoView({ block: "center" });
  });
  await new Promise((r) => setTimeout(r, 400));
  await shot("10-admin-reset-password");

  // ——— 9. does a signed-in admin survive a full reload? ———
  await page.reload({ waitUntil: "domcontentloaded" });
  const restored = await page.evaluate(async () => {
    const started = Date.now();
    while (Date.now() - started < 9000) {
      const text = document.body.innerText;
      if (!/Sign in to continue|Welcome Back/i.test(text)) {
        return { restored: true, ms: Date.now() - started, head: text.replace(/\s+/g, " ").slice(0, 80) };
      }
      await new Promise((r) => setTimeout(r, 300));
    }
    return { restored: false, head: document.body.innerText.replace(/\s+/g, " ").slice(0, 120) };
  });
  check("a signed-in admin stays signed in after a reload", restored.restored === true, JSON.stringify(restored));
  await shot("11-after-reload");

  } finally {
    if (browser) await browser.close().catch(() => {});
    api.kill("SIGTERM");
    web.kill("SIGTERM");
    await db.close();
    await google.close();
  }

  const failed = results.filter((r) => !r.ok);
  process.stdout.write(`\n${results.length - failed.length}/${results.length} browser checks passed\n`);
  process.stdout.write(`screenshots in ${OUT_DIR}\n`);
  if (failed.length) process.exitCode = 1;
}

main().catch((err) => {
  process.stderr.write(`browser e2e failed: ${err && err.stack}\n`);
  process.exitCode = 1;
});
