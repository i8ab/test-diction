/**
 * Handler-level test: an admin deletes any word, a student only their own.
 *
 * Ownership is what stops one student removing another's words. It is not what
 * decides an admin's delete: an admin must be able to remove a word whatever
 * name is stamped on it, in every delete path. The diff-computed delete keeps
 * its own guards (they are about accidental wipes, not ownership).
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import crypto from "node:crypto";
import { publicIdOf } from "../lib/accountSanitize.js";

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
const OTHER = {
  code: "CCCC3333",
  username: "cara",
  name: "Cara",
  role: "student",
  status: "active",
  passwordHash: sha("CCCC3333::pw3"),
};

let db;
function resetDb() {
  db = {
    version: 5,
    tombstones: [],
    rows: [
      { id: 1, data: { id: "w-alice", section: "en-ar", word: "apple", meaning: "تفاحة", addedBy: publicIdOf({ code: STUDENT.code }) } },
      { id: 2, data: { id: "w-cara", section: "en-ar", word: "book", meaning: "كتاب", addedBy: publicIdOf({ code: OTHER.code }) } },
      { id: 3, data: { id: "w-orphan", section: "en-ar", word: "lang", meaning: "لزل" } },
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
    if (key === "entry_tombstones") return [{ value: db.tombstones }];
    return [];
  }
  if (path === "settings" && method === "POST") {
    for (const row of Array.isArray(body) ? body : [body]) {
      if (row.key === "version") db.version = row.value;
      if (row.key === "entry_tombstones") db.tombstones = row.value;
    }
    return null;
  }
  if (path === "accounts" && method === "GET") {
    const code = (params.get("code") || "").replace("eq.", "");
    return [ADMIN, STUDENT, OTHER]
      .filter((a) => !code || a.code === code)
      .map((data) => ({ data }));
  }
  if (path === "entries" && method === "GET") {
    return db.rows.map((r) => ({ id: r.id, data: r.data }));
  }
  if (path === "entries" && method === "DELETE") {
    const or = params.get("or") || "";
    const single = (params.get("data->>id") || "").replace("eq.", "");
    const ids = or
      ? [...or.matchAll(/data->>id\.eq\.([^,)]+)/g)].map((m) => decodeURIComponent(m[1]))
      : single
        ? [decodeURIComponent(single)]
        : [];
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

async function put(body, code) {
  const { signSession } = await import("../lib/session.js");
  const handler = (await import("../api/jsonbin.js")).default;
  const res = makeRes();
  await handler(
    {
      method: "PUT",
      url: "/api/jsonbin",
      headers: { host: "localhost", cookie: `tt_session=${signSession({ sub: code })}` },
      body: { ...body, expectedVersion: db.version },
      query: {},
    },
    res
  );
  return res;
}

describe("who may delete a word", () => {
  it("an admin deletes another account's word through entriesDeleteMany", async () => {
    const res = await put({ scope: "entriesDeleteMany", ids: ["w-cara"] }, ADMIN.code);
    expect(res.statusCode).toBe(200);
    expect(res.body.deleted).toBe(1);
    expect(res.body.refusedNotMine).toEqual([]);
    expect(db.rows.some((r) => r.data.id === "w-cara")).toBe(false);
  });

  it("an admin deletes another account's word through entryDelete", async () => {
    const res = await put({ scope: "entryDelete", id: "w-cara" }, ADMIN.code);
    expect(res.statusCode).toBe(200);
    expect(db.rows.some((r) => r.data.id === "w-cara")).toBe(false);
  });

  it("a student still cannot delete someone else's word", async () => {
    const res = await put({ scope: "entriesDeleteMany", ids: ["w-cara"] }, STUDENT.code);
    expect(res.statusCode).toBe(200);
    expect(res.body.deleted).toBe(0);
    expect(res.body.refusedNotMine).toEqual(["w-cara"]);
    expect(db.rows.some((r) => r.data.id === "w-cara")).toBe(true);
  });

  it("a student can still delete their own word", async () => {
    const res = await put({ scope: "entriesDeleteMany", ids: ["w-alice"] }, STUDENT.code);
    expect(res.body.deleted).toBe(1);
    expect(db.rows.some((r) => r.data.id === "w-alice")).toBe(false);
  });
});

describe("the full-record save keeps its own guard", () => {
  it("an admin's partial full-record save does not sweep other accounts' rows", async () => {
    // A full-record save lists the dictionary; anything it omits is deleted.
    // With a partial list that is an accidental wipe, so the ownership guard
    // stays there even for staff. Deleting on purpose goes through the two
    // delete scopes, which do let an admin delete anything.
    const res = await put(
      {
        scope: "full",
        record: {
          entries: [
            {
              id: "w-alice",
              section: "en-ar",
              word: "apple",
              meaning: "تفاحة",
              addedBy: publicIdOf({ code: ADMIN.code }),
            },
          ],
          accounts: [],
          logs: [],
        },
      },
      ADMIN.code
    );
    expect([200, 409]).toContain(res.statusCode);
    expect(db.rows.some((r) => r.data.id === "w-cara")).toBe(true);
    expect(db.rows.some((r) => r.data.id === "w-orphan")).toBe(true);
  });
});
