/**
 * Handler-level test: a deleted word cannot be put back by a stale device.
 *
 * Synthetic Supabase REST layer over a small in-memory database, the same
 * approach as apiHandlers.test.js. No real account, database or network is
 * touched. What is under test is the real /api/jsonbin handler and the real
 * delete/patch code paths, not a copy of their logic.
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

// ---- the fake database -----------------------------------------------------
let db;
function resetDb() {
  db = {
    version: 3,
    tombstones: [],
    // rows are { id, data } exactly like public.entries
    rows: [],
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
    if (key === "entry_tombstones") return [{ value: db.tombstones }];
    return [];
  }
  if (path === "settings" && method === "POST") {
    for (const row of Array.isArray(body) ? body : [body]) {
      if (row.key === "version") db.version = row.value;
      if (row.key === "entry_tombstones") db.tombstones = row.value;
      db.writes.push({ kind: "settings", row });
    }
    return null;
  }
  if (path === "accounts" && method === "GET") {
    const code = (params.get("code") || "").replace("eq.", "");
    return [ADMIN].filter((a) => !code || a.code === code).map((data) => ({ data }));
  }
  if (path === "accounts" && method === "POST") return null;

  if (path === "entries" && method === "GET") {
    const filter = params.get("data->>id") || "";
    if (filter) {
      const id = filter.replace("eq.", "");
      return db.rows.filter((r) => String(r.data.id) === id).map((r) => ({ id: r.id }));
    }
    return db.rows.map((r) => ({ id: r.id, data: r.data }));
  }
  if (path === "entries" && method === "POST") {
    for (const row of Array.isArray(body) ? body : [body]) {
      db.rows.push({ id: `row-${db.rows.length + 1}`, data: row.data });
      db.writes.push({ kind: "insert", data: row.data });
    }
    return null;
  }
  if (path === "entries" && method === "PATCH") {
    const id = (params.get("id") || "").replace("eq.", "");
    const row = db.rows.find((r) => String(r.id) === id);
    if (row && body && body.data) {
      row.data = body.data;
      db.writes.push({ kind: "patch", data: body.data });
    }
    return null;
  }
  if (path === "entries" && method === "DELETE") {
    const or = params.get("or") || "";
    const ids = [...or.matchAll(/data->>id\.eq\.([^,)]+)/g)].map((m) =>
      decodeURIComponent(m[1])
    );
    const hit = db.rows.filter((r) => ids.includes(String(r.data.id)));
    db.rows = db.rows.filter((r) => !hit.includes(r));
    db.writes.push({ kind: "delete", ids });
    return hit.map((r) => ({ id: r.id, data: r.data }));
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

async function sessionCookieFor(code) {
  const { signSession } = await import("../lib/session.js");
  return `tt_session=${signSession({ sub: code })}`;
}

async function put(body) {
  const handler = (await import("../api/jsonbin.js")).default;
  const res = makeRes();
  await handler(
    {
      method: "PUT",
      url: "/api/jsonbin",
      headers: { host: "localhost", cookie: await sessionCookieFor(ADMIN.code) },
      body: { ...body, expectedVersion: db.version },
      query: {},
    },
    res
  );
  return res;
}

describe("a deleted word stays deleted", () => {
  it("refuses to re-add a tombstoned id, and writes nothing", async () => {
    db.tombstones = [{ id: "w1", at: 1 }];
    const res = await put({ scope: "entryPatch", entry: { id: "w1", word: "back", meaning: "رجوع" } });
    expect(res.statusCode).toBe(200);
    expect(res.body.skipped).toBe("deleted");
    // A refused write must report the version that is actually current.
    expect(res.body.version).toBe(db.version);
    expect(res.body.updated).toBe(false);
    expect(db.rows).toHaveLength(0);
    expect(db.writes.filter((w) => w.kind === "insert" || w.kind === "patch")).toHaveLength(0);
    // A refused write must not bump the version either.
    expect(db.version).toBe(3);
  });

  it("still accepts a word that was never deleted", async () => {
    db.tombstones = [{ id: "w1", at: 1 }];
    const res = await put({ scope: "entryPatch", entry: { id: "w2", word: "new", meaning: "جديد" } });
    expect(res.statusCode).toBe(200);
    expect(res.body.skipped).toBeUndefined();
    expect(db.rows.map((r) => r.data.id)).toEqual(["w2"]);
  });

  it("records a tombstone for every id a delete really removed", async () => {
    db.rows = [
      { id: "row-1", data: { id: "w1", word: "a", meaning: "أ", addedBy: ADMIN.code } },
      { id: "row-2", data: { id: "w2", word: "b", meaning: "ب", addedBy: ADMIN.code } },
    ];
    const res = await put({ scope: "entriesDeleteMany", ids: ["w1", "w2"], intent: "user" });
    expect(res.statusCode).toBe(200);
    expect(res.body.deleted).toBe(2);
    expect(res.body.missing).toEqual([]);
    expect(db.tombstones.map((t) => t.id).sort()).toEqual(["w1", "w2"]);
    expect(db.rows).toHaveLength(0);
  });

  it("drops a tombstoned id from a bulk save and names it", async () => {
    db.tombstones = [{ id: "w1", at: 1 }];
    const res = await put({
      scope: "entriesBulkPatch",
      entries: [
        { id: "w1", word: "back", meaning: "رجوع" },
        { id: "w3", word: "keep", meaning: "احتفظ" },
      ],
    });
    expect(res.statusCode).toBe(200);
    expect(res.body.skipped).toEqual(["w1"]);
    expect(db.rows.map((r) => r.data.id)).toEqual(["w3"]);
  });

  it("the delete, then the stale add, then a reload: the word is gone", async () => {
    db.rows = [{ id: "row-1", data: { id: "w1", word: "junk", meaning: "", addedBy: ADMIN.code } }];
    // 1. delete it
    const del = await put({ scope: "entriesDeleteMany", ids: ["w1"], intent: "user" });
    expect(del.body.deleted).toBe(1);
    // 2. a stale device pushes the same id back
    const back = await put({ scope: "entryPatch", entry: { id: "w1", word: "junk", meaning: "" } });
    expect(back.body.skipped).toBe("deleted");
    // 3. nothing came back
    expect(db.rows).toHaveLength(0);
  });
});
