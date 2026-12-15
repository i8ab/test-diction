/**
 * Release preflight for the auth-hardening checkpoint.
 *
 * Pure: takes an environment object and returns findings. It never prints or
 * returns a secret value, only presence, length and shape. Run it against the
 * target deployment's variables before a cutover:
 *
 *   SESSION_SECRET=... node scripts/release/preflight.mjs test-diction.vercel.app
 *
 * Exit code 1 means at least one finding would break sign-in after deploy.
 */

const MIN_SECRET_LENGTH = 16;

export function checkReleaseEnv(env = {}, { host = "" } = {}) {
  const get = (key) => String(env[key] ?? "").trim();
  const findings = [];
  const add = (level, name, detail) => findings.push({ level, name, detail });

  // Sessions: api/session.js refuses every request with 503
  // sessions_not_configured when this is absent or shorter than 16 characters.
  const session = get("SESSION_SECRET");
  if (!session) {
    add("fail", "SESSION_SECRET", "missing: /api/session returns 503 sessions_not_configured and nobody can sign in");
  } else if (session.length < MIN_SECRET_LENGTH) {
    add("fail", "SESSION_SECRET", `too short (${session.length} chars): sessions need at least ${MIN_SECRET_LENGTH}`);
  } else {
    add("pass", "SESSION_SECRET", "present");
  }

  // publicIds are HMAC'd with ACCOUNT_ID_HMAC_SECRET, then the legacy
  // PUBLIC_ID_SECRET, then SESSION_SECRET. Without a dedicated key, rotating
  // SESSION_SECRET re-derives every publicId.
  const hmacSecret = get("ACCOUNT_ID_HMAC_SECRET");
  const legacyPublicId = get("PUBLIC_ID_SECRET");
  if (hmacSecret) {
    add("pass", "ACCOUNT_ID_HMAC_SECRET", "present");
  } else if (legacyPublicId) {
    add("warn", "ACCOUNT_ID_HMAC_SECRET", "missing: falling back to the legacy PUBLIC_ID_SECRET, which cannot be stored as a secret");
  } else {
    add("warn", "ACCOUNT_ID_HMAC_SECRET", "missing: publicIds fall back to SESSION_SECRET, so rotating it changes every publicId");
  }

  const supabaseUrl = get("SUPABASE_URL");
  const supabaseKey = get("SUPABASE_SERVICE_ROLE_KEY") || get("SUPABASE_ANON_KEY");
  if (!supabaseUrl || !supabaseKey) {
    add("fail", "SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY", "missing: /api/jsonbin cannot reach the data store");
  } else {
    add("pass", "SUPABASE", "configured");
  }

  // lib/rateLimit.js fails closed for sensitive buckets in production, so a
  // deployment without Redis refuses every sign-in and signup.
  const redisUrl = get("UPSTASH_REDIS_REST_URL");
  const redisToken = get("UPSTASH_REDIS_REST_TOKEN");
  if (!redisUrl || !redisToken) {
    add("fail", "UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN", "missing: production rate limiting fails closed and refuses sign-in");
  } else {
    add("pass", "UPSTASH_REDIS", "configured");
  }

  const serverGoogle = get("GOOGLE_CLIENT_ID");
  const buildGoogle = get("VITE_GOOGLE_CLIENT_ID");
  if (!serverGoogle || !buildGoogle) {
    add("warn", "GOOGLE_CLIENT_ID / VITE_GOOGLE_CLIENT_ID", "one side missing: Google sign-in is either refused server-side or absent from the build");
  } else if (serverGoogle !== buildGoogle) {
    add("fail", "GOOGLE_CLIENT_ID", "server and build client ids differ: Google tokens fail the audience check");
  } else {
    add("pass", "GOOGLE_CLIENT_ID", "server and build ids match");
  }

  const origins = get("ALLOWED_ORIGINS") || get("CORS_ORIGIN");
  if (!origins) {
    add("warn", "ALLOWED_ORIGINS", "not set: same-origin calls work, any cross-origin caller is rejected");
  } else if (host && !origins.split(",").map((o) => o.trim()).some((o) => o.includes(host))) {
    add("fail", "ALLOWED_ORIGINS", `does not include ${host}`);
  } else {
    add("pass", "ALLOWED_ORIGINS", host ? `includes ${host}` : "set");
  }

  const pushKeys = ["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT"];
  const pushComplete = pushKeys.every((key) => get(key));
  add(
    pushComplete ? "pass" : "warn",
    "VAPID_*",
    pushComplete ? "push notifications configured" : "incomplete: push endpoints answer 501/503, sign-in is unaffected"
  );

  const failures = findings.filter((finding) => finding.level === "fail").length;
  return { ok: failures === 0, failures, findings };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const host = process.argv[2] || "";
  const result = checkReleaseEnv(process.env, { host });
  for (const finding of result.findings) {
    console.log(`${finding.level.toUpperCase().padEnd(4)} ${finding.name}: ${finding.detail}`);
  }
  console.log(result.ok ? "Preflight passed." : `Preflight failed with ${result.failures} blocking finding(s).`);
  process.exit(result.ok ? 0 : 1);
}
