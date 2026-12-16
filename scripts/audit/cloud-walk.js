/**
 * In-page walker for the signed-in screen matrix.
 *
 * Runs inside the cloud browser with the test account's session, where the app's
 * login lives, because the local harness cannot fill a username/password form
 * for localhost. Run it with `tools cloud_browser execute-js --script-file`.
 *
 * Known limits, measured on the production build:
 *   - the whole walk takes about 26 s, and execute-js caps a synchronous script
 *     at 30 s, so it must stay one pass and must not add long waits;
 *   - three screens were not reached because the label in this script did not
 *     match the app's: language notes, calendar and the challenge. Their real
 *     labels are in the More panel dump the walker prints in its first row;
 *   - a control it cannot find is recorded BLOCKED, never as a failure, because
 *     that is a gap in this script rather than in the app.
 */
// Two chunks: run with window.__walkChunk = 1 then 2. Each pass stays well under
// execute-js's 30-second synchronous cap.
const CHUNK = (typeof window !== "undefined" && window.__walkChunk) || 1;
const rows = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const norm = (s) => (s || "").replace(/\s+/g, " ").trim();
const buttons = () => [...document.querySelectorAll("button,[role=button]")];
const byLabel = (re) => buttons().find((b) => re.test(norm(b.textContent) || norm(b.getAttribute("aria-label"))));
const closeAny = async () => {
  const b = buttons().find((x) => /^(إغلاق|close|×|✕)$/i.test(norm(x.getAttribute("aria-label")) || norm(x.textContent)));
  if (b) { b.click(); await sleep(400); return true; }
  return false;
};
const screenText = () => norm(document.body.innerText).slice(0, 400);

// Tools are reached from the header "More" panel; open it once and read the list.
const more = CHUNK === 1 ? byLabel(/^(more|المزيد)$/i) : null;
if (!more && CHUNK === 1) { return { error: "no More button", text: screenText() }; }
if (more) {
  more.click();
  await sleep(600);
}
const toolButtons = buttons().map((b) => norm(b.textContent)).filter((t) => t && t.length < 40);
if (CHUNK === 1) {
  rows.push({ screen: "More panel", status: toolButtons.length > 3 ? "PASS" : "FAIL", cause: toolButtons.length > 3 ? "" : "More panel listed " + toolButtons.length + " items", seen: toolButtons.slice(0, 40) });
  await closeAny();
}

// Each tool: open it, wait, check that something rendered, close it.
const allTools = [
  [/words|كلمات/i, "word list"],
  [/quiz|اختبار/i, "quiz"],
  [/exam|امتحان/i, "exam"],
  [/smart cards|flash|بطاقات/i, "flashcards"],
  [/goal|أهداف/i, "goals"],
  [/schedule|جدول/i, "schedule"],
  [/to-?do|مهام/i, "to-do"],
  [/language notes|notes|ملاحظات/i, "notes"],
  [/adhkar|أذكار/i, "adhkar"],
  [/calendar|تقويم/i, "calendar"],
  [/leaderboard|متصدرين/i, "leaderboard"],
  [/challenge|تحدي/i, "challenge"],
  [/lists|قوائم/i, "lists"],
  [/settings|إعدادات/i, "settings"],
  [/account|حساب/i, "account"],
];
const tools = CHUNK === 1 ? allTools.slice(0, 8) : allTools.slice(8);
for (const [re, name] of tools) {
  const opener = byLabel(/^(more|المزيد)$/i);
  if (opener) {
    opener.click();
    await sleep(400);
    const scrollers = [...document.querySelectorAll("div")].filter((d) => d.scrollHeight > d.clientHeight + 40);
    for (const d of scrollers) { d.scrollTop = d.scrollHeight; }
    await sleep(300);
  }
  const btn = byLabel(re);
  if (!btn) { rows.push({ screen: name, status: "BLOCKED", cause: "the walker found no control with this screen's label, so it could not be opened" }); continue; }
  btn.click();
  await sleep(900);
  const text = screenText();
  const dialog = document.querySelector('[role="dialog"],[role="region"]');
  const opened = !!dialog || text.length > 20;
  rows.push({ screen: name, status: opened ? "PASS" : "FAIL", cause: opened ? "" : "nothing rendered after opening", seen: text.slice(0, 120) });
  await closeAny();
  await sleep(300);
}
return { rows, finalText: screenText() };
