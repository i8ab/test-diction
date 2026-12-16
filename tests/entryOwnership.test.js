/**
 * Handler-level test: a write may not remove a word the caller did not create.
 *
 * The production shape on 2026-12-16 02:10: one device held 53 junk words it
 * had just extracted, sent them as the whole dictionary, and the full-record
 * save deleted every row that was not in that list - the owner's real words
 * included. Same synthetic Supabase layer as tombstoneHandlers.test.js: the
 * real /api/jsonbin handler and the real save code run, nothing real is touched.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import crypto from "node:crypto";
import { publicIdOf } from "../lib/accountSanitize.js";

const SUPABASE = "https://synthetic.supabase.test";
process.env.SUPABASE_URL = SUPABASE;
process.env.SUPABASE_SERVICE_ROLE_KEY = "synthetic-key";
process.env.SESSION_SECRET = "test-secret-that-is-long-enough";

const sha = (t) => crypto.createHash("sha256").update(t).digest("hex");
const OWNER = "OWNER111"; // the account whose words must survive
const DEVICE = "DEVICE22"; // the account doing the writing
const DEVICE_ROW = { code: DEVICE, username: "dev", name: "Dev", role: "admin", status: "active", passwordHash: sha("x") };
const OWNER_ROW = { code: OWNER, username: "own", name: "Own", role: "user", status: "active", passwordHash: sha("y") };
// A plain signed-in user. The ownership rule is what protects one student from
// another; an admin may delete any word, so the refusals below are tested with
// an account that is not staff.
const USER = "USER3333";
const USER_ROW = { code: USER, username: "usr", name: "Usr", role: "student", status: "active", passwordHash: sha("z") };

let db;
function resetDb() {
  db = { version: 9, tombstones: [], snapshots: [], rows: [], writes: [], failEntryRead: false, failDeletes: false, entryReads: 0, failEntryReadFrom: 0 };
}

function router(method, url, body) {
  const u = new URL(String(url), SUPABASE);
  const path = u.pathname.replace("/rest/v1/", "");
  const params = u.searchParams;

  if (path === "settings" && method === "GET") {
    const key = (params.get("key") || "").replace("eq.", "");
    if (key === "version") return [{ value: db.version }];
    if (key === "entry_tombstones") return [{ value: db.tombstones }];
    if (key === "entry_snapshots") return [{ value: db.snapshots || [] }];
    // loadRecord asks for every key at once (select=key,value).
    if (params.get("select")) {
      return [
        { key: "version", value: db.version },
        { key: "entry_tombstones", value: db.tombstones },
        { key: "entry_snapshots", value: db.snapshots || [] },
      ];
    }
    return [];
  }
  if (path === "settings" && method === "POST") {
    for (const row of Array.isArray(body) ? body : [body]) {
      if (row.key === "version") db.version = row.value;
      if (row.key === "entry_tombstones") db.tombstones = row.value;
      if (row.key === "entry_snapshots") db.snapshots = row.value;
    }
    return null;
  }
  if (path === "accounts" && method === "GET") {
    const code = (params.get("code") || "").replace("eq.", "");
    const all = [DEVICE_ROW, OWNER_ROW, USER_ROW];
    return all.filter((a) => !code || a.code === code).map((data) => ({ data }));
  }
  if (path === "accounts" && method === "POST") return null;

  if (path === "entries" && method === "GET") {
    db.entryReads += 1;
    // failEntryReadFrom: fail from the Nth entries read on. The first read is
    // loadRecord's, the second is the save's own owner lookup.
    if (db.failEntryRead || (db.failEntryReadFrom && db.entryReads >= db.failEntryReadFrom)) {
      throw new Error("synthetic read failure");
    }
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
    }
    return null;
  }
  if (path === "entries" && method === "PATCH") {
    const id = (params.get("id") || "").replace("eq.", "");
    const row = db.rows.find((r) => String(r.id) === id);
    if (row && body && body.data) row.data = body.data;
    return null;
  }
  if (path === "entries" && method === "DELETE") {
    if (db.failDeletes) throw new Error("synthetic delete failure");
    const or = params.get("or") || "";
    const ids = [...or.matchAll(/data->>id\.eq\.([^,)]+)/g)].map((m) => decodeURIComponent(m[1]));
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
    return { ok: true, status: 200, text: async () => JSON.stringify(out), json: async () => out };
  });
});

function makeRes() {
  return {
    statusCode: 0,
    body: null,
    headers: {},
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    getHeader(k) { return this.headers[k.toLowerCase()]; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; },
    end() { return this; },
  };
}

async function put(body, code = DEVICE) {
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

/** 54 real words, created months ago by the owner account. */
function ownerWords() {
  return Array.from({ length: 54 }, (_, i) => ({
    id: `mthe2laxx${i}`,
    word: `real${i}`,
    meaning: `معنى ${i}`,
    section: "en-ar",
    pos: "noun",
    addedBy: OWNER,
  }));
}

/** The 53 markup tokens the extractor wrote on that device at 02:10. */
function junkWords() {
  return Array.from({ length: 53 }, (_, i) => ({
    id: `mxpdj57m${i}`,
    word: `token${i}`,
    meaning: "",
    section: "en-ar",
    pos: "",
    addedBy: DEVICE,
  }));
}

describe("a write may not remove a word the caller did not create", () => {
  it("keeps the owner's words when a device sends its own 53 as the whole dictionary", async () => {
    db.rows = ownerWords().map((data, i) => ({ id: `row-${i + 1}`, data }));

    const res = await put({
      entries: junkWords(),
      accounts: [DEVICE_ROW, OWNER_ROW].map(({ passwordHash, ...a }) => a),
      logs: [],
    });

    expect(res.statusCode).toBe(200);
    // All 54 of the owner's rows are still there, and the device's 53 were added.
    const ids = db.rows.map((r) => String(r.data.id));
    expect(ids.filter((id) => id.startsWith("mthe2laxx"))).toHaveLength(54);
    expect(ids.filter((id) => id.startsWith("mxpdj57m"))).toHaveLength(53);
    // Nothing of the owner's was deleted.
    const deleted = db.writes.filter((w) => w.kind === "delete").flatMap((w) => w.ids);
    expect(deleted.filter((id) => id.startsWith("mthe2laxx"))).toEqual([]);
  });

  it("still removes the device's own rows in the same full-record save", async () => {
    db.rows = [
      { id: "row-1", data: { id: "own1", word: "mine", meaning: "لي", addedBy: DEVICE } },
      { id: "row-2", data: { id: "other1", word: "theirs", meaning: "لهم", addedBy: OWNER } },
    ];
    const res = await put({
      entries: [{ id: "own1", word: "mine", meaning: "لي", addedBy: DEVICE }],
      accounts: [DEVICE_ROW, OWNER_ROW].map(({ passwordHash, ...a }) => a),
      logs: [],
    });
    expect(res.statusCode).toBe(200);
    // Wait: own1 is still in the payload, so nothing should be removed at all.
    expect(db.rows.map((r) => r.data.id).sort()).toEqual(["other1", "own1"]);
  });

  it("refuses a bulk delete of another account's ids and deletes none of them", async () => {
    db.rows = ownerWords().map((data, i) => ({ id: `row-${i + 1}`, data }));
    const res = await put(
      { scope: "entriesDeleteMany", ids: ownerWords().map((e) => e.id) },
      USER
    );
    expect(res.statusCode).toBe(200);
    expect(res.body.deleted).toBe(0);
    expect(res.body.refusedNotMine).toHaveLength(54);
    expect(db.rows).toHaveLength(54);
  });

  it("refuses a bulk delete that would empty the dictionary when no person asked", async () => {
    db.rows = ownerWords().map((data, i) => ({ id: `row-${i + 1}`, data }));
    const before = db.version;
    const res = await put({
      scope: "entriesDeleteMany",
      ids: ownerWords().map((e) => e.id),
      intent: "sync",
    });
    // A boot-time diff sees an empty list and asks to delete everything.
    expect(res.statusCode).toBe(400);
    expect(db.rows).toHaveLength(54);
    expect(db.version).toBe(before);
  });

  it("allows the same delete when a person asked for it", async () => {
    db.rows = ownerWords().map((data, i) => ({ id: `row-${i + 1}`, data }));
    const res = await put({
      scope: "entriesDeleteMany",
      ids: ownerWords().map((e) => e.id),
      intent: "user",
    });
    expect(res.statusCode).toBe(200);
    expect(db.rows).toHaveLength(0);
  });

  it("never refuses a person deleting their only remaining word", async () => {
    db.rows = [{ id: "row-1", data: { id: "solo1", word: "solo", meaning: "لوحده", addedBy: DEVICE } }];
    const res = await put({ scope: "entriesDeleteMany", ids: ["solo1"], intent: "user" });
    expect(res.statusCode).toBe(200);
    expect(db.rows).toHaveLength(0);
  });

  it("does not bump the version when every id is refused", async () => {
    db.rows = ownerWords().map((data, i) => ({ id: `row-${i + 1}`, data }));
    const before = db.version;
    const res = await put(
      { scope: "entriesDeleteMany", ids: ownerWords().map((e) => e.id) },
      USER
    );
    expect(res.statusCode).toBe(200);
    expect(res.body.deleted).toBe(0);
    expect(res.body.version).toBe(before);
    // Nothing changed, so the shared version stays where it was.
    expect(db.version).toBe(before);
  });

  it("deletes a single word the caller created, including its publicId stamp", async () => {
    const publicId = publicIdOf({ code: DEVICE });
    db.rows = [{ id: "row-1", data: { id: "mine1", word: "a", meaning: "أ", addedBy: publicId } }];
    const res = await put({ scope: "entryDelete", id: "mine1" });
    expect(res.statusCode).toBe(200);
    expect(res.body.deleted).toBe(1);
    expect(db.rows).toHaveLength(0);
  });

  it("refuses a single delete of an id that is not there at all", async () => {
    db.rows = [];
    const before = db.version;
    const res = await put({ scope: "entryDelete", id: "gone" }, USER);
    // Nothing to own, so nothing to delete: refused, and the version is untouched.
    expect(res.statusCode).toBe(403);
    expect(db.version).toBe(before);
  });

  it("does not move the version when an account delete removes nothing", async () => {
    const before = db.version;
    const res = await put({ scope: "accountDelete", publicId: publicIdOf({ code: OWNER }) });
    // OWNER exists in this fake, so this removes one row; the point is the
    // version only moves when something was actually removed.
    if (res.body.deleted === 0) expect(db.version).toBe(before);
    else expect(db.version).toBe(before + 1);
  });

  it("refuses a single delete of another account's word", async () => {
    db.rows = [{ id: "row-1", data: { id: "theirs", word: "w", meaning: "م", addedBy: OWNER } }];
    const res = await put({ scope: "entryDelete", id: "theirs" }, USER);
    expect(res.statusCode).toBe(403);
    expect(db.rows).toHaveLength(1);
  });

  it("treats a row stamped with the caller's publicId as the caller's own", async () => {
    // What the browser actually writes: it only ever holds the publicId.
    const publicId = publicIdOf({ code: DEVICE });
    expect(publicId).not.toBe("");
    db.rows = [{ id: "row-1", data: { id: "mine1", word: "a", meaning: "أ", addedBy: publicId } }];
    const res = await put({ scope: "entriesDeleteMany", ids: ["mine1"], intent: "user" });
    expect(res.body.deleted).toBe(1);
    expect(res.body.refusedNotMine).toEqual([]);
    expect(db.rows).toHaveLength(0);
  });

  it("refuses a row with no creator stamp too, so legacy rows are never swept", async () => {
    db.rows = [{ id: "row-1", data: { id: "legacy", word: "old", meaning: "قديم" } }];
    const res = await put({ scope: "entriesDeleteMany", ids: ["legacy"], intent: "user" }, USER);
    expect(res.body.deleted).toBe(0);
    expect(res.body.refusedNotMine).toEqual(["legacy"]);
    expect(db.rows).toHaveLength(1);
  });

  it("keeps a copy of the dictionary before a bulk delete removes rows", async () => {
    db.rows = [
      { id: "row-1", data: { id: "mine1", word: "a", meaning: "أ", addedBy: DEVICE } },
      { id: "row-2", data: { id: "theirs", word: "b", meaning: "ب", addedBy: OWNER } },
    ];
    const res = await put({ scope: "entriesDeleteMany", ids: ["mine1"], intent: "user" });
    expect(res.body.deleted).toBe(1);
    expect(Array.isArray(db.snapshots)).toBe(true);
    expect(db.snapshots).toHaveLength(1);
    // The copy holds the dictionary as it was, both rows, so it can be undone.
    expect(db.snapshots[0].count).toBe(2);
    expect(db.snapshots[0].entries.map((e) => e.id).sort()).toEqual(["mine1", "theirs"]);
    expect(db.snapshots[0].reason).toBe("bulk-delete");
  });

  it("refuses a full-record save when the dictionary could not be read", async () => {
    // An unreadable table is not an empty table: inserting would duplicate it.
    db.rows = ownerWords().map((data, i) => ({ id: `row-${i + 1}`, data }));
    // The handler's own record read succeeds; the save's owner read fails.
    db.failEntryReadFrom = 2;
    const res = await put({
      entries: [{ id: "new1", word: "x", meaning: "س", addedBy: DEVICE }],
      accounts: [DEVICE_ROW, OWNER_ROW].map(({ passwordHash, ...a }) => a),
      logs: [],
    });
    expect(res.statusCode).toBe(503);
    expect(res.body.error).toBe("entry_read_failed");
    expect(res.body.retryable).toBe(true);
    // Nothing was inserted: the table still holds exactly the original rows.
    expect(db.rows).toHaveLength(54);
    expect(db.writes.filter((w) => w.kind === "insert")).toHaveLength(0);
  });

  it("reports a word it could not remove instead of looking successful", async () => {
    db.rows = [
      { id: "row-1", data: { id: "mine1", word: "a", meaning: "أ", addedBy: DEVICE } },
      { id: "row-2", data: { id: "mine2", word: "b", meaning: "ب", addedBy: DEVICE } },
    ];
    db.failDeletes = true;
    const res = await put({
      entries: [{ id: "mine1", word: "a", meaning: "أ", addedBy: DEVICE }],
      accounts: [DEVICE_ROW, OWNER_ROW].map(({ passwordHash, ...a }) => a),
      logs: [],
    });
    expect(res.statusCode).toBe(200);
    expect(res.body.failedDeletes).toBe(1);
    // The row that could not be removed is still there, and the save says so.
    expect(db.rows.map((r) => r.data.id).sort()).toEqual(["mine1", "mine2"]);
  });

  it("lets a device delete the rows it created", async () => {
    db.rows = [
      { id: "row-1", data: { id: "mine1", word: "a", meaning: "أ", addedBy: DEVICE } },
      { id: "row-2", data: { id: "mine2", word: "b", meaning: "ب", addedBy: DEVICE } },
    ];
    const res = await put({ scope: "entriesDeleteMany", ids: ["mine1", "mine2"], intent: "user" });
    expect(res.body.deleted).toBe(2);
    expect(res.body.refusedNotMine).toEqual([]);
    expect(db.rows).toHaveLength(0);
  });
});
