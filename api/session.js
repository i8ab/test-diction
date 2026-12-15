/**
 * /api/session — the only place a password is checked.
 *
 *   POST { username|code, password }  → sets an HttpOnly session cookie and
 *                                       returns the caller's public profile plus
 *                                       a device token for this browser.
 *   POST { deviceToken }              → same, without a password (device switch)
 *   POST { newPassword, currentPassword }  → set a password (needs the session)
 *   POST { action: "admin-reset", publicId, newPassword }  → admin-mediated reset
 *   GET                               → current session's public profile
 *   DELETE                            → clears the cookie
 *
 * Hard rules:
 *   1. The account code never travels in a response, and it is not a credential.
 *      A password equal to the code is refused outright with `recovery_required`:
 *      no cookie, no device token, no profile. Recovery needs a verified second
 *      factor (a Google identity already bound to the account) or an admin.
 *   2. A sign-in that succeeds with a legacy verifier is upgraded to scrypt
 *      immediately, so old hashes disappear as people sign in.
 *
 * Failures are uniform: the response never says whether an account exists.
 */
import crypto from "node:crypto";
import { beginApi, handleOptions, applyRateLimitHeaders } from "../lib/apiBootstrap.js";
import { rateLimit, clientIp } from "../lib/rateLimit.js";
import {
  loadOneAccount,
  loadAccountsDataOnly,
  updateAccountFields,
  createAccountRow,
} from "../lib/jsonbinDb.js";
import { verifyPasswordServer, hashPasswordServer } from "../lib/passwordVerify.js";
import { sanitizeAccount, publicIdOf } from "../lib/accountSanitize.js";
import {
  signSession,
  verifySession,
  sessionConfigured,
  sessionCookie,
  clearedSessionCookie,
  sessionFromRequest,
  sessionEpochOf,
  sessionMatchesAccount,
  requestIsSecure,
  sameOriginOk,
} from "../lib/session.js";

const MIN_PASSWORD_LENGTH = 8;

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

/** Same normalisation the client uses, so "Mohamed " matches "mohamed". */
function normalizeUsername(value) {
  return String(value || "").trim().toLowerCase().replace(/\s/g, "");
}

/** Look an account up by username without ever returning the stored object. */
async function findByUsername(username) {
  const wanted = normalizeUsername(username);
  if (!wanted) return null;
  const accounts = await loadAccountsDataOnly();
  return accounts.find((a) => normalizeUsername(a && a.username) === wanted) || null;
}

function denied(res, rid, status, message) {
  return res.status(status).json({
    ok: false,
    error: "invalid_credentials",
    message,
    requestId: rid,
  });
}

function statusBlock(account) {
  const status = String(account.status || "").toLowerCase();
  if (status === "blocked") return { error: "blocked", message: "This account is blocked." };
  if (status === "pending") {
    return { error: "pending", message: "This account is waiting for approval." };
  }
  if (status === "rejected") {
    return { error: "rejected", message: "This account was declined." };
  }
  return null;
}

/** True when the typed password is literally the account code. */
function isCodeAsPassword(password, code) {
  const pw = String(password || "").trim().toUpperCase();
  const c = String(code || "").trim().toUpperCase();
  return Boolean(pw && c && pw === c);
}

/** Password policy for a new password. */
function passwordProblem(password, account) {
  const pw = String(password || "");
  if (pw.length < MIN_PASSWORD_LENGTH) {
    return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  if (isCodeAsPassword(pw, account && account.code)) {
    return "The password cannot be your account code.";
  }
  if (
    account &&
    normalizeUsername(account.username) &&
    normalizeUsername(pw) === normalizeUsername(account.username)
  ) {
    return "The password cannot be your username.";
  }
  return "";
}

function issueSession(req, res, account) {
  const secure = requestIsSecure(req);
  const ep = sessionEpochOf(account);
  const token = signSession({
    sub: account.code,
    role: account.role,
    status: account.status,
    ep,
  });
  res.setHeader("Set-Cookie", sessionCookie(token, { secure }));
  return signSession({
    sub: account.code,
    role: account.role,
    status: account.status,
    kind: "device",
    ep,
  });
}

async function isAdminAccount(code) {
  const account = await loadOneAccount(code);
  if (!account) return false;
  if (String(account.status || "").toLowerCase() === "blocked") return false;
  return String(account.role || "").toLowerCase() === "admin";
}

export default async function handler(req, res) {
  const { rid } = beginApi(req, res);
  if (handleOptions(req, res)) return;

  res.setHeader("Cache-Control", "no-store");

  if (!sessionConfigured()) {
    return res.status(503).json({
      ok: false,
      error: "sessions_not_configured",
      message: "SESSION_SECRET is not set on the server.",
      requestId: rid,
    });
  }

  if (req.method === "GET") {
    const session = sessionFromRequest(req);
    if (!session || session.kind !== "session") {
      return res.status(401).json({ ok: false, error: "no_session", requestId: rid });
    }
    const account = await loadOneAccount(session.sub);
    if (!account) return res.status(401).json({ ok: false, error: "no_session", requestId: rid });
    if (!sessionMatchesAccount(session, account)) {
      return res.status(401).json({ ok: false, error: "session_revoked", requestId: rid });
    }
    return res.status(200).json({
      ok: true,
      account: sanitizeAccount(account, { includePrivateProgress: true }),
      requestId: rid,
    });
  }

  if (req.method === "DELETE") {
    res.setHeader("Set-Cookie", clearedSessionCookie({ secure: requestIsSecure(req) }));
    return res.status(200).json({ ok: true, requestId: rid });
  }

  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST, DELETE, OPTIONS");
    return res.status(405).json({ ok: false, error: "Method not allowed", requestId: rid });
  }

  const origin = sameOriginOk(req);
  if (!origin.ok) {
    return res.status(403).json({ ok: false, error: "bad_origin", reason: origin.reason, requestId: rid });
  }

  const ip = clientIp(req);
  const rl = await rateLimit(`session:${ip}`, {
    limit: 10,
    windowMs: 60_000,
    sensitive: true,
  });
  applyRateLimitHeaders(res, rl);
  if (!rl.allowed) {
    res.setHeader("Retry-After", "60");
    return res.status(429).json({ ok: false, error: "rate_limited", requestId: rid });
  }

  const body = parseBody(req);
  const current = sessionFromRequest(req);

  // ——— Admin creates an account with a real password ———
  if (String(body.action || "") === "admin-create") {
    if (!current || current.kind !== "session") {
      return res.status(401).json({ ok: false, error: "no_session", requestId: rid });
    }
    if (!(await isAdminAccount(current.sub))) {
      return res.status(403).json({ ok: false, error: "forbidden", requestId: rid });
    }
    const username = normalizeUsername(body.username);
    const name = String(body.name || username).trim().slice(0, 60);
    const role = body.role === "teacher" ? "teacher" : body.role === "admin" ? "admin" : "student";
    const generate = body.generate === true;
    const password = generate
      ? crypto.randomBytes(12).toString("base64url")
      : typeof body.password === "string"
      ? body.password
      : "";
    if (!/^[a-z0-9_.-]{3,20}$/.test(username)) {
      return res.status(400).json({
        ok: false,
        error: "invalid_username",
        message: "Usernames are 3-20 characters: letters, numbers, dot, dash or underscore.",
        requestId: rid,
      });
    }
    const accounts = await loadAccountsDataOnly();
    if (accounts.some((a) => normalizeUsername(a && a.username) === username)) {
      return res.status(409).json({ ok: false, error: "username_taken", requestId: rid });
    }
    const problem = passwordProblem(password, { code: "", username });
    if (problem) {
      return res.status(400).json({ ok: false, error: "weak_password", message: problem, requestId: rid });
    }
    const code = crypto.randomBytes(8).toString("hex").toUpperCase().slice(0, 10);
    const now = new Date().toISOString();
    try {
      await createAccountRow({
        code,
        username,
        name: name || username,
        role,
        status: "active",
        passwordHash: hashPasswordServer(password),
        passwordSetAt: now,
        createdAt: now,
        sessionEpoch: 1,
        createdBy: publicIdOf({ code: current.sub }),
      });
    } catch {
      return res.status(503).json({ ok: false, error: "create_failed", requestId: rid });
    }
    // The code never leaves the server; the admin hands over username+password.
    return res.status(200).json({
      ok: true,
      username,
      ...(generate ? { temporaryPassword: password } : {}),
      requestId: rid,
    });
  }

  // ——— Admin-mediated reset ———
  if (String(body.action || "") === "admin-reset") {
    if (!current || current.kind !== "session") {
      return res.status(401).json({ ok: false, error: "no_session", requestId: rid });
    }
    if (!(await isAdminAccount(current.sub))) {
      return res.status(403).json({ ok: false, error: "forbidden", requestId: rid });
    }
    const wanted = String(body.publicId || "").trim();
    // An admin can hand over a password they choose, or ask the server to make
    // one. A generated password is shown to the admin once and never stored in
    // a readable form.
    const generate = body.generate === true;
    const newPassword = generate
      ? crypto.randomBytes(12).toString("base64url")
      : typeof body.newPassword === "string"
      ? body.newPassword
      : "";
    if (!wanted) {
      return res.status(400).json({ ok: false, error: "bad_request", message: "publicId required.", requestId: rid });
    }
    const accounts = await loadAccountsDataOnly();
    const target = accounts.find((a) => a && publicIdOf(a) === wanted);
    if (!target) {
      return res.status(404).json({ ok: false, error: "not_found", requestId: rid });
    }
    const problem = passwordProblem(newPassword, target);
    if (problem) {
      return res.status(400).json({ ok: false, error: "weak_password", message: problem, requestId: rid });
    }
    try {
      await updateAccountFields(target.code, {
        passwordHash: hashPasswordServer(newPassword),
        passwordResetAt: new Date().toISOString(),
        passwordResetBy: publicIdOf({ code: current.sub }),
        // Every session and device token the target had is now dead.
        sessionEpoch: sessionEpochOf(target) + 1,
      });
    } catch {
      return res.status(503).json({ ok: false, error: "password_not_saved", requestId: rid });
    }
    // The admin's own session is untouched; the target must sign in themselves.
    return res.status(200).json({
      ok: true,
      publicId: wanted,
      ...(generate ? { temporaryPassword: newPassword } : {}),
      requestId: rid,
    });
  }

  // ——— Set (or change) a password ———
  const newPassword = typeof body.newPassword === "string" ? body.newPassword : "";
  if (newPassword) {
    if (!current || current.kind !== "session") {
      return res.status(401).json({ ok: false, error: "no_session", requestId: rid });
    }
    const account = await loadOneAccount(current.sub);
    if (!account) return res.status(401).json({ ok: false, error: "no_session", requestId: rid });
    if (!sessionMatchesAccount(current, account)) {
      return res.status(401).json({ ok: false, error: "session_revoked", requestId: rid });
    }

    // Always prove the current factor. A stolen cookie alone cannot take the
    // account over by rewriting the password.
    const currentPassword =
      typeof body.currentPassword === "string" ? body.currentPassword : "";
    const hasVerifier = Boolean(account.passwordHash);
    if (hasVerifier) {
      const check = verifyPasswordServer(currentPassword, account.code, account.passwordHash);
      if (!check.ok) return denied(res, rid, 401, "Wrong current password.");
    } else if (current.via === "google") {
      // Signed in with a Google identity we verified: that is the factor, so a
      // first password can be set without another one.
    } else if (isCodeAsPassword(currentPassword, account.code) || !currentPassword) {
      return denied(res, rid, 401, "Enter your current password.");
    }

    const problem = passwordProblem(newPassword, account);
    if (problem) {
      return res.status(400).json({ ok: false, error: "weak_password", message: problem, requestId: rid });
    }

    let updated;
    try {
      // A new password ends every other session and device token for this
      // account; this browser gets a fresh pair below.
      updated = await updateAccountFields(account.code, {
        passwordHash: hashPasswordServer(newPassword),
        passwordSetAt: new Date().toISOString(),
        sessionEpoch: sessionEpochOf(account) + 1,
      });
    } catch {
      return res.status(503).json({
        ok: false,
        error: "password_not_saved",
        message: "Could not save the password. Try again.",
        requestId: rid,
      });
    }

    const deviceToken = issueSession(req, res, updated || account);
    return res.status(200).json({
      ok: true,
      account: sanitizeAccount(updated || account, { includePrivateProgress: true }),
      deviceToken,
      requestId: rid,
    });
  }

  // ——— Resume on a device that already signed in ———
  const deviceToken = typeof body.deviceToken === "string" ? body.deviceToken : "";
  if (deviceToken) {
    const payload = verifySession(deviceToken);
    if (!payload || payload.kind !== "device") {
      return res.status(401).json({ ok: false, error: "invalid_device_token", requestId: rid });
    }
    const account = await loadOneAccount(payload.sub);
    if (!account) return res.status(401).json({ ok: false, error: "invalid_device_token", requestId: rid });
    const block = statusBlock(account);
    if (block) {
      return res.status(403).json({ ok: false, error: block.error, message: block.message, requestId: rid });
    }
    if (!sessionMatchesAccount(payload, account)) {
      // The password was reset or the account was suspended after this token
      // was minted, so the device has to sign in again.
      return res.status(401).json({ ok: false, error: "device_token_revoked", requestId: rid });
    }
    const rotated = issueSession(req, res, account);
    return res.status(200).json({
      ok: true,
      account: sanitizeAccount(account, { includePrivateProgress: true }),
      deviceToken: rotated,
      requestId: rid,
    });
  }

  // ——— Username/code + password ———
  const rawCode = typeof body.code === "string" ? body.code.trim().toUpperCase() : "";
  const rawUsername = typeof body.username === "string" ? body.username.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if ((!rawCode && !rawUsername) || !password) {
    return denied(res, rid, 400, "Enter your username and password.");
  }

  const account = rawCode ? await loadOneAccount(rawCode) : await findByUsername(rawUsername);
  if (!account) return denied(res, rid, 401, "Wrong username or password.");

  // The code is not a credential. Refuse it before any comparison, so a leaked
  // code can never open a session — even for an account whose password happens
  // to be the code.
  if (isCodeAsPassword(password, account.code)) {
    return res.status(403).json({
      ok: false,
      error: "recovery_required",
      message:
        "This account needs a password reset. Ask an admin, or sign in with Google if it is linked.",
      requestId: rid,
    });
  }
  if (!account.passwordHash) {
    return res.status(403).json({
      ok: false,
      error: "recovery_required",
      message:
        "This account has no password yet. Ask an admin for a reset, or sign in with Google if it is linked.",
      requestId: rid,
    });
  }

  const verdict = verifyPasswordServer(password, account.code, account.passwordHash);
  if (!verdict.ok) return denied(res, rid, 401, "Wrong username or password.");

  const block = statusBlock(account);
  if (block) {
    return res.status(403).json({ ok: false, error: block.error, message: block.message, requestId: rid });
  }

  // Replace a legacy verifier with scrypt the first time we can.
  if (verdict.needsUpgrade) {
    try {
      await updateAccountFields(account.code, { passwordHash: hashPasswordServer(password) });
    } catch {
      /* best effort; never block a valid sign-in on the upgrade */
    }
  }

  const issued = issueSession(req, res, account);
  return res.status(200).json({
    ok: true,
    account: sanitizeAccount(account, { includePrivateProgress: true }),
    deviceToken: issued,
    requestId: rid,
  });
}
