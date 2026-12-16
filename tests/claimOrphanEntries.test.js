/**
 * Handler-level test for entriesClaimOrphans.
 *
 * A row with no `addedBy` belongs to nobody: everyone can see it in the shared
 * dictionary and no account may delete it, because a delete only removes rows
 * the caller created. That is what made one person's delete-all do nothing on
 * production: their words had been written back by a tool, so they had no
 * owner, and every delete was refused. Staff can hand those rows to the account
 * that is signed in, and only rows with no owner are touched.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import crypto from "node:crypto";

const SUPABASE = "https://synthetic.supabase.test";
process.env.SUPABASE_URL = SUPABASE;
process.env.SUPABASE_SERVICE_ROLE_KEY = "synthetic-key";
process.env.SESSION_SECRET = "test-secret-that-is-long-enough";

const sha = (t) => crypto.createHash("sha256").update(t).digest("hex");
const ADMIN = {
  code: "BBBB2222",
  username: "bob",
  name: "Bob",
  role: "admin",
  status: "active",
  passwordHash: sha("BBBB2222::pw2"),
};
const STUDENT = {
  code: "AAAA1111",
  username: "alice",
  name: "Alice",
  role: "student",
  status: "active",
  passwordHash: sha("AAAA1111::pw1"),
};

let db;
function resetDb() {
  db = {
    version: 3,
    rows: [
      { id: 1, data: { id: "orphan1", section: "en-ar", word: "lang", meaning: "لزل" } },
      { id: 2, data: { id: "orphan2", section: "en-ar", word: "dir", meaning: "اتجاه" } },
      { id: 3, data: { id: "owned1", section: "en-ar", word: "book", meaning: "كتاب", addedBy: "SOMEONE" } },
    ],
    writes: [],
  };
}

function q(url) {
  return new URL(String(url), SUPABASE);
}

function router(method, url, body) {
  const u = q(url);
  const path = u.pathname.replace("/rest/v1/", "");
  const params = u.searchParams;
  if (path === "settings" && method === "GET") {
    const key = (params.get("key") || "").replace("eq.", "");
    if (key === "version") return [{ value: db.version }];
    return [];
  }
  if (path === "settings" && method === "POST") {
    for (const row of Array.isArray(body) ? body : [body]) {
      if (row.key === "version") db.version = row.value;
    }
    return null;
  }
  if (path === "accounts" && method === "GET") {
    const code = (params.get("code") || "").replace("eq.", "");
    return [ADMIN, STUDENT].filter((a) => !code || a.code === code).map((data) => ({ data }));
  }
  if (path === "entries" && method === "GET") {
    return db.rows.map((r) => ({ id: r.id, data: r.data }));
  }
  if (path === "entries" && method === "PATCH") {
    const id = Number((params.get("id") || "").replace("eq.", ""));
    const row = db.rows.find((r) => Number(r.id) === id);
    if (row && body && body.data) {
      row.data = body.data;
      db.writes.push({ kind: "patch", id, data: body.data });
    }
    return null;
  }
  return [];
}

beforeEach(() => {
  vi.resetModules();
  resetDb();
  global.fetch = vi.fn(async (url, init = {}) => {
    const method = String(init.method || "GET").toUpperCase();
    const body = init.body ? JSON.parse(init.body) : null;
    const out = router(method, url, body);
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify(out),
      json: async () => out,
    };
  });
});

function makeRes() {
  const res = {
    statusCode: 0,
    body: null,
    headers: {},
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    getHeader(k) { return this.headers[k.toLowerCase()]; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; },
    end() { return this; },
  };
  return res;
}

async function put(body, code = ADMIN.code) {
  const { signSession } = await import("../lib/session.js");
  const handler = (await import("../api/jsonbin.js")).default;
  const res = makeRes();
  await handler(
    {
      method: "PUT",
      url: "/api/jsonbin",
      headers: {
        host: "localhost",
        cookie: `tt_session=${signSession({ sub: code })}`,
      },
      body: { ...body, expectedVersion: db.version },
      query: {},
    },
    res
  );
  return res;
}

describe("entriesClaimOrphans", () => {
  it("stamps the signed-in admin on rows that have no owner, and only those", async () => {
    const res = await put({ scope: "entriesClaimOrphans" });
    expect(res.statusCode).toBe(200);
    expect(res.body.claimed).toBe(2);
    const orphan1 = db.rows.find((r) => r.data.id === "orphan1");
    const orphan2 = db.rows.find((r) => r.data.id === "orphan2");
    const owned = db.rows.find((r) => r.data.id === "owned1");
    expect(String(orphan1.data.addedBy)).toBeTruthy();
    expect(String(orphan2.data.addedBy)).toBeTruthy();
    // Somebody else's row is left exactly as it was.
    expect(owned.data.addedBy).toBe("SOMEONE");
    expect(owned.data.addedBy).not.toBe(orphan1.data.addedBy);
    // The words themselves are untouched.
    expect(orphan1.data.word).toBe("lang");
    expect(orphan1.data.meaning).toBe("لزل");
  });

  it("is staff work: a student cannot call it", async () => {
    const res = await put({ scope: "entriesClaimOrphans" }, STUDENT.code);
    expect(res.statusCode).toBe(403);
    expect(db.writes).toHaveLength(0);
  });

  it("does nothing when every row already has an owner", async () => {
    db.rows = db.rows.filter((r) => r.data.id !== "orphan1" && r.data.id !== "orphan2");
    const res = await put({ scope: "entriesClaimOrphans" });
    expect(res.statusCode).toBe(200);
    expect(res.body.claimed).toBe(0);
    expect(db.writes).toHaveLength(0);
  });
});
