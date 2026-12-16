/**
 * Pomodoro sequencing, kept out of the page component so it can be tested
 * without a browser.
 *
 * Behavior is exactly what TimerPage did inline: when a section ends the timer
 * never starts the next one by itself. It reports what is waiting for the user
 * to confirm, and only a break-to-work move advances the cycle counter.
 *
 * @param {{ phase?: string, cycle?: number, totalCycles?: number }} input
 * @returns {{ awaiting: "break"|"work"|"done", cycle: number }}
 */
export function nextPomodoroStep({ phase, cycle, totalCycles } = {}) {
  const total = Math.max(1, Number(totalCycles) || 4);
  // A missing cycle means the first one; the ref never holds 0.
  const current = Number(cycle) || 1;

  if (phase === "work") {
    return current >= total
      ? { awaiting: "done", cycle: current }
      : { awaiting: "break", cycle: current };
  }

  const next = current + 1;
  return next > total ? { awaiting: "done", cycle: current } : { awaiting: "work", cycle: next };
}

/**
 * Minutes still owed for a session that ran out while the page was closed.
 * Live credit already flushed whole minutes before the tab went away, so only
 * the uncredited remainder is logged on return — never the whole session twice.
 */
export function owedMinutes({ plannedMs = 0, creditedMs = 0 } = {}) {
  const planned = Math.max(0, Number(plannedMs) || 0);
  const credited = Math.max(0, Number(creditedMs) || 0);
  const left = planned - credited;
  if (!(left >= 60000)) return 0;
  return Math.floor(left / 60000);
}

/** Day key used by the timer's stored stats (0-based month, unpadded — see goals.dayKey). */
function statsDayKey(d) {
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

/**
 * The last `days` days of timer minutes, oldest first, for the timer's week strip.
 * Reads the same per-day map the calendar uses, so both show one number.
 */
export function timerWeekSeries(dayStats = {}, nowMs = Date.now(), days = 7) {
  const out = [];
  const base = new Date(nowMs);
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(base);
    d.setDate(base.getDate() - i);
    const key = statsDayKey(d);
    const raw = dayStats ? dayStats[key] : null;
    const minutes = Math.max(0, Math.round(Number(raw && typeof raw === "object" ? raw.minutes : raw) || 0));
    out.push({ key, dow: d.getDay(), minutes });
  }
  return out;
}
