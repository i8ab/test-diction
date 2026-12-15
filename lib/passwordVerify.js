/**
 * Password hashing and verification, server-side only.
 *
 * New passwords are stored with scrypt and a per-account random salt:
 *
 *   scrypt$1$<salt base64>$<key base64>
 *
 * The account code is no longer used as the salt (it was the old scheme, and it
 * meant the stored verifier changed if the code ever changed).
 *
 * Verification still understands the formats this app has produced before, so
 * nobody is locked out, but every legacy verifier is replaced with a scrypt one
 * on the next successful sign-in (`needsUpgrade`).
 */
import crypto from "node:crypto";

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LENGTH = 64;
const SALT_BYTES = 16;

function sha256Hex(text) {
  return crypto.createHash("sha256").update(String(text)).digest("hex");
}

function sha256Base64(text) {
  return crypto.createHash("sha256").update(String(text)).digest("base64");
}

function pbkdf2Hex(password, salt, iterations) {
  return crypto.pbkdf2Sync(String(password), String(salt), iterations, 32, "sha256").toString("hex");
}

function scryptKey(password, salt, keylen = KEY_LENGTH) {
  return crypto.scryptSync(String(password), salt, keylen, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: 64 * 1024 * 1024,
  });
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

/** True when a stored verifier uses the current scheme. */
export function isCurrentHash(expected) {
  return typeof expected === "string" && expected.startsWith("scrypt$");
}

/**
 * Hash a password for storage. The second argument is accepted for call-site
 * compatibility and deliberately unused: the salt is random per hash.
 * @param {string} password
 * @returns {string}
 */
export function hashPasswordServer(password) {
  const salt = crypto.randomBytes(SALT_BYTES);
  const key = scryptKey(password, salt);
  return `scrypt$1$${salt.toString("base64")}$${key.toString("base64")}`;
}

function verifyScrypt(password, expected) {
  const parts = String(expected).split("$");
  if (parts.length !== 4 || parts[0] !== "scrypt") return false;
  let salt;
  let key;
  try {
    salt = Buffer.from(parts[2], "base64");
    key = Buffer.from(parts[3], "base64");
  } catch {
    return false;
  }
  if (!salt.length || !key.length) return false;
  let candidate;
  try {
    candidate = scryptKey(password, salt, key.length);
  } catch {
    return false;
  }
  return safeEqual(candidate, key);
}

const LEGACY_MATERIAL = (pw, salt) => [
  `${pw}::${salt}`,
  `${salt}:${pw}`,
  `${pw}:${salt}`,
  `${salt}${pw}`,
  `${pw}${salt}`,
  pw,
  `${salt}::${pw.trim()}`,
  `twoTongues:${salt}:${pw}`,
];

/**
 * @param {string} password typed password
 * @param {string} saltCode the account code (legacy salt)
 * @param {string} expectedHash stored verifier
 * @returns {{ok: boolean, needsUpgrade: boolean}}
 */
export function verifyPasswordServer(password, saltCode, expectedHash) {
  if (!expectedHash) return { ok: false, needsUpgrade: false };
  const pw = String(password ?? "");
  const salt = String(saltCode ?? "");
  const expected = String(expectedHash).trim();

  if (isCurrentHash(expected)) {
    return { ok: verifyScrypt(pw, expected), needsUpgrade: false };
  }

  const expectedLower = expected.toLowerCase();
  const canonical = sha256Hex(`${salt}::${pw}`);
  if (canonical === expectedLower || canonical === expected) {
    return { ok: true, needsUpgrade: true };
  }

  for (const material of LEGACY_MATERIAL(pw, salt)) {
    if (material === `${salt}::${pw}`) continue;
    const hex = sha256Hex(material);
    if (hex === expectedLower || hex === expected) return { ok: true, needsUpgrade: true };
    if (!/^[0-9a-f]{64}$/i.test(expected)) {
      const b64 = sha256Base64(material);
      if (b64 === expected || b64 === expectedLower) return { ok: true, needsUpgrade: true };
    }
  }

  if (/^[0-9a-f]{64}$/i.test(expected)) {
    for (const iterations of [1000, 10000, 100000]) {
      for (const saltStr of [salt, `${salt}::pw`]) {
        if (pbkdf2Hex(pw, saltStr, iterations) === expectedLower) {
          return { ok: true, needsUpgrade: true };
        }
      }
    }
  }

  return { ok: false, needsUpgrade: false };
}
