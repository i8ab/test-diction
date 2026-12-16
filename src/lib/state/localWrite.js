/**
 * One place that decides what a failed write to this device means.
 *
 * The local tools (adhkar counts, language notes, schedule completions, goals)
 * each wrote to localStorage through their own helper and caught the error with
 * an empty block. On a full device, or in a private window where storage throws,
 * the change looked saved, the screen kept showing it, and it was gone after a
 * reload with nothing said anywhere.
 *
 * A write that fails is a real state the user should see, so it is reported
 * through the same status module the network failures use, with a kind of its
 * own: "local" means the change never reached this device, so there is nothing
 * to retry and the strip says so instead of offering a retry.
 */
import { noteSaveError, clearSaveError, noteLocalWriteOk } from "./dataStatus";

/**
 * Write JSON to localStorage.
 *
 * @returns {boolean} true when the value is on the device, false when it is not.
 */
export function writeLocal(key, value, { label = "" } = {}) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    noteLocalWriteOk();
    return true;
  } catch (e) {
    noteSaveError({
      kind: "local",
      scope: label || key,
      status: 0,
      message: String((e && e.message) || e || ""),
    });
    return false;
  }
}

export { clearSaveError };
