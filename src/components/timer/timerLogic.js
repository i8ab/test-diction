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
