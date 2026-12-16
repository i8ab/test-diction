/*
 * List behaviour at volume, measured in the running app.
 * Seed words first (volume.js), reload, then run this.
 */
const t = () => performance.now();
const settle = async (label, action, read) => {
  const start = t();
  action();
  let last = -1;
  let stable = 0;
  let firstPaint = null;
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => requestAnimationFrame(r));
    const v = read();
    if (firstPaint === null && v !== last) firstPaint = Math.round(t() - start);
    if (v === last) stable += 1;
    else stable = 0;
    last = v;
    if (stable >= 4) break;
  }
  return { label, settleMs: Math.round(t() - start), firstChangeMs: firstPaint, finalCount: last };
};

const cards = () => document.querySelectorAll(".entry-card, [data-entry-id]").length;
const search = [...document.querySelectorAll("input")].find((i) => /search|بحث/i.test(i.placeholder || "") || i.type === "search");

const out = {};
out.mountedCards = cards();
out.totalShown = (function () {
  const m = (document.body.innerText || "").match(/(\d+)\s+words/);
  return m ? Number(m[1]) : null;
})();

if (search) {
  out.search = await settle("search", () => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
    setter.call(search, "volword4");
    search.dispatchEvent(new Event("input", { bubbles: true }));
  }, cards);
  await settle("clear", () => {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
    setter.call(search, "");
    search.dispatchEvent(new Event("input", { bubbles: true }));
  }, cards);
}

const filterBtn = [...document.querySelectorAll("button")].find((b) => /Studied|مذاكرة/i.test((b.textContent || "").trim()));
if (filterBtn) out.filter = await settle("filter", () => filterBtn.click(), cards);

const letter = [...document.querySelectorAll("button")].find((b) => (b.textContent || "").trim() === "V");
if (letter) out.jump = await settle("az-jump", () => letter.click(), cards);

// Scroll: measure frame pacing over 60 frames while scrolling the list.
const scroller = [...document.querySelectorAll("*")].find((el) => el.scrollHeight > el.clientHeight + 200 && el.clientHeight > 200);
if (scroller) {
  const frames = [];
  let last = t();
  scroller.scrollTop = 0;
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => requestAnimationFrame(r));
    const now = t();
    frames.push(now - last);
    last = now;
    scroller.scrollTop += 120;
  }
  frames.sort((a, b) => a - b);
  out.scroll = { frames: frames.length, medianMs: Math.round(frames[30]), worstMs: Math.round(frames[frames.length - 1]) };
}
return out;
