/**
 * Server-side ownership / authorization for /api/jsonbin writes.
 * No JWT — actor is identified by body.actorCode and loaded from DB.
 * Role and status always come from the stored account record.
 */

/**
 * @param {object|null} account - account data from DB
 * @returns {boolean}
 */
export function isStaff(account) {
  if (!account || typeof account !== "object") return false;
  const role = String(account.role || "").toLowerCase();
  if (role === "admin" || role === "teacher") return true;
  if (account.isAdmin === true) return true;
  return false;
}

/**
 * Active (or staff) accounts may write. Blocked cannot. Pending cannot write
 * privileged paths; signup uses the public accounts-merge path instead.
 * @param {object|null} account
 */
export function canAct(account) {
  if (!account || typeof account !== "object") return false;
  const st = String(account.status || "").toLowerCase();
  if (st === "blocked") return false;
  if (st === "active") return true;
  // Staff flagged active elsewhere; treat missing status as active for legacy rows
  if (!st && isStaff(account)) return true;
  if (!st) return true;
  return false;
}

/**
 * Standard 403 body.
 * @param {string} message
 */
export function forbiddenPayload(message) {
  return {
    ok: false,
    error: "forbidden",
    message: message || "You are not allowed to perform this action.",
  };
}

/**
 * Standard 400 body.
 */
export function badRequestPayload(message, error = "bad_request") {
  return {
    ok: false,
    error,
    message: message || "Invalid request.",
  };
}

/**
 * Standard 404 body.
 */
export function notFoundPayload(message) {
  return {
    ok: false,
    error: "not_found",
    message: message || "Not found.",
  };
}

/**
 * Resolve actor from body.actorCode using the provided loader.
 * @param {object} body
 * @param {(code: string) => Promise<object|null>} loadOneAccount
 */
export async function resolveActor(body, loadOneAccount) {
  const code = String(
    (body && (body.actorCode || body.actor_code)) || ""
  ).trim();
  if (!code) return { actor: null, actorCode: "" };
  const actor = await loadOneAccount(code);
  return { actor, actorCode: code };
}

/**
 * Authorization decision for a write scope.
 * @returns {{ ok: true, actor: object|null, actorCode: string, staff: boolean }
 *   | { ok: false, status: number, payload: object }}
 */
export async function authorizeWrite(scope, body, loadOneAccount) {
  const scoped = String(scope || "").toLowerCase();
  const { actor, actorCode } = await resolveActor(body, loadOneAccount);
  const staff = isStaff(actor) && canAct(actor);

  // Privileged staff-only scopes
  if (
    scoped === "accountstatus" ||
    scoped === "accountdelete" ||
    scoped === "settingspatch" ||
    scoped === "logsreplace" ||
    // Stamping ownership on rows nobody owns rewrites other people's rows, so
    // it is staff work, not something any signed-in user may call.
    scoped === "entriesclaimorphans"
  ) {
    if (!staff) {
      return {
        ok: false,
        status: 403,
        payload: forbiddenPayload(
          "Admin or teacher account required for this action."
        ),
      };
    }
    return { ok: true, actor, actorCode, staff: true };
  }

  // accountPatch: own account OR staff. `body.code` is already resolved from a
  // publicId by the caller, so the comparison below stays code-to-code.
  if (scoped === "accountpatch") {
    const target = String((body && body.code) || "").trim();
    if (!actorCode || !actor || !canAct(actor)) {
      return {
        ok: false,
        status: 403,
        payload: forbiddenPayload(
          "Sign in required to update an account."
        ),
      };
    }
    if (staff) return { ok: true, actor, actorCode, staff: true };
    if (target && target === actorCode) {
      return { ok: true, actor, actorCode, staff: false };
    }
    return {
      ok: false,
      status: 403,
      payload: forbiddenPayload("You can only update your own account."),
    };
  }

  // Dictionary mutations: any active signed-in user (or staff)
  // entriesdeletemany is the bulk form of entrydelete: the same permission,
  // one request instead of one per word.
  // Bulk dictionary writes are the same right as a single one: any active
  // signed-in user. entriesbulkpatch was missing from this list, so every bulk
  // add (CSV import, the extract screen, shared lists) was refused with
  // "Unknown or unauthorized write scope" and the words never landed.
  if (
    scoped === "entrypatch" ||
    scoped === "entrydelete" ||
    scoped === "entriesbulkpatch" ||
    scoped === "entriesdeletemany"
  ) {
    if (!actor || !canAct(actor)) {
      return {
        ok: false,
        status: 403,
        payload: forbiddenPayload(
          "Sign in required to change dictionary entries."
        ),
      };
    }
    return { ok: true, actor, actorCode, staff };
  }

  // accounts bulk: staff full power; public path only for signup-style merges
  if (scoped === "accounts") {
    const removeCodes = Array.isArray(body.removeAccountCodes)
      ? body.removeAccountCodes
      : [];
    const approveCodes = Array.isArray(body.approveAccountCodes)
      ? body.approveAccountCodes
      : [];
    if (removeCodes.length || approveCodes.length) {
      if (!staff) {
        return {
          ok: false,
          status: 403,
          payload: forbiddenPayload(
            "Admin or teacher required to approve or remove accounts."
          ),
        };
      }
      return { ok: true, actor, actorCode, staff: true };
    }
    if (staff) return { ok: true, actor, actorCode, staff: true };
    // Public path: a signed-in, active user. The handler drops every row except
    // the caller's own before merging, so a wide payload cannot touch anyone
    // else's account; field-level restrictions are applied there too.
    if (!actor || !canAct(actor)) {
      return {
        ok: false,
        status: 403,
        payload: forbiddenPayload("Sign in to save your progress."),
      };
    }
    return { ok: true, actor, actorCode, staff: false, publicAccounts: true };
  }

  // Full/legacy record write — staff only (dangerous bulk path)
  if (!scoped || scoped === "full") {
    if (!staff) {
      return {
        ok: false,
        status: 403,
        payload: forbiddenPayload(
          "Admin or teacher required for full record save. Use scoped writes."
        ),
      };
    }
    return { ok: true, actor, actorCode, staff: true };
  }

  // Unknown scope: deny by default
  return {
    ok: false,
    status: 403,
    payload: forbiddenPayload("Unknown or unauthorized write scope."),
  };
}

/**
 * Profile fields a signed-in non-staff user may update on existing rows.
 */
const PUBLIC_SOFT_KEYS = [
  "name",
  "username",
  "passwordHash",
  "birthDate",
  "path",
  "bacTrack",
  "bacGrade",
  "bacSpecialty",
  "gender",
  "avatar",
  "authProvider",
  "socialId",
  "email",
  "sessionId",
];

/**
 * Per-account learning progress. Only accepted for the signed-in user's
 * own row on the public (non-staff) accounts path. Without these keys,
 * studied / favorites / SRS were silently stripped on every
 * saveAccountsOnly from a regular user — so progress never reached the DB
 * or other devices.
 */
const PUBLIC_PROGRESS_KEYS = [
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
];

/**
 * For non-staff accounts bulk writes: force safe roles/status on new rows
 * and lock privilege fields on existing rows to the DB values.
 * @param {object[]} nextIncoming - accounts from client
 * @param {object[]} currentAccounts - accounts from DB
 * @param {string} [actorCode] - signed-in user code; progress keys are only
 *   accepted when the row being updated is this actor's own account.
 * @returns {object[]} sanitized list to merge
 */
export function sanitizePublicAccountsMerge(nextIncoming, currentAccounts, actorCode = "") {
  const existing = new Map(
    (currentAccounts || [])
      .filter((a) => a && a.code)
      .map((a) => [String(a.code), a])
  );
  const selfCode = actorCode ? String(actorCode) : "";
  const out = [];
  for (const a of Array.isArray(nextIncoming) ? nextIncoming : []) {
    if (!a || !a.code) continue;
    const key = String(a.code);
    const prev = existing.get(key);
    if (prev) {
      // SECURITY: a non-staff actor may only modify their OWN existing row.
      // Any other existing account included in the incoming array is ignored
      // entirely on this public path — otherwise an authenticated (or even
      // unauthenticated) caller could overwrite another user's passwordHash /
      // email / sessionId by including that user's code (account takeover).
      if (!selfCode || key !== selfCode) {
        continue;
      }
      // Start from DB row so bacTrack / social link / avatar never get dropped
      // when the client sends a partial or light account object.
      const soft = { ...prev };
      const allowedKeys = PUBLIC_SOFT_KEYS.concat(PUBLIC_PROGRESS_KEYS);
      for (const k of allowedKeys) {
        if (Object.prototype.hasOwnProperty.call(a, k) && a[k] !== undefined) {
          soft[k] = a[k];
        }
      }
      out.push({
        ...soft,
        role: prev.role,
        isAdmin: prev.isAdmin,
        status: prev.status,
        code: prev.code,
      });
    } else {
      // New account (signup): never staff, always pending
      out.push({
        ...a,
        code: key,
        role: "user",
        isAdmin: false,
        status: a.status === "active" ? "pending" : a.status || "pending",
      });
      if (out[out.length - 1].status === "blocked") {
        out[out.length - 1].status = "pending";
      }
    }
  }
  return out;
}
