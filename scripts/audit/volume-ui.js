/*
 * List behaviour at volume, measured in the running app.
 * Seed words first (volume.js seeds and deletes; use seedVolume below to keep
 * them), reload, then run this.
 */
const t = () => performance.now();
const cards = () => document.querySelectorAll(".entry-card, [data-entry-id]").length;

const settle = async (label, action, read) => {
  const start = t();
  action();
  let last = -1;
  let stable = 0;
  let firstChange = null;
  for (let i = 0; i < 90; i++) {
    await new Promise((r) => requestAnimationFrame(r));
    const v = read();
    if (firstChange === null && v !== last) firstChange = Math.round(t() - start);
    if (v === last) stable += 1;
    else stable = 0;
    last = v;
    if (stable >= 5) break;
  }
  return { label, settleMs: Math.round(t() - start), firstChangeMs: firstChange, finalCount: last };
};

function findScroller() {
  const all = Array.from(document.querySelectorAll("div, main, section"));
  const candidates = all.filter((el) => {
    const cs = getComputedStyle(el);
    const scrollable = /(auto|scroll)/.test(cs.overflowY);
    return scrollable && el.scrollHeight > el.clientHeight + 400;
  });
  candidates.sort((a, b) => b.scrollHeight - a.scrollHeight);
  return candidates[0] || null;
}

const out = {};
out.mountedCards = cards();
const m = (document.body.innerText || "").match(/(\d+)\s+words/);
out.totalShown = m ? Number(m[1]) : null;

// Scroll pacing: 90 frames of steady scrolling, report the median and the worst.
const scroller = findScroller();
if (scroller) {
  out.scroller = { scrollHeight: scroller.scrollHeight, clientHeight: scroller.clientHeight };
  const frames = [];
  scroller.scrollTop = 0;
  await new Promise((r) => requestAnimationFrame(r));
  let last = t();
  for (let i = 0; i < 90; i++) {
    await new Promise((r) => requestAnimationFrame(r));
    const now = t();
    frames.push(now - last);
    last = now;
    scroller.scrollTop += 140;
  }
  const sorted = frames.slice().sort((a, b) => a - b);
  out.scroll = {
    frames: sorted.length,
    medianMs: Math.round(sorted[Math.floor(sorted.length / 2)]),
    p90Ms: Math.round(sorted[Math.floor(sorted.length * 0.9)]),
    worstMs: Math.round(sorted[sorted.length - 1]),
    droppedOver32ms: frames.filter((f) => f > 32).length,
  };
  scroller.scrollTop = 0;
}

// A–Z jump: on a phone the rail folds behind a toggle, so open it first.
const toggle = Array.from(document.querySelectorAll("button")).find((b) => /Jump to a letter|انتقل لحرف/i.test(b.textContent || ""));
if (toggle) {
  out.jumpToggleFound = true;
  await settle("open-rail", () => toggle.click(), () => document.querySelectorAll("button").length);
}
const letterBtns = Array.from(document.querySelectorAll("button")).filter((b) => /^[A-Z]$/.test((b.textContent || "").trim()));
out.letterButtons = letterBtns.length;
const target = letterBtns.find((b) => (b.textContent || "").trim() === "V") || letterBtns[Math.floor(letterBtns.length / 2)];
if (target) {
  const label = (target.textContent || "").trim();
  out.jump = await settle("az-jump-" + label, () => target.click(), () => (scroller ? Math.round(scroller.scrollTop) : cards()));
  out.jump.letter = label;
}
return out;
