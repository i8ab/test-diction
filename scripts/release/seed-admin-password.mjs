/**
 * Seed one admin password before the cutover.
 *
 * Why this exists: the new build refuses an account with no passwordHash, and
 * the admin reset that can create one ships with the new build. If no admin has
 * a usable factor, nobody can sign in after the cutover to run the first reset.
 * Writing one admin's passwordHash beforehand breaks that circle. The current
 * production build ignores passwordHash, so this is inert until the cutover.
 *
 * It never prints or logs the password or the account code. Run it on your own
 * machine with the service key you already use for the deployment:
 *
 *   read -rs ADMIN_PW && export ADMIN_PW
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
 *   node scripts/release/seed-admin-password.mjs --code <account-code> --apply
 *
 * Without --apply it only reports what it would do.
 */

import { hashPasswordServer, verifyPasswordServer } from "../../lib/passwordVerify.js";

export function buildSeededAccount(existing, password, now = new Date().toISOString()) {
  if (!existing || typeof existing !== "object") throw new Error("account not found");
  const pw = String(password || "");
  const code = String(existing.code || "");
  if (!code) throw new Error("account row has no code");
  if (pw && pw.trim().toUpperCase() === code.trim().toUpperCase()) {
    throw new Error("password cannot be the account code");
  }
  if (pw.length < 8) throw new Error("password must be at least 8 characters");
  const hash = hashPasswordServer(pw);
  if (!verifyPasswordServer(pw, code, hash).ok) throw new Error("hash did not verify");
  return { ...existing, passwordHash: hash, passwordSetAt: now };
}

async function sbFetch(baseUrl, key, method, path, body) {
  const res = await fetch(`${String(baseUrl).replace(/\/+$/, "")}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      Prefer: "return=minimal",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${method} ${path.split("?")[0]} failed with status ${res.status}`);
  return res;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const codeIndex = args.indexOf("--code");
  const code = codeIndex >= 0 ? args[codeIndex + 1] : "";
  const apply = args.includes("--apply");

  try {
    if (!code) throw new Error("--code is required");
    const baseUrl = process.env.SUPABASE_URL || "";
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
    if (!baseUrl || !key) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required");
    const password = process.env.ADMIN_PW || "";
    if (!password) throw new Error("set ADMIN_PW in the environment (read -rs ADMIN_PW)");

    const encoded = encodeURIComponent(code);
    const readRes = await fetch(`${baseUrl.replace(/\/+$/, "")}/rest/v1/accounts?code=eq.${encoded}&select=data`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
    });
    if (!readRes.ok) throw new Error(`account read failed with status ${readRes.status}`);
    const rows = await readRes.json();
    const existing = rows && rows[0] && rows[0].data;
    if (!existing) throw new Error("account not found");

    const next = buildSeededAccount(existing, password);
    if (!apply) {
      console.log("Dry run: would write passwordHash and passwordSetAt to 1 account row. Re-run with --apply to write.");
    } else {
      await sbFetch(baseUrl, key, "PATCH", `accounts?code=eq.${encoded}`, { data: next });
      console.log("Wrote passwordHash and passwordSetAt to 1 account row.");
      console.log("The current build ignores passwordHash, so sign-in with the code keeps working until the cutover.");
      console.log("After the cutover, sign in with that account's username and the password you just set.");
    }
  } catch (error) {
    console.error(`Seed failed: ${error.message}`);
    process.exit(1);
  }
}
