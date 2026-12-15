/**
 * Consolidated Auth endpoint (Hobby plan safe).
 *
 * Routes (via vercel.json rewrites OR query/body):
 *   POST /api/auth-google     → provider=google
 *   POST /api/auth-facebook   → provider=facebook (retired, 410)
 *   POST /api/login           → provider=legacy  (retired → 410)
 *
 * Direct call also supported:
 *   POST /api/auth?provider=google
 *   POST /api/auth?provider=google  { action: "link" }
 *
 * Google is the only live provider. The identity is always taken from a token
 * Google issued and we verified here; nothing in the request body can name a
 * provider id, an email or an account.
 */

import { rateLimit, clientIp } from "../lib/rateLimit.js";
import { beginApi, handleOptions, applyRateLimitHeaders } from "../lib/apiBootstrap.js";
import {
  loadAccountsDataOnly,
  loadOneAccount,
  updateAccountFields,
} from "../lib/jsonbinDb.js";
import { sanitizeAccount, publicIdOf } from "../lib/accountSanitize.js";
import {
  signSession,
  sessionCookie,
  sessionConfigured,
  signIdentityAssertion,
  sessionFromRequest,
  sessionMatchesAccount,
  sessionEpochOf,
  requestIsSecure,
  sameOriginOk,
} from "../lib/session.js";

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

function getProvider(req) {
  // The client calls /api/auth-google (a rewrite to this file). If the platform
  // did not add ?provider=, the path still says which provider it is.
  const path = String((req && req.url) || "");
  if (/\/auth-google\b/.test(path)) return "google";
  if (/\/auth-facebook\b/.test(path)) return "facebook";
  if (/\/login\b/.test(path)) return "legacy";
  const q = req.query?.provider;
  if (typeof q === "string" && q.trim()) return q.trim().toLowerCase();
  if (Array.isArray(q) && q[0]) return String(q[0]).trim().toLowerCase();
  const body = parseBody(req);
  if (body && typeof body.provider === "string" && body.provider.trim()) {
    return body.provider.trim().toLowerCase();
  }
  return "";
}

const GOOGLE_TOKENINFO_URL = "https://oauth2.googleapis.com/tokeninfo";

/**
 * Which Google token verifier to call.
 *
 * Production always gets Google's own endpoint. `GOOGLE_TOKENINFO_URL` is a
 * local-testing seam: it needs ALLOW_FAKE_GOOGLE=1 *and* a non-production
 * process, so a stray variable in a deployed build cannot redirect verification.
 */
export function resolveTokenInfoUrl(env = process.env) {
  const deployed =
    String(env.VERCEL_ENV || "").toLowerCase() === "production" ||
    String(env.NODE_ENV || "").toLowerCase() === "production";
  const override = String(env.GOOGLE_TOKENINFO_URL || "").trim();
  const allowed = env.ALLOW_FAKE_GOOGLE === "1";
  if (deployed || !override || !allowed) return GOOGLE_TOKENINFO_URL;
  return override;
}

/**
 * Verify the Google ID token in the request.
 * @returns {Promise<{ok: true, profile: object} | {ok: false, status: number, body: object}>}
 */
async function verifyGoogleCredential(req) {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) {
    return {
      ok: false,
      status: 503,
      body: { ok: false, error: "google_not_configured" },
    };
  }

  const credential = parseBody(req).credential;
  if (!credential || typeof credential !== "string") {
    return { ok: false, status: 400, body: { ok: false, error: "missing_credential" } };
  }

  let payload;
  try {
    const tokenInfoUrl = resolveTokenInfoUrl();
    const r = await fetch(
      `${tokenInfoUrl}?id_token=${encodeURIComponent(credential)}`
    );
    if (!r.ok) {
      return { ok: false, status: 401, body: { ok: false, error: "invalid_token" } };
    }
    payload = await r.json();
  } catch {
    return { ok: false, status: 502, body: { ok: false, error: "google_unreachable" } };
  }

  if (payload.aud !== clientId) {
    return { ok: false, status: 401, body: { ok: false, error: "wrong_audience" } };
  }
  if (payload.email_verified !== "true" && payload.email_verified !== true) {
    return { ok: false, status: 401, body: { ok: false, error: "email_not_verified" } };
  }
  if (!payload.sub || typeof payload.sub !== "string") {
    return { ok: false, status: 401, body: { ok: false, error: "invalid_token" } };
  }

  return {
    ok: true,
    profile: {
      providerId: payload.sub,
      email: String(payload.email || ""),
      name: payload.name || String(payload.email || "").split("@")[0],
      picture: payload.picture || null,
    },
  };
}

/** Sign in with a verified Google identity, or say that a signup is needed. */
async function handleGoogle(req, res) {
  const result = await verifyGoogleCredential(req);
  if (!result.ok) return res.status(result.status).json(result.body);

  const { profile } = result;

  // Signed proof of the identity, so /api/signup and the link action can bind
  // it without trusting any field the caller sends.
  let identityAssertion = "";
  if (sessionConfigured()) {
    identityAssertion = signIdentityAssertion({
      provider: "google",
      providerId: profile.providerId,
      email: profile.email,
      name: profile.name,
      picture: profile.picture || "",
    });
  }

  const accounts = await loadAccountsDataOnly();
  const match = accounts.find((a) => {
    if (!a) return false;
    const sid = a.socialId != null ? String(a.socialId) : "";
    if (!sid || sid !== String(profile.providerId)) return false;
    return !a.authProvider || a.authProvider === "google";
  });

  if (!match) {
    return res.status(200).json({
      ok: true,
      needsSignup: true,
      profile,
      identityAssertion,
    });
  }

  const status = String(match.status || "").toLowerCase();
  if (status === "blocked" || status === "rejected" || status === "pending") {
    return res.status(403).json({ ok: false, error: status });
  }
  if (!sessionConfigured()) {
    return res.status(503).json({ ok: false, error: "sessions_not_configured" });
  }

  const token = signSession({
    sub: match.code,
    role: match.role,
    status: match.status,
    ep: sessionEpochOf(match),
    via: "google",
  });
  res.setHeader("Set-Cookie", sessionCookie(token, { secure: requestIsSecure(req) }));
  const deviceToken = signSession({
    sub: match.code,
    role: match.role,
    status: match.status,
    kind: "device",
    ep: sessionEpochOf(match),
  });

  return res.status(200).json({
    ok: true,
    profile,
    account: sanitizeAccount(match, { includePrivateProgress: true }),
    deviceToken,
    identityAssertion,
  });
}

/**
 * Bind a verified Google identity to the account in the caller's session.
 * The identity comes from the token verified in this same request.
 */
async function handleLink(req, res, rid) {
  const session = sessionFromRequest(req);
  if (!session || session.kind !== "session") {
    return res.status(401).json({ ok: false, error: "sign_in_required", requestId: rid });
  }
  const account = await loadOneAccount(session.sub);
  if (!account || !sessionMatchesAccount(session, account)) {
    return res.status(401).json({ ok: false, error: "sign_in_required", requestId: rid });
  }

  const result = await verifyGoogleCredential(req);
  if (!result.ok) {
    return res.status(result.status).json({ ...result.body, requestId: rid });
  }
  const { profile } = result;

  const accounts = await loadAccountsDataOnly();
  const taken = accounts.find(
    (a) =>
      a &&
      a.code !== account.code &&
      a.socialId &&
      String(a.socialId) === String(profile.providerId)
  );
  if (taken) {
    return res.status(409).json({
      ok: false,
      error: "identity_in_use",
      message: "This Google account is already linked to another account.",
      requestId: rid,
    });
  }

  try {
    const updated = await updateAccountFields(account.code, {
      authProvider: "google",
      socialId: String(profile.providerId),
      email: profile.email || "",
    });
    return res.status(200).json({
      ok: true,
      account: sanitizeAccount(updated, { includePrivateProgress: true }),
      publicId: publicIdOf(updated),
      requestId: rid,
    });
  } catch {
    return res.status(503).json({ ok: false, error: "link_failed", requestId: rid });
  }
}

async function handleFacebook(req, res) {
  return res.status(410).json({
    ok: false,
    error: "Facebook sign-in has been removed from this application.",
  });
}

async function handleLegacy(req, res) {
  return res.status(410).json({
    ok: false,
    error: "Access-code login was removed. Sign in at /api/session.",
  });
}

export default async function handler(req, res) {
  const { rid } = beginApi(req, res);
  if (handleOptions(req, res)) return;

  res.setHeader("Allow", "POST, OPTIONS");
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method not allowed", requestId: rid });
  }

  const origin = sameOriginOk(req);
  if (!origin.ok) {
    return res.status(403).json({ ok: false, error: "bad_origin", reason: origin.reason, requestId: rid });
  }

  const ip = clientIp(req);
  const rl = await rateLimit(`auth:${ip}`, { limit: 20, windowMs: 60_000, sensitive: true });
  applyRateLimitHeaders(res, rl);
  if (!rl.allowed) {
    res.setHeader("Retry-After", "60");
    return res.status(429).json({
      ok: false,
      error: "Too many sign-in attempts. Please wait a minute and try again.",
      requestId: rid,
    });
  }

  const body = parseBody(req);
  const action = String(body.action || "").toLowerCase();
  if (action === "link") {
    const provider = getProvider(req) || "google";
    if (provider !== "google") {
      return res.status(410).json({ ok: false, error: "unsupported_provider", requestId: rid });
    }
    return handleLink(req, res, rid);
  }

  const provider = getProvider(req);
  switch (provider) {
    case "google":
      return handleGoogle(req, res);
    case "facebook":
      return handleFacebook(req, res);
    case "legacy":
    case "login":
      return handleLegacy(req, res);
    default:
      return res.status(400).json({
        ok: false,
        error: 'Missing or invalid provider. Use "google".',
      });
  }
}
