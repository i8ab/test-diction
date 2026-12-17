/**
 * Account serialization for anything that leaves the server.
 *
 * Two fields must never reach a browser:
 *   - code          the write credential (it is also accepted as a password today)
 *   - passwordHash  the stored verifier
 *
 * Everything that needs to reference an account uses `publicId`, a stable
 * HMAC of the code. It is deterministic, so existing rows work without a data
 * migration, and it cannot be turned back into the code without the secret.
 */
import crypto from "node:crypto";

const PUBLIC_ID_LENGTH = 16;

/**
 * Key for the publicId HMAC, most specific first.
 *
 * `ACCOUNT_ID_HMAC_SECRET` is the intended variable. It cannot be named with a
 * public framework prefix such as PUBLIC_ or VITE_, because Vercel refuses to
 * store those as secret values, and this key must never be readable.
 * `PUBLIC_ID_SECRET` stays supported so an existing deployment keeps working,
 * and `SESSION_SECRET` is the last resort so a single-secret install still runs.
 *
 * Precedence matters for rotation: with a dedicated HMAC key set, rotating
 * SESSION_SECRET signs people out without changing any publicId.
 */
function idSecret() {
  return String(
    process.env.ACCOUNT_ID_HMAC_SECRET ||
      process.env.PUBLIC_ID_SECRET ||
      process.env.SESSION_SECRET ||
      ""
  );
}

/** Stable, non-reversible public identifier for an account. */
export function publicIdOf(account) {
  const code = account && typeof account.code === "string" ? account.code : "";
  if (!code) return "";
  const secret = idSecret();
  if (!secret) {
    // No secret configured: refuse to emit anything derived from the code.
    return "";
  }
  return crypto
    .createHmac("sha256", secret)
    .update(`account:${code}`)
    .digest("base64url")
    .slice(0, PUBLIC_ID_LENGTH);
}

/**
 * The opt-in leaderboard card.
 *
 * A card is the only study information another account can see, and only when
 * the owner switched sharing on: counts for one section, no word ids, no due
 * dates, no history. Anything unexpected in the stored object is dropped and
 * every number is clamped, so a malformed card cannot bloat a payload.
 */
export function sanitizeLeaderboardCard(card) {
  if (!card || typeof card !== "object" || Array.isArray(card)) return null;
  const sectionId = typeof card.sectionId === "string" ? card.sectionId.slice(0, 64) : "";
  if (!sectionId) return null;
  const clamp = (v) => {
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) return 0;
    return Math.min(Math.round(n), 100000);
  };
  const avg = Number(card.avgPct);
  const at = Number(card.at);
  return {
    sectionId,
    verified: clamp(card.verified),
    mastered: clamp(card.mastered),
    avgPct: Number.isFinite(avg) && avg >= 0 ? Math.min(Math.round(avg), 100) : null,
    at: Number.isFinite(at) && at > 0 ? Math.round(at) : null,
  };
}

const PROFILE_FIELDS = [
  "username",
  "name",
  "status",
  "role",
  "isAdmin",
  "gender",
  "birthDate",
  "path",
  "bacTrack",
  "bacGrade",
  "bacSpecialty",
  "avatar",
  "authProvider",
  "socialId",
  "email",
  "createdAt",
  "updatedAt",
  "banned",
  "blockedAt",
];

/**
 * The signed-in user's own progress. Every one of these has to travel with the
 * account row: the client stores them locally and merges on conflict, so a
 * field that never comes back is silently reset on every load — which wiped
 * studiedAt (SRS due dates), xp and achievements on each boot and re-granted
 * the same achievement notifications over and over.
 */
const PRIVATE_PROGRESS_FIELDS = [
  "progress",
  "studied",
  "studiedAt",
  "favorites",
  "srsStats",
  "srsDueAt",
  "srsBox",
  "srsCards",
  "xp",
  "xpHistory",
  "achievements",
  // The quiz count is read back from this list, so it has to travel with the
  // account row like the rest of the progress. It was missing here as well as
  // in the client's PROGRESS_KEYS: the client stopped sending it, and even a
  // stored list would have been stripped on the way back out.
  "quizHistory",
  // The to-do list travels with the account like the rest of his progress. It
  // is his own planning, so it is private: only the owner's own read includes
  // it, and the leaderboard card still carries none of it.
  "todos",
  // What he changed in the book's words: the ids he edited (with his version)
  // and the ones he deleted. A few hundred bytes, and the only part of the book
  // that is his, so it travels with his account like the rest of his progress.
  "bookOverlay",
  "todosDeleted",
  // The El-Moasser revision set: the questions and words imported on one device,
  // plus the tombstones for the ones deleted. They were stored but never came
  // back, because this list is a whitelist and they were not on it - so a second
  // device could never receive them.
  "elMoasser",
  "elMoasserDeleted",
];

const NEVER_EXPORTED = new Set([
  "code",
  "passwordHash",
  "password_hash",
  "actorCode",
  "actor_code",
  "progress",
  "studied",
  "favorites",
  "sessionId",
]);

/**
 * Public view of one account. Unknown keys are dropped, so a field added to the
 * stored object later cannot leak by accident.
 * @param {object|null} account
 * @param {{includePrivateProgress?: boolean}} [opts]
 */
export function sanitizeAccount(account, opts = {}) {
  if (!account || typeof account !== "object") return null;
  const out = { publicId: publicIdOf(account) };
  for (const key of PROFILE_FIELDS) {
    if (account[key] !== undefined) out[key] = account[key];
  }
  // Whether a password exists is not secret; the hash itself never leaves.
  out.hasPassword = Boolean(account.passwordHash);
  // Sharing is opt-in: no flag, no card. With the flag on, only the clamped
  // card travels, never srsStats or quizHistory.
  if (account.shareProgress === true) {
    const card = sanitizeLeaderboardCard(account.leaderboardCard);
    if (card) {
      out.shareProgress = true;
      out.leaderboardCard = card;
    }
  }
  if (opts.includePrivateProgress) {
    for (const key of PRIVATE_PROGRESS_FIELDS) {
      if (account[key] !== undefined) out[key] = account[key];
    }
  }
  const allowedPrivate = opts.includePrivateProgress
    ? new Set(PRIVATE_PROGRESS_FIELDS)
    : new Set();
  for (const key of Object.keys(out)) {
    if (NEVER_EXPORTED.has(key) && !allowedPrivate.has(key)) delete out[key];
  }
  return out;
}

/**
 * The account view the shipped client consumes today.
 *
 * It keeps `code` because the whole client data model still keys accounts by
 * code (vault, leaderboard, challenge, profile modals). What it never carries
 * is `passwordHash` or any session/actor field, and it adds `publicId` so the
 * client can migrate to that identifier one screen at a time.
 *
 * @param {object|null} account
 * @param {{includePrivateProgress?: boolean}} [opts]
 */
export function sanitizeAccountForClient(account, opts = {}) {
  if (!account || typeof account !== "object") return null;
  const out = { ...account };
  for (const key of NEVER_EXPORTED) {
    if (key === "code") continue;
    if (key === "progress" || key === "studied" || key === "favorites") {
      if (opts.includePrivateProgress) continue;
    }
    delete out[key];
  }
  out.publicId = publicIdOf(account);
  return out;
}

/** Client view of an account list. */
export function sanitizeAccountsForClient(accounts, opts = {}) {
  return (accounts || [])
    .map((a) => sanitizeAccountForClient(a, opts))
    .filter(Boolean);
}

/** Public view of an account list. */
export function sanitizeAccounts(accounts, opts = {}) {
  return (accounts || []).map((a) => sanitizeAccount(a, opts)).filter(Boolean);
}

/**
 * True when a response object still contains a credential field anywhere at the
 * top level. Used by tests and by the API as a last line of defence.
 */
export function containsCredentialFields(obj) {
  if (!obj || typeof obj !== "object") return false;
  return Object.keys(obj).some((k) => NEVER_EXPORTED.has(k));
}
