// What the boot request answered, for anything that would otherwise ask again.
//
// The boot payload carries the version and the three settings keys a load
// needs. Until now nothing held on to it: fetchBootstrap returned the object,
// its caller used what it wanted, and the unit-structure hook fetched the same
// value from the server again on mount. Two earlier attempts to merge those
// calls failed because they rearranged *when* the fetch happened while the
// value the fetch returns was never handed over in the first place.
//
// This is the handover. It holds the last boot answer, says whether one has
// arrived at all, and tells subscribers when that changes.

let payload = null;
let settled = false;
const listeners = new Set();

/** The boot request answered. */
export function noteBootPayload(data) {
  payload = data && typeof data === "object" ? data : null;
  settled = true;
  for (const fn of listeners) {
    try {
      fn();
    } catch (_) {}
  }
}

/** The boot request failed or never answered with an object. */
export function noteBootFailure() {
  payload = null;
  settled = true;
  for (const fn of listeners) {
    try {
      fn();
    } catch (_) {}
  }
}

/** The boot answer's unit structure, or null when it carried none. */
export function getBootUnitStructure() {
  if (!payload) return null;
  return payload.unitStructure ?? null;
}

/** Whether a boot answer (or failure) has arrived yet. */
export function isBootSettled() {
  return settled;
}

/** Call fn when the boot answer arrives. Returns an unsubscribe. */
export function subscribeBoot(fn) {
  if (typeof fn !== "function") return () => {};
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Test helper: forget everything. */
export function resetBootPayload() {
  payload = null;
  settled = false;
  listeners.clear();
}
