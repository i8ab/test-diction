/**
 * Server-side sessions.
 *
 * The account "code" is a secret, so it must never travel in a response and must
 * never be the thing that authorizes a request by itself. Instead the client
 * exchanges code + password once at /api/session, and from then on carries an
 * HMAC-signed, HttpOnly cookie. The signed payload holds the account code as
 * `sub`; it is never sent back to the browser in a body.
 *
 * Fails closed: with no SESSION_SECRET configured, no session can be minted or
 * verified, so protected routes reject.
 */
import crypto from "node:crypto";

export const SESSION_COOKIE = "tt_session";
// A session is short-lived on purpose: these tokens are stateless, so the only
// bound on a stolen cookie is its lifetime. The browser renews silently with
// its device token, which is why users do not notice.
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 12; // 12 hours
// A device token lets a signed-in device switch back to an account without
// storing the account code anywhere in the browser.
export const DEVICE_TOKEN_MAX_AGE_SECONDS = 60 * 60 * 24 * 120; // 120 days

function secret() {
  return String(process.env.SESSION_SECRET || "");
}

export function sessionConfigured() {
  return secret().length >= 16;
}

function b64url(input) {
  return Buffer.from(input).toString("base64url");
}

function mac(body) {
  return crypto.createHmac("sha256", secret()).update(body).digest("base64url");
}

/**
 * @param {{sub: string, role?: string, status?: string}} payload
 * @param {number} [now]
 * @returns {string} signed token
 */
export function signSession(payload, now = Date.now()) {
  if (!sessionConfigured()) throw new Error("SESSION_SECRET is not configured");
  const sub = payload && typeof payload.sub === "string" ? payload.sub : "";
  if (!sub) throw new Error("session payload needs sub");
  // kind: "session" (default) or "device". pwd: "ok" when the sign-in used a
  // real password, "code" when it only matched because the password equalled
  // the account code — such a session may only set a password.
  const kind = payload.kind === "device" ? "device" : "session";
  const maxAge =
    kind === "device" ? DEVICE_TOKEN_MAX_AGE_SECONDS : SESSION_MAX_AGE_SECONDS;
  const data = {
    sub,
    role: payload.role ? String(payload.role) : "",
    status: payload.status ? String(payload.status) : "",
    kind,
    pwd: payload.pwd === "code" ? "code" : "ok",
    // Session epoch: a password reset or a suspension increments the account's
    // counter, which invalidates every token minted before it.
    ep: Number.isFinite(Number(payload.ep)) ? Number(payload.ep) : 0,
    // How the session was opened: "password" or "google". A Google-verified
    // session already proved a factor, so it may set a first password.
    via: payload.via === "google" ? "google" : "password",
    // Nonce so two tokens minted in the same millisecond still differ.
    jti: crypto.randomBytes(9).toString("base64url"),
    iat: now,
    exp: now + maxAge * 1000,
  };
  const body = b64url(JSON.stringify(data));
  return `${body}.${mac(body)}`;
}

/**
 * @param {string} token
 * @param {number} [now]
 * @returns {{sub: string, role: string, status: string, iat: number, exp: number}|null}
 */
export function verifySession(token, now = Date.now()) {
  if (!sessionConfigured()) return null;
  if (typeof token !== "string" || token.length < 8) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, signature] = parts;
  const expected = mac(body);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  let data;
  try {
    data = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (!data || typeof data.sub !== "string" || !data.sub) return null;
  if (data.kind !== "device" && data.kind !== "session") return null;
  if (typeof data.exp !== "number" || data.exp <= now) return null;
  return data;
}

/**
 * Cookie attributes.
 *
 * - HttpOnly: script cannot read it.
 * - SameSite=Lax: not sent on cross-site POST/PUT, which is what blocks the
 *   classic CSRF write.
 * - Secure: only over https. It is dropped for a plain-http local run so the
 *   app can be exercised locally, and it is on everywhere else.
 * @param {string} token
 * @param {{secure?: boolean}} [opts]
 */
/** The account's current session epoch (0 for rows that predate it). */
export function sessionEpochOf(account) {
  const n = Number(account && account.sessionEpoch);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * Does this token still belong to the live account?
 *
 * A blocked account and any token minted before the last epoch bump are out.
 */
export function sessionMatchesAccount(session, account) {
  if (!session || !account) return false;
  if (String(account.status || "").toLowerCase() === "blocked") return false;
  return Number(session.ep || 0) === sessionEpochOf(account);
}

export function sessionCookie(token, opts = {}) {
  const secure = opts.secure === false ? "" : "; Secure";
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly${secure}; SameSite=Lax; Max-Age=${SESSION_MAX_AGE_SECONDS}`;
}

export function clearedSessionCookie(opts = {}) {
  const secure = opts.secure === false ? "" : "; Secure";
  return `${SESSION_COOKIE}=; Path=/; HttpOnly${secure}; SameSite=Lax; Max-Age=0`;
}

/** Was this request served over https? */
export function requestIsSecure(req) {
  const proto = String((req && req.headers && req.headers["x-forwarded-proto"]) || "")
    .split(",")[0]
    .trim()
    .toLowerCase();
  if (proto) return proto === "https";
  if (req && req.socket && req.socket.encrypted) return true;
  return process.env.NODE_ENV === "production";
}

/**
 * Reject a state-changing request that did not come from this origin.
 *
 * SameSite=Lax already withholds the cookie on cross-site writes; this is the
 * second lock, so a browser that does send it (or a proxy that rewrites the
 * header) still cannot drive a write.
 *
 * @returns {{ok: boolean, reason?: string}}
 */
export function sameOriginOk(req) {
  const headers = (req && req.headers) || {};
  const host = String(headers.host || "").toLowerCase();
  const origin = String(headers.origin || "");
  const site = String(headers["sec-fetch-site"] || "").toLowerCase();

  if (site === "cross-site") return { ok: false, reason: "cross_site" };
  if (!origin) return { ok: true }; // same-origin navigations and server calls
  let originHost = "";
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    return { ok: false, reason: "bad_origin" };
  }
  const extra = String(process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
    .map((s) => {
      try {
        return new URL(s).host.toLowerCase();
      } catch {
        return "";
      }
    })
    .filter(Boolean);
  if (originHost === host || extra.includes(originHost)) return { ok: true };
  return { ok: false, reason: "origin_mismatch" };
}

// ——— Short-lived identity assertion ———
// A verified Google identity has to reach /api/signup or a link request. Rather
// than trust identity fields from the body, the verifier signs them and the
// consumer checks the signature.

export const IDENTITY_ASSERTION_TTL_SECONDS = 10 * 60;

/**
 * @param {{provider: string, providerId: string, email?: string, name?: string, picture?: string}} identity
 */
export function signIdentityAssertion(identity, now = Date.now()) {
  if (!sessionConfigured()) throw new Error("SESSION_SECRET is not configured");
  const provider = String((identity && identity.provider) || "");
  const providerId = String((identity && identity.providerId) || "");
  if (!provider || !providerId) throw new Error("identity assertion needs provider and providerId");
  const data = {
    kind: "identity",
    provider,
    providerId,
    email: identity.email ? String(identity.email) : "",
    name: identity.name ? String(identity.name) : "",
    picture: identity.picture ? String(identity.picture) : "",
    iat: now,
    exp: now + IDENTITY_ASSERTION_TTL_SECONDS * 1000,
  };
  const body = b64url(JSON.stringify(data));
  return `${body}.${mac(body)}`;
}

/** @returns {object|null} verified identity, or null */
export function verifyIdentityAssertion(token, now = Date.now()) {
  if (!sessionConfigured()) return null;
  if (typeof token !== "string" || token.length < 8) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, signature] = parts;
  const expected = mac(body);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  let data;
  try {
    data = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (!data || data.kind !== "identity") return null;
  if (!data.provider || !data.providerId) return null;
  if (typeof data.exp !== "number" || data.exp <= now) return null;
  return data;
}

/** Read a cookie value out of a Cookie header without pulling in a dependency. */
export function readCookie(header, name) {
  const raw = typeof header === "string" ? header : "";
  if (!raw) return "";
  for (const part of raw.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    if (key !== name) continue;
    return decodeURIComponent(part.slice(eq + 1).trim());
  }
  return "";
}

/** Session payload for an incoming request, or null. */
export function sessionFromRequest(req, now = Date.now()) {
  const header = req && req.headers ? req.headers.cookie : "";
  return verifySession(readCookie(header, SESSION_COOKIE), now);
}
