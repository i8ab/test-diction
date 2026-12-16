/**
 * What the app should show after the browser's back button, a phone swipe-back,
 * or any other popstate.
 *
 * History entries record which modals were open when they were written. The
 * dictionary section is different: it is a standing preference the person
 * picks, and it never gets an entry of its own — switching sections rewrites
 * the current entry instead of pushing a new one. That means every entry below
 * the current one was written before the person last switched section, so
 * reading the section back out of history flips the list to whatever section
 * was open at the time: a quiz finished on AR → AR landed on EN → AR, which
 * reads as "my words are gone". The live section therefore always wins.
 */
export function resolveHistoryView(entryState, { signedIn, liveSection } = {}) {
  const state = entryState || {};
  let stage = state.authStage || "intro";
  // Ghost entries from before Sign Out still say the app was open. Never
  // re-enter the app without a real session.
  const ghost = (stage === "in" || stage === "restoring") && !signedIn;
  if (ghost) stage = "login";
  const signedInView = stage === "in";
  return {
    stage,
    ghost,
    showAdd: signedInView && !!state.showAdd,
    showAccount: signedInView && !!state.showAccount,
    showAdmin: signedInView && !!state.showAdmin,
    section: liveSection,
  };
}
