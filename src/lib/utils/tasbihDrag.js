/**
 * Angle maths for dragging round the tasbih bead ring.
 *
 * Kept out of the component so the wrap-around and the RTL mirroring can be
 * tested directly: getting either wrong makes a bead count twice or not at all,
 * and that is invisible in a screenshot.
 */

/** Which bead sits under an angle measured from the ring's centre (radians). */
export function beadIndexForAngle(angle, { isAr = false, beads = 33 } = {}) {
  const step = (Math.PI * 2) / beads;
  // Bead 0 is at the top; the string runs clockwise in LTR, anti-clockwise in RTL.
  const raw = (angle + Math.PI / 2) / step;
  const idx = isAr ? Math.round(-raw) : Math.round(raw);
  return ((idx % beads) + beads) % beads;
}

/**
 * Shortest signed distance in beads from one index to another, so crossing
 * from the last bead back to the first counts one bead and not 32.
 */
export function signedBeadDelta(from, to, beads = 33) {
  let d = to - from;
  if (d > beads / 2) d -= beads;
  if (d < -beads / 2) d += beads;
  return d;
}
