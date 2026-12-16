/**
 * Progress patches for accountPatch.
 *
 * A studied toggle used to send the whole studied array plus the whole
 * studiedAt map on every press: 5.8 KB for an account with 65 studied words,
 * growing with every word the person studies. Once we know what the server
 * holds, send only the ids that changed (studiedAdd / studiedRemove,
 * studiedAtSet / studiedAtUnset). Without a baseline - first save of a
 * session, or right after a version conflict - fall back to the replace the
 * server already understands, so nothing can be lost by guessing.
 */

const PROGRESS_PATCH_KEYS = [
  "srsStats",
  "srsDueAt",
  "srsBox",
  "srsCards",
  "xp",
  "xpHistory",
  "achievements",
];

/** Last progress state the server confirmed, per account code. */
const confirmed = new Map();

const idList = (v) =>
  Array.isArray(v) ? [...new Set(v.map(String).filter(Boolean))] : [];

const atMap = (v) =>
  v && typeof v === "object" && !Array.isArray(v) ? v : null;

export function noteProgressConfirmed(code, account) {
  if (!code || !account || typeof account !== "object") return;
  confirmed.set(String(code), {
    studied: new Set(idList(account.studied)),
    favorites: new Set(idList(account.favorites)),
    studiedAt: { ...(atMap(account.studiedAt) || {}) },
  });
}

export function forgetProgressBaseline(code) {
  if (code) confirmed.delete(String(code));
}

export function getProgressBaseline(code) {
  return code ? confirmed.get(String(code)) || null : null;
}

/**
 * @param {object} account the signed-in account row as it stands locally
 * @param {string} [code] account code, used to look up the confirmed baseline
 * @returns {object|null} patch for accountPatch, or null when nothing changed
 */
export function progressPatchFromAccount(account, code) {
  if (!account || typeof account !== "object") return null;
  const patch = {};
  let any = false;

  for (const k of PROGRESS_PATCH_KEYS) {
    if (account[k] !== undefined) {
      patch[k] = account[k];
      any = true;
    }
  }

  const base = getProgressBaseline(code);
  const studied = idList(account.studied);
  const favorites = idList(account.favorites);
  const studiedAt = atMap(account.studiedAt);

  // Lists: replace when the server state is unknown, otherwise send the diff.
  const listPatch = (name, list, baseSet) => {
    if (!baseSet) {
      patch[name] = list;
      patch[`${name}Replace`] = true;
      any = true;
      return;
    }
    const add = list.filter((id) => !baseSet.has(id));
    const remove = [...baseSet].filter((id) => !list.includes(id));
    if (add.length) {
      patch[`${name}Add`] = add;
      any = true;
    }
    if (remove.length) {
      patch[`${name}Remove`] = remove;
      any = true;
    }
  };

  if (Array.isArray(account.studied)) listPatch("studied", studied, base && base.studied);
  if (Array.isArray(account.favorites)) listPatch("favorites", favorites, base && base.favorites);

  if (studiedAt) {
    if (!base) {
      patch.studiedAt = studiedAt;
      any = true;
    } else {
      // Only stamps that appeared or changed travel. A cleared stamp is
      // deliberately NOT sent: studiedAt is the record of which days the
      // person studied, and the streak is read from it, so un-marking a word
      // must not erase the day it was studied. The server keeps it, exactly as
      // it did before this change.
      const set = {};
      for (const [k, v] of Object.entries(studiedAt)) {
        if (base.studiedAt[k] !== v) set[k] = v;
      }
      if (Object.keys(set).length) {
        patch.studiedAtSet = set;
        any = true;
      }
    }
  }

  return any ? patch : null;
}
