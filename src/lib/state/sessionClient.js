/**
 * Client side of the server session.
 *
 * Sign-in happens on the server: the browser posts username + password to
 * /api/session, the server verifies the stored hash and returns an HttpOnly
 * cookie plus the caller's own public profile. The browser never receives an
 * account code or a password hash, for any account.
 *
 * There is no local fallback path. If the endpoint is unreachable the user is
 * told to retry, because the old client-side comparison is exactly the model
 * this replaced.
 */

const ENDPOINT = "/api/session";
const SIGNUP_ENDPOINT = "/api/signup";

async function postJson(url, body, init = {}) {
  return fetch(url, {
    ...init,
    body: JSON.stringify(body || {}),
    headers: { "Content-Type": "application/json", ...(init.headers || {}) },
    credentials: "same-origin",
    cache: "no-store",
  });
}

async function readJson(res) {
  try {
    return await res.json();
  } catch {
    return null;
  }
}

function unavailable(res) {
  return res.status === 404 || res.status === 501;
}

/**
 * @param {{username?: string, code?: string, password: string}} creds
 * @returns {Promise<{ok: boolean, account?: object|null, deviceToken?: string,
 *   recoveryRequired?: boolean, error?: string, status?: number, unavailable?: boolean}>}
 */
export async function loginWithServer(creds) {
  const username = String((creds && creds.username) || "").trim();
  const code = String((creds && creds.code) || "").trim();
  const password = String((creds && creds.password) || "");
  if ((!username && !code) || !password) {
    return { ok: false, error: "missing_credentials", status: 400 };
  }

  let res;
  try {
    res = await postJson(ENDPOINT, { username, code, password }, { method: "POST" });
  } catch {
    return { ok: false, error: "network", unavailable: true };
  }
  if (unavailable(res)) {
    return { ok: false, error: "endpoint_unavailable", status: res.status, unavailable: true };
  }

  const data = await readJson(res);
  if (!res.ok) {
    const errorCode = (data && data.error) || "sign_in_failed";
    return {
      ok: false,
      status: res.status,
      error: errorCode,
      // The refusal that means "this account needs a password reset". It has to
      // survive on the failure path, or the login form shows the generic
      // "wrong username or password" instead of the recovery instruction.
      recoveryRequired: errorCode === "recovery_required",
      sessionRevoked: errorCode === "session_revoked",
    };
  }
  return {
    ok: true,
    status: res.status,
    account: (data && data.account) || null,
    deviceToken: (data && data.deviceToken) || "",
    recoveryRequired: (data && data.error) === "recovery_required",
  };
}

/**
 * Sign back in on this device without a password, using the token issued at the
 * last successful sign-in for that account.
 * @param {string} deviceToken
 */
export async function resumeWithDeviceToken(deviceToken) {
  const token = String(deviceToken || "");
  if (!token) return { ok: false, error: "no_device_token", status: 400 };
  let res;
  try {
    res = await postJson(ENDPOINT, { deviceToken: token }, { method: "POST" });
  } catch {
    return { ok: false, error: "network", unavailable: true };
  }
  if (unavailable(res)) return { ok: false, error: "endpoint_unavailable", unavailable: true };
  const data = await readJson(res);
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      error: (data && (data.error || data.message)) || "resume_failed",
    };
  }
  return {
    ok: true,
    account: (data && data.account) || null,
    deviceToken: (data && data.deviceToken) || "",
  };
}

/**
 * Set a password for the signed-in account. `currentPassword` is only needed
 * when the session was opened with a real password (a restricted code-only
 * session can set one directly).
 */
export async function setPasswordWithServer({ currentPassword = "", newPassword }) {
  let res;
  try {
    res = await postJson(
      ENDPOINT,
      { currentPassword, newPassword: String(newPassword || "") },
      { method: "POST" }
    );
  } catch {
    return { ok: false, error: "network", unavailable: true };
  }
  const data = await readJson(res);
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      error: (data && (data.error || data.message)) || "password_not_saved",
    };
  }
  return {
    ok: true,
    account: (data && data.account) || null,
    deviceToken: (data && data.deviceToken) || "",
  };
}

/**
 * Create a pending account on the server. Never sends a role, a status or a
 * code. A social signup carries the assertion the verifier signed, never an
 * identity the page made up.
 */
export async function signupWithServer(payload) {
  let res;
  try {
    res = await postJson(SIGNUP_ENDPOINT, payload || {}, { method: "POST" });
  } catch {
    return { ok: false, error: "network", unavailable: true };
  }
  const data = await readJson(res);
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      error: (data && (data.error || data.message)) || "signup_failed",
    };
  }
  return { ok: true, status: (data && data.status) || "pending" };
}

/**
 * Link a provider identity to the signed-in account. The server verifies the
 * provider token itself; this only forwards it.
 * @param {{provider: string, credential: string}} p
 */
export async function linkWithServer({ provider = "google", credential = "" }) {
  let res;
  try {
    res = await postJson(
      "/api/auth",
      { action: "link", provider, credential },
      { method: "POST" }
    );
  } catch {
    return { ok: false, error: "network", unavailable: true };
  }
  const data = await readJson(res);
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      error: (data && (data.error || data.message)) || "link_failed",
    };
  }
  return { ok: true, account: (data && data.account) || null };
}

/**
 * Admin creates an account. The server mints the code and a temporary password
 * (returned once) so nothing here ever becomes a login credential.
 */
export async function adminCreateAccountWithServer({ username, name, role, password = "" }) {
  let res;
  try {
    res = await postJson(
      ENDPOINT,
      { action: "admin-create", username, name, role, password, ...(password ? {} : { generate: true }) },
      { method: "POST" }
    );
  } catch {
    return { ok: false, error: "network", unavailable: true };
  }
  const data = await readJson(res);
  if (!res.ok) {
    return { ok: false, status: res.status, error: (data && (data.error || data.message)) || "create_failed" };
  }
  return {
    ok: true,
    username: (data && data.username) || username,
    temporaryPassword: (data && data.temporaryPassword) || "",
  };
}

/** Admin resets an account's password. Every session it had is invalidated. */
export async function adminResetPasswordWithServer({ publicId, password = "" }) {
  let res;
  try {
    res = await postJson(
      ENDPOINT,
      { action: "admin-reset", publicId, password, ...(password ? { newPassword: password } : { generate: true }) },
      { method: "POST" }
    );
  } catch {
    return { ok: false, error: "network", unavailable: true };
  }
  const data = await readJson(res);
  if (!res.ok) {
    return { ok: false, status: res.status, error: (data && (data.error || data.message)) || "reset_failed" };
  }
  return { ok: true, temporaryPassword: (data && data.temporaryPassword) || "" };
}

/** Current session profile, or null when signed out. */
export async function fetchServerSession() {
  let res;
  try {
    res = await fetch(ENDPOINT, { credentials: "same-origin", cache: "no-store" });
  } catch {
    return { ok: false, unavailable: true, account: null };
  }
  if (res.status === 401) return { ok: false, account: null, signedOut: true };
  if (unavailable(res)) return { ok: false, unavailable: true, account: null };
  if (!res.ok) return { ok: false, account: null, status: res.status };
  const data = await readJson(res);
  return {
    ok: true,
    account: (data && data.account) || null,
  };
}

/** Clear the session cookie. */
export async function logoutServer() {
  try {
    const res = await postJson(ENDPOINT, {}, { method: "DELETE" });
    return res.ok;
  } catch {
    return false;
  }
}

/** True when this deployment actually has the session endpoint. */
export async function serverSessionAvailable() {
  const probe = await fetchServerSession();
  return !probe.unavailable;
}
