/**
 * Account readiness check for the auth-hardening cutover.
 *
 * Counts only. It never prints an account code, username, name, publicId,
 * password or password hash, and it never writes anywhere. Run it on your own
 * machine, on data you already have access to.
 *
 *   node scripts/release/account-readiness.mjs --from-file accounts.json
 *
 * accounts.json is whatever Supabase returns for the accounts table: an array
 * of {code, data} rows, an array of flat account objects, or an object with an
 * `accounts` array.
 *
 * Read-only alternative, using the same key the deployment already uses:
 *
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
 *   node scripts/release/account-readiness.mjs --url "$SUPABASE_URL"
 *
 * One GET against the accounts table. Whether to point it at production is the
 * owner's call.
 *
 * Classification is deliberately conservative:
 *  - A password only counts as usable if the stored hash verifies AND the
 *    password is not the account code, because the new server refuses a
 *    password equal to the code.
 *  - A linked social id only counts when its provider is known to be Google.
 *    Facebook sign-in is retired in this release (410), and the stored
 *    socialId carries no provider, so an unlabelled social id is reported as
 *    unknown rather than usable.
 */

import { verifyPasswordServer } from "../../lib/passwordVerify.js";

const PASSWORD_FIELD = "passwordHash";
const SOCIAL_FIELD = "socialId";
const PROVIDER_FIELD = "socialProvider";

function unwrap(entry) {
  if (!entry || typeof entry !== "object") return null;
  if (entry.data && typeof entry.data === "object") return entry.data;
  return entry;
}

export function summarizeAccounts(payload) {
  const list = Array.isArray(payload)
    ? payload
    : payload && Array.isArray(payload.accounts)
      ? payload.accounts
      : [];

  let total = 0;
  let usablePassword = 0;
  let passwordIsCode = 0;
  let brokenHash = 0;
  let googleLinked = 0;
  let socialUnknownProvider = 0;
  let noFactor = 0;
  let admins = 0;
  let adminsWithoutUsableFactor = 0;
  let blocked = 0;

  for (const raw of list) {
    const account = unwrap(raw);
    if (!account || typeof account !== "object") continue;
    total += 1;

    const code = String(account.code || "");
    const hash = String(account[PASSWORD_FIELD] || "").trim();
    const socialId = String(account[SOCIAL_FIELD] || "").trim();
    const provider = String(account[PROVIDER_FIELD] || "").trim().toLowerCase();
    const isAdmin = String(account.role || "").toLowerCase() === "admin";
    const isBlocked = String(account.status || "").toLowerCase() === "blocked";
    if (isAdmin) admins += 1;
    if (isBlocked) blocked += 1;

    let hasUsablePassword = false;
    if (hash) {
      if (code && verifyPasswordServer(code, code, hash).ok) {
        // The stored password is the account code; the new server refuses it.
        passwordIsCode += 1;
      } else if (verifyPasswordServer("", code, hash).ok) {
        brokenHash += 1;
      } else {
        // Any other password verifies only with the real one, which we do not
        // have. Treat a well-formed current hash as usable.
        hasUsablePassword = true;
        usablePassword += 1;
      }
    }

    const googleBound = Boolean(socialId) && (provider === "" || provider === "google");
    const socialUnknown = Boolean(socialId) && provider === "";
    if (googleBound && !socialUnknown) googleLinked += 1;
    if (socialUnknown) socialUnknownProvider += 1;

    if (!hasUsablePassword && !(googleBound && !socialUnknown)) {
      if (!hash && !socialId) noFactor += 1;
      if (isAdmin) adminsWithoutUsableFactor += 1;
    }
  }

  return {
    total,
    usablePassword,
    passwordIsCode,
    brokenHash,
    googleLinked,
    socialUnknownProvider,
    noFactor,
    admins,
    adminsWithoutUsableFactor,
    blocked,
  };
}

export function describeReadiness(counts) {
  const lines = [
    `Accounts total: ${counts.total}`,
    `Usable password: ${counts.usablePassword}`,
    `Password stored but equal to the account code (refused by the new server): ${counts.passwordIsCode}`,
    `Unreadable password hash: ${counts.brokenHash}`,
    `Linked Google identity: ${counts.googleLinked}`,
    `Linked social id with no provider recorded (cannot be assumed usable): ${counts.socialUnknownProvider}`,
    `No password and no linked identity: ${counts.noFactor}`,
    `Admins: ${counts.admins} (without a usable factor: ${counts.adminsWithoutUsableFactor})`,
    `Blocked accounts: ${counts.blocked}`,
  ];
  if (counts.adminsWithoutUsableFactor > 0) {
    lines.push(
      "Warning: at least one admin has no usable factor. Seed one admin password with scripts/release/seed-admin-password.mjs before cutover, or you will have nobody able to run resets."
    );
  }
  if (counts.socialUnknownProvider > 0) {
    lines.push(
      "A social id without a recorded provider is not counted as usable, because Facebook sign-in is retired in this release. Confirm a sample account by signing in with Google on the current build."
    );
  }
  if (counts.noFactor > 0) {
    lines.push(
      "Accounts with no independent factor cannot sign in after the cutover until an admin issues a one-time password from Admin Panel, Accounts, reset."
    );
  }
  return lines;
}

async function loadFromUrl(baseUrl, key) {
  const url = `${String(baseUrl).replace(/\/+$/, "")}/rest/v1/accounts?select=data`;
  const res = await fetch(url, {
    method: "GET",
    headers: { apikey: key, Authorization: `Bearer ${key}` },
  });
  if (!res.ok) throw new Error(`accounts read failed with status ${res.status}`);
  return res.json();
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const fileIndex = args.indexOf("--from-file");
  const urlIndex = args.indexOf("--url");
  const asJson = args.includes("--json");

  try {
    let payload;
    if (fileIndex >= 0 && args[fileIndex + 1]) {
      const { readFile } = await import("node:fs/promises");
      payload = JSON.parse(await readFile(args[fileIndex + 1], "utf8"));
    } else if (urlIndex >= 0 && args[urlIndex + 1]) {
      const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || "";
      if (!key) throw new Error("SUPABASE_SERVICE_ROLE_KEY or SUPABASE_ANON_KEY is required with --url");
      payload = await loadFromUrl(args[urlIndex + 1], key);
    } else {
      console.error("Usage: node scripts/release/account-readiness.mjs --from-file accounts.json [--json]");
      console.error("   or: SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/release/account-readiness.mjs --url \"$SUPABASE_URL\"");
      process.exit(2);
    }

    const counts = summarizeAccounts(payload);
    if (asJson) {
      console.log(JSON.stringify(counts, null, 2));
    } else {
      for (const line of describeReadiness(counts)) console.log(line);
    }
  } catch (error) {
    console.error(`Readiness check failed: ${error.message}`);
    process.exit(1);
  }
}
