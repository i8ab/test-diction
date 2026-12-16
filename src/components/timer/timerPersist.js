import { loadLiveState } from "./timerConstants";

/** A finished session older than this is treated as stale, not as credit. */
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Read any in-progress timer from localStorage BEFORE the first paint.
 * This is the critical path for refresh: useState initializers must not
 * wait for a useEffect, or the UI flashes 25:00 / Start and feels "reset".
 */
export function readPersistedTimer() {
  const live = loadLiveState();
  const base = {
    remainingMs: 25 * 60 * 1000,
    elapsedMs: 0,
    running: false,
    endAt: null,
    startedAt: null,
    accumulated: 0,
    pomoPhase: "work",
    pomoCycle: 1,
    mode: null,
    hours: 0,
    mins: 25,
    secs: 0,
  };
  if (!live) return base;

  if (live.mode) base.mode = live.mode;
  if (typeof live.pomoPhase === "string") base.pomoPhase = live.pomoPhase;
  if (typeof live.pomoCycle === "number" && live.pomoCycle > 0) base.pomoCycle = live.pomoCycle;

  base.creditedMs = Math.max(0, Number(live.creditedMs) || 0);
  const isTimed = live.mode === "countdown" || live.mode === "pomodoro" || !live.mode;
  const liveEndAt = Number(live.endAt) || 0;
  // Only a timer that was still running can have finished on its own: a paused
  // one keeps whatever time was left, stale endAt or not.
  const endedAway =
    isTimed && live.running === true && liveEndAt > 0 && liveEndAt <= Date.now() && Date.now() - liveEndAt < DAY_MS;
  if (isTimed && liveEndAt > Date.now()) {
    // Still running toward an absolute end time — resume automatically
    const left = Math.max(0, liveEndAt - Date.now());
    base.remainingMs = left;
    base.running = true;
    base.endAt = liveEndAt;
  } else if (endedAway) {
    // The countdown ran out while the page was closed. Report a finished
    // session (not the stale time left) so the minutes still get credited.
    base.remainingMs = 0;
    base.running = false;
    base.endAt = null;
    base.finishedWhileAway = true;
    base.finishedAt = liveEndAt;
    base.plannedMs = Math.max(0, Number(live.sessionMs) || 0);
    base.finishedMode = live.mode || "countdown";
    base.finishedPhase = typeof live.pomoPhase === "string" ? live.pomoPhase : null;
    base.finishedCycle = Number(live.pomoCycle) || null;
  } else if (live.mode === "stopwatch" && live.running) {
    const acc = Number(live.accumulated) || 0;
    const started = Number(live.startedAt) || Date.now();
    base.accumulated = acc;
    base.startedAt = started;
    base.elapsedMs = acc + (Date.now() - started);
    base.running = true;
  } else if (typeof live.remainingMs === "number" && live.remainingMs > 0) {
    // Paused or stopped with time left — keep the value, user presses Start
    base.remainingMs = live.remainingMs;
    base.running = false;
    base.endAt = null;
  } else if (typeof live.elapsedMs === "number") {
    base.elapsedMs = live.elapsedMs;
    base.accumulated = Number(live.accumulated) || live.elapsedMs;
  }

  const totalSec = Math.floor(base.remainingMs / 1000);
  base.hours = Math.floor(totalSec / 3600);
  base.mins = Math.floor((totalSec % 3600) / 60);
  base.secs = totalSec % 60;
  return base;
}
