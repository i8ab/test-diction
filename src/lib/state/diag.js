/**
 * A small ring buffer of sync decisions, readable from the console as
 * window.__ttDiag. It exists because the interesting failures here are
 * invisible from outside: whether a merge trusted the device copy, whether the
 * push that followed landed, and whether a load failure ever reached the strip.
 * Nothing here talks to the network or holds user content - only event names,
 * counts and status codes.
 */
const MAX = 60;
const events = [];

function push(name, data) {
  const entry = { at: Date.now(), name, data: data || null };
  events.push(entry);
  if (events.length > MAX) events.shift();
  try {
    if (typeof window !== "undefined") {
      window.__ttDiag = events;
    }
  } catch (_) {}
}

export function diag(name, data) {
  try {
    push(name, data);
  } catch (_) {}
}

export function diagRead() {
  return events.slice();
}
