/**
 * End-to-end smoke run against the synthetic stack.
 *
 * Starts the fake Supabase, starts the API host in front of the real handlers,
 * then drives the flows over HTTP with real cookies:
 *
 *   signup → pending → admin reset/approve → login → write → cross-account
 *   denial → origin guard → recovery path → logout
 *
 * Run: node scripts/dev/e2e-smoke.mjs
 * Exit code 0 means every assertion held.
 */
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import { createFakeSupabase } from "./fake-supabase.mjs";

// Same secret the API host runs with, so publicIdOf() here matches the server.
process.env.SESSION_SECRET = "e2e-secret-that-is-long-enough-for-hmac";

const sha = (t) => crypto.createHash("sha256").update(t).digest("hex");

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok, detail });
  process.stdout.write(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}\n`);
}

function waitForLine(child, needle) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout waiting for ${needle}`)), 15000);
    child.stdout.on("data", (chunk) => {
      if (String(chunk).includes(needle)) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.stderr.on("data", (chunk) => {
      process.stderr.write(String(chunk));
    });
  });
}

async function main() {
  const admin = {
    code: "ADMIN001",
    username: "boss",
    name: "Boss",
    role: "admin",
    status: "active",
    passwordHash: sha("ADMIN001::boss-pass-123"),
  };
  const legacy = {
    code: "LEGACY01",
    username: "legacy",
    name: "Legacy",
    role: "student",
    status: "active",
    passwordHash: sha("LEGACY01"),
  };

  const db = await createFakeSupabase({ seed: [admin, legacy] });

  const apiPort = 8799;
  const api = spawn(process.execPath, ["scripts/dev/api-host.mjs"], {
    env: {
      ...process.env,
      PORT: String(apiPort),
      SESSION_SECRET: "e2e-secret-that-is-long-enough-for-hmac",
      SUPABASE_URL: db.url,
      SUPABASE_SERVICE_ROLE_KEY: "synthetic-key",
      NODE_ENV: "development",
      VERCEL_ENV: "development",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  try {
    await waitForLine(api, "api-host listening");
    const base = `http://127.0.0.1:${apiPort}`;

    const call = async (path, { method = "GET", body, cookie = "", origin } = {}) => {
      const headers = { "content-type": "application/json" };
      if (cookie) headers.cookie = cookie;
      if (origin) headers.origin = origin;
      const res = await fetch(`${base}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const setCookie = res.headers.get("set-cookie") || "";
      const text = await res.text();
      let json = null;
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        json = null;
      }
      const match = setCookie.match(/tt_session=([^;]+)/);
      return { status: res.status, json, setCookie, cookie: match ? `tt_session=${match[1]}` : "" };
    };

    // 1. signup
    const signup = await call("/api/signup", {
      method: "POST",
      body: { username: "newstudent", password: "student-pass-1", name: "New Student" },
    });
    check("signup accepted", signup.status === 200, `status ${signup.status}`);
    const created = db.dump().find((a) => a.username === "newstudent");
    check("signup row is pending/student", created?.status === "pending" && created?.role === "student");
    check("signup hashed with scrypt", String(created?.passwordHash || "").startsWith("scrypt$1$"));
    check("signup response leaks no code", !JSON.stringify(signup.json).includes(created?.code || "x"));

    // 2. pending account cannot sign in
    const pendingLogin = await call("/api/session", {
      method: "POST",
      body: { username: "newstudent", password: "student-pass-1" },
    });
    check("pending account refused", pendingLogin.status === 403 && pendingLogin.json.error === "pending");

    // 3. admin signs in, approves the account
    const adminLogin = await call("/api/session", {
      method: "POST",
      body: { username: "boss", password: "boss-pass-123" },
    });
    check("admin signs in", adminLogin.status === 200 && Boolean(adminLogin.cookie));
    const adminCookie = adminLogin.cookie;

    const versionRes = await call("/api/jsonbin?scope=version", { cookie: adminCookie });
    const version = versionRes.json?.version ?? 0;

    const approve = await call("/api/jsonbin", {
      method: "PUT",
      cookie: adminCookie,
      body: {
        scope: "accountStatus",
        code: created.code,
        status: "active",
        expectedVersion: version,
      },
    });
    check("admin approves by code", approve.status === 200, `status ${approve.status}`);

    // 4. the new account signs in and writes
    const studentLogin = await call("/api/session", {
      method: "POST",
      body: { username: "newstudent", password: "student-pass-1" },
    });
    check("approved account signs in", studentLogin.status === 200 && Boolean(studentLogin.cookie));
    const studentCookie = studentLogin.cookie;

    const v2 = (await call("/api/jsonbin?scope=version", { cookie: studentCookie })).json?.version ?? 0;
    const write = await call("/api/jsonbin", {
      method: "PUT",
      cookie: studentCookie,
      body: { scope: "entryPatch", entry: { id: "w1", en: "run", ar: "يجري" }, expectedVersion: v2 },
    });
    check("signed-in write accepted", write.status === 200, `status ${write.status}`);

    const anonWrite = await call("/api/jsonbin", {
      method: "PUT",
      body: { scope: "entryPatch", entry: { id: "w2" }, expectedVersion: v2 },
    });
    check("anonymous write refused", anonWrite.status === 401);

    // 5. cross-account read
    const cross = await call(`/api/jsonbin?scope=account&code=${legacy.code}`, { cookie: studentCookie });
    check("cross-account read refused", cross.status === 403);

    const own = await call(`/api/jsonbin?scope=account&code=${created.code}`, { cookie: studentCookie });
    check("own account read works", own.status === 200 && own.json.account.username === "newstudent");
    check("own account read hides the code", own.json.account.code === undefined);
    check("own account read hides the hash", own.json.account.passwordHash === undefined);

    // 6. origin guard
    const crossSite = await call("/api/jsonbin", {
      method: "PUT",
      cookie: studentCookie,
      origin: "https://evil.example",
      body: { scope: "entryPatch", entry: { id: "w3" }, expectedVersion: v2 },
    });
    check("cross-site write refused", crossSite.status === 403 && crossSite.json.error === "bad_origin");

    // 7. legacy code-only login is refused
    const codeLogin = await call("/api/session", {
      method: "POST",
      body: { username: "legacy", password: "LEGACY01" },
    });
    check(
      "code-only login refused with recovery",
      codeLogin.status === 403 && codeLogin.json.error === "recovery_required"
    );
    check("code-only login sets no cookie", codeLogin.cookie === "");

    // 8. admin-mediated reset, then normal sign-in
    const { publicIdOf } = await import("../../lib/accountSanitize.js");
    const reset = await call("/api/session", {
      method: "POST",
      cookie: adminCookie,
      body: {
        action: "admin-reset",
        publicId: publicIdOf(legacy),
        newPassword: "recovered-pass-9",
      },
    });
    check("admin reset accepted", reset.status === 200, `status ${reset.status}`);

    const recovered = await call("/api/session", {
      method: "POST",
      body: { username: "legacy", password: "recovered-pass-9" },
    });
    check("recovered account signs in", recovered.status === 200 && Boolean(recovered.cookie));

    // 9. logout clears the cookie in the browser
    const logout = await call("/api/session", { method: "DELETE", cookie: studentCookie });
    check("logout clears the cookie", logout.status === 200 && /tt_session=;/.test(logout.setCookie));
    const noCookie = await call("/api/session", { cookie: "" });
    check("no cookie means no session", noCookie.status === 401);

    // 10. admin route refuses a non-admin
    const adminRoute = await call("/api/jsonbin", {
      method: "PUT",
      cookie: recovered.cookie,
      body: { scope: "accountStatus", code: created.code, status: "blocked", expectedVersion: v2 },
    });
    check("non-admin admin-route refused", adminRoute.status === 403, `status ${adminRoute.status}`);
  } finally {
    api.kill("SIGTERM");
    await db.close();
  }

  const failed = results.filter((r) => !r.ok);
  process.stdout.write(`\n${results.length - failed.length}/${results.length} checks passed\n`);
  if (failed.length) process.exitCode = 1;
}

main().catch((err) => {
  process.stderr.write(`e2e failed: ${err && err.stack}\n`);
  process.exitCode = 1;
});
