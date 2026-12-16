/**
 * Screen matrix: drive every reachable screen and control, and record what
 * actually happened.
 *
 * Two rules it follows:
 *   - a row is PASS only when the expected thing was seen on screen;
 *   - a row that cannot be driven says why (BLOCKED with a cause), rather than
 *     being counted as a pass or quietly dropped.
 *
 * Usage:
 *   node scripts/audit/screen-matrix.mjs --base http://localhost:8098 \
 *     --out /downloads/matrix.json [--langs en,ar] [--session <cookies.json>]
 *
 * Without --session it covers everything reachable signed out. The signed-in
 * screens need a session cookie file; the app's login is a username/password
 * form, so that file is produced by signing in once against the real site.
 */
import puppeteer from "puppeteer-core";
import fs from "node:fs";

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const BASE = arg("base", "http://localhost:8098");
const OUT = arg("out", "/downloads/matrix.json");
const LANGS = arg("langs", "en,ar").split(",");
const SESSION = arg("session", "");
const CHROME = arg("chrome", "/usr/bin/google-chrome");

const rows = [];
function record(screen, lang, status, cause = "") {
  rows.push({ screen, lang, status, cause });
}

async function freshPage(browser, lang) {
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
  if (SESSION && fs.existsSync(SESSION)) {
    const cookies = JSON.parse(fs.readFileSync(SESSION, "utf8"));
    await page.setCookie(...cookies);
  }
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 160)));
  await page.goto(`${BASE}/?lang=${lang}`, { waitUntil: "networkidle0" });
  await new Promise((r) => setTimeout(r, 1200));
  if (lang === "ar") {
    // The app remembers the language; set it the way a user does if it did not stick.
    await page.evaluate(() => {
      const b = [...document.querySelectorAll("button")].find((x) => /العربية|Arabic/.test((x.textContent || "").trim()));
      if (b) b.click();
    });
    await new Promise((r) => setTimeout(r, 700));
  }
  return { page, errors };
}

const text = (page) => page.evaluate(() => document.body.innerText.replace(/\s+/g, " ").trim());
const clickText = (page, re) =>
  page.evaluate((src) => {
    const rx = new RegExp(src, "i");
    // trim: a button's textContent often carries the padding as spaces, and
    // " Login " never matches /^login/.
    const b = [...document.querySelectorAll("button,a")].find((x) => rx.test((x.textContent || "").trim()));
    if (!b) return false;
    b.click();
    return true;
  }, re.source);

const browser = await puppeteer.launch({ executablePath: CHROME, args: ["--no-sandbox"] });

for (const lang of LANGS) {
  const { page, errors } = await freshPage(browser, lang);

  // 1. Landing
  const landing = await text(page);
  const hasLogin = /login|تسجيل الدخول|دخول/i.test(landing);
  record("landing", lang, hasLogin ? "PASS" : "FAIL", hasLogin ? "" : "no sign-in control on the first screen");

  // 2. Device layout control
  const layout = await page.evaluate(() => {
    const b = [...document.querySelectorAll("button")].filter((x) => /phone|tablet|computer|هاتف|تابلت|كمبيوتر/i.test(x.textContent || ""));
    return b.length;
  });
  record("landing/device layout", lang, layout >= 3 ? "PASS" : "FAIL", layout >= 3 ? "" : `found ${layout} layout controls`);

  // 3. Sign-in screen and its empty submit
  await clickText(page, /^(login|دخول|تسجيل الدخول)/i);
  await new Promise((r) => setTimeout(r, 900));
  const loginText = await text(page);
  const fields = await page.evaluate(() => [...document.querySelectorAll("input")].map((i) => i.type));
  const signInOk = /password|كلمة السر|كلمة المرور/i.test(loginText) && fields.includes("password");
  record("sign-in screen", lang, signInOk ? "PASS" : "FAIL", signInOk ? "" : "no password field on the sign-in screen");

  if (signInOk) {
    const before = await text(page);
    await clickText(page, /^(login|دخول)/i);
    await new Promise((r) => setTimeout(r, 900));
    const after = await text(page);
    const complained = after !== before && /required|مطلوب|اكتب|enter/i.test(after);
    record("sign-in empty submit", lang, complained ? "PASS" : "FAIL", complained ? "" : "submitting an empty form said nothing");

    const noCrash = errors.length === 0;
    record("sign-in console", lang, noCrash ? "PASS" : "FAIL", noCrash ? "" : errors[0]);
  }

  // 4. Sign-up entry from the sign-in screen
  const toSignup = await clickText(page, /request one|create account|اطلب|حساب جديد/i);
  await new Promise((r) => setTimeout(r, 900));
  const signupText = await text(page);
  const signupOk = toSignup && /username|اسم المستخدم|gender|الجنس|birth|الميلاد/i.test(signupText);
  record("sign-up screen", lang, signupOk ? "PASS" : "FAIL", signupOk ? "" : "no sign-up form reachable from the sign-in screen");

  // 5. Language switch on whatever screen we are on
  const switched = await clickText(page, /العربية|^english$/i);
  await new Promise((r) => setTimeout(r, 800));
  const afterSwitch = await text(page);
  record("language switch", lang, switched && afterSwitch !== signupText ? "PASS" : "FAIL", switched ? "" : "no language control on this screen");

  // Everything behind the login cannot be driven without a session.
  for (const screen of [
    "home", "word list", "add word", "extract", "quiz setup", "quiz run", "exam setup",
    "exam run", "exam results", "flashcards", "goals", "schedule", "to-do", "notes",
    "adhkar", "tasbih", "calendar", "leaderboard", "challenge", "lists", "settings",
    "account", "More panel",
  ]) {
    record(screen, lang, "BLOCKED", SESSION ? "session file given but the screen was not reached by this script" : "needs a signed-in session; the login is a username/password form and no session was provided");
  }

  await page.close();
}

await browser.close();
fs.writeFileSync(OUT, JSON.stringify({ base: BASE, ranAt: new Date().toISOString(), rows }, null, 2));
const byStatus = rows.reduce((m, r) => ((m[r.status] = (m[r.status] || 0) + 1), m), {});
console.log(JSON.stringify({ out: OUT, counts: byStatus }, null, 2));
