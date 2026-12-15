/**
 * /api/signup — create a pending account.
 *
 * The browser no longer writes the account table to sign up. It posts the
 * fields it knows; the server mints the account code, hashes the password and
 * stores the row as `pending`, so a signup can never choose its own role,
 * status, progress or code.
 *
 * Rate limited per IP because it is the only unauthenticated write.
 */
import crypto from "node:crypto";
import { beginApi, handleOptions, applyRateLimitHeaders } from "../lib/apiBootstrap.js";
import { rateLimit, clientIp } from "../lib/rateLimit.js";
import {
  loadAccountsDataOnly,
  loadVersionOnly,
  bumpVersion,
  upsertAccountRow,
} from "../lib/jsonbinDb.js";
import { hashPasswordServer } from "../lib/passwordVerify.js";
import { verifyIdentityAssertion, sameOriginOk } from "../lib/session.js";

const MIN_PASSWORD_LENGTH = 8;
const USERNAME_RE = /^[a-z0-9_.-]{3,20}$/;

const PROFILE_KEYS = [
  "name",
  "gender",
  "birthDate",
  "path",
  "bacTrack",
  "bacGrade",
  "bacSpecialty",
  "avatar",
];

function parseBody(req) {
  let body = req.body;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      body = null;
    }
  }
  return body && typeof body === "object" ? body : {};
}

function normalizeUsername(value) {
  return String(value || "").trim().toLowerCase().replace(/\s/g, "");
}

/** Short, unguessable account code. Uppercase so it reads like the old ones. */
function newAccountCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.randomBytes(8);
  let out = "";
  for (const b of bytes) out += alphabet[b % alphabet.length];
  return out;
}

function bad(res, rid, status, error, message) {
  return res.status(status).json({ ok: false, error, message, requestId: rid });
}

export default async function handler(req, res) {
  const { rid } = beginApi(req, res);
  if (handleOptions(req, res)) return;

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST, OPTIONS");
    return bad(res, rid, 405, "method_not_allowed", "Use POST.");
  }

  const origin = sameOriginOk(req);
  if (!origin.ok) {
    return bad(res, rid, 403, "bad_origin", "Cross-site signup is not allowed.");
  }

  const ip = clientIp(req);
  const rl = await rateLimit(`signup:${ip}`, {
    limit: 5,
    windowMs: 60 * 60_000,
    sensitive: true,
  });
  applyRateLimitHeaders(res, rl);
  if (!rl.allowed) {
    res.setHeader("Retry-After", "600");
    return bad(res, rid, 429, "rate_limited", "Too many signups from this connection. Try later.");
  }

  const body = parseBody(req);
  const username = normalizeUsername(body.username);
  const password = typeof body.password === "string" ? body.password : "";
  // A Google signup has no password: the identity is the credential, and the
  // account is created without a verifier. They can set a password later.
  // A social signup must present the assertion our own verifier signed after
  // checking the Google token. Provider ids, emails and names in the body are
  // ignored, so nobody can create an account already bound to someone's Google
  // identity.
  const identity = body.identityAssertion
    ? verifyIdentityAssertion(String(body.identityAssertion))
    : null;
  const socialProvider = identity && identity.provider === "google" ? "google" : "";
  const socialId = identity ? String(identity.providerId) : "";
  const isSocial = Boolean(socialProvider && socialId);
  if (body.identityAssertion && !identity) {
    return bad(res, rid, 401, "invalid_identity_assertion", "Verify with Google again.");
  }

  if (!USERNAME_RE.test(username)) {
    return bad(
      res,
      rid,
      400,
      "invalid_username",
      "Usernames are 3-20 characters: letters, numbers, dot, dash or underscore."
    );
  }
  if (!isSocial && password.length < MIN_PASSWORD_LENGTH) {
    return bad(res, rid, 400, "weak_password", `Use at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  if (password && normalizeUsername(password) === username) {
    return bad(res, rid, 400, "weak_password", "The password cannot be your username.");
  }

  try {
    const accounts = await loadAccountsDataOnly();
    const taken = accounts.some((a) => normalizeUsername(a && a.username) === username);
    if (taken) {
      // Same shape as success would be friendlier, but the client already shows
      // "username taken" and hiding it would block the user for no benefit.
      return bad(res, rid, 409, "username_taken", "That username is already taken.");
    }

    const code = newAccountCode();
    const now = new Date().toISOString();
    const account = {
      code,
      username,
      name: String(body.name || username).trim().slice(0, 60) || username,
      role: "student",
      status: "pending",
      createdAt: now,
      updatedAt: now,
      ...(password
        ? { passwordHash: hashPasswordServer(password, code), passwordSetAt: now }
        : {}),
      ...(isSocial
        ? {
            authProvider: socialProvider,
            socialId,
            ...(identity.email ? { email: identity.email } : {}),
          }
        : {}),
    };
    for (const key of PROFILE_KEYS) {
      if (typeof body[key] === "string" && body[key].trim()) {
        account[key] = body[key].trim().slice(0, 200);
      }
    }

    await upsertAccountRow(account);
    try {
      const version = await loadVersionOnly();
      await bumpVersion(version + 1);
    } catch {
      /* version bump is advisory; the row is what matters */
    }

    return res.status(200).json({
      ok: true,
      status: "pending",
      message: "Account created. An admin has to approve it before you can sign in.",
      requestId: rid,
    });
  } catch (err) {
    return bad(res, rid, 503, "signup_unavailable", "Could not create the account. Try again.");
  }
}
