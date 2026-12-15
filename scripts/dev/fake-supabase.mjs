/**
 * A synthetic Supabase REST layer, for local end-to-end runs.
 *
 * It answers only what these API handlers ask for, from memory:
 *   GET    /rest/v1/accounts?select=data
 *   GET    /rest/v1/accounts?code=eq.X
 *   POST   /rest/v1/accounts?on_conflict=code      (upsert {code, data})
 *   POST   /rest/v1/accounts
 *   DELETE /rest/v1/accounts?code=eq.X
 *   GET    /rest/v1/settings
 *   POST   /rest/v1/settings?on_conflict=key
 *   GET    /rest/v1/entries?select=data
 *
 * Nothing here is production code: it exists so the real handlers can be driven
 * over HTTP without a real database.
 */
import http from "node:http";

export function createFakeSupabase({ port = 0, seed = [] } = {}) {
  /** @type {Map<string, object>} code → account row */
  const accounts = new Map();
  for (const account of seed) accounts.set(account.code, { ...account });
  /** @type {Map<string, unknown>} */
  const settings = new Map([["version", 0]]);
  const entries = [];

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    const send = (status, payload) => {
      const body = payload === undefined ? "" : JSON.stringify(payload);
      res.writeHead(status, {
        "content-type": "application/json",
        "content-length": Buffer.byteLength(body),
      });
      res.end(body);
    };
    const readBody = () =>
      new Promise((resolve) => {
        let raw = "";
        req.on("data", (c) => {
          raw += c;
        });
        req.on("end", () => {
          try {
            resolve(raw ? JSON.parse(raw) : null);
          } catch {
            resolve(null);
          }
        });
      });

    (async () => {
      if (!url.pathname.startsWith("/rest/v1/")) return send(404, { error: "not_found" });
      const table = url.pathname.slice("/rest/v1/".length);
      const method = req.method || "GET";

      if (table === "accounts") {
        const codeEq = url.searchParams.get("code");
        if (method === "GET" && codeEq && codeEq.startsWith("eq.")) {
          const code = decodeURIComponent(codeEq.slice(3));
          const row = accounts.get(code);
          return send(200, row ? [{ data: row }] : []);
        }
        if (method === "GET") {
          return send(200, [...accounts.values()].map((data) => ({ data })));
        }
        if (method === "POST") {
          const rows = (await readBody()) || [];
          for (const row of Array.isArray(rows) ? rows : [rows]) {
            if (row && row.code && row.data) accounts.set(String(row.code), row.data);
          }
          return send(201, null);
        }
        if (method === "DELETE") {
          const code = decodeURIComponent(String(codeEq || "").replace("eq.", ""));
          accounts.delete(code);
          return send(204, null);
        }
        if (method === "PATCH") {
          const code = decodeURIComponent(String(codeEq || "").replace("eq.", ""));
          const patch = (await readBody()) || {};
          const row = accounts.get(code);
          if (row && patch.data) accounts.set(code, patch.data);
          return send(204, null);
        }
        return send(405, { error: "method_not_allowed" });
      }

      if (table === "settings") {
        if (method === "GET") {
          return send(
            200,
            [...settings.entries()].map(([key, value]) => ({ key, value }))
          );
        }
        if (method === "POST") {
          const rows = (await readBody()) || [];
          for (const row of Array.isArray(rows) ? rows : [rows]) {
            if (row && row.key) settings.set(String(row.key), row.value);
          }
          return send(201, null);
        }
        return send(405, { error: "method_not_allowed" });
      }

      if (table === "entries") {
        if (method === "GET") return send(200, entries);
        if (method === "POST") {
          const rows = (await readBody()) || [];
          for (const row of Array.isArray(rows) ? rows : [rows]) {
            if (!row || !row.data) continue;
            const id = String(row.data.id ?? row.id ?? "");
            const idx = entries.findIndex((e) => String(e.data && e.data.id) === id);
            const record = { id: row.id ?? id, data: row.data };
            if (idx >= 0) entries[idx] = record;
            else entries.push(record);
          }
          return send(201, null);
        }
        if (method === "PATCH") {
          await readBody();
          return send(204, null);
        }
        if (method === "DELETE") {
          return send(204, null);
        }
        return send(405, { error: "method_not_allowed" });
      }

      if (table === "logs") {
        if (method === "GET") return send(200, []);
        return send(201, null);
      }

      return send(404, { error: "unknown_table", table });
    })().catch((err) => send(500, { error: String(err && err.message) }));
  });

  return new Promise((resolve) => {
    server.listen(port, "127.0.0.1", () => {
      const address = server.address();
      resolve({
        url: `http://127.0.0.1:${address.port}`,
        port: address.port,
        close: () => new Promise((r) => server.close(r)),
        dump: () => [...accounts.values()],
        settingsDump: () => [...settings.entries()],
      });
    });
  });
}
