/**
 * Local API host for end-to-end runs.
 *
 * Vercel gives each handler a (req, res) pair; this does the same over plain
 * node:http so the real api/*.js modules can be exercised with curl against a
 * synthetic database. Not production code, not imported by the app.
 *
 *   node scripts/dev/api-host.mjs
 *
 * Env it reads: PORT (default 8787), SESSION_SECRET, SUPABASE_URL.
 */
import http from "node:http";

const PORT = Number(process.env.PORT || 8787);

const ROUTES = {
  "/api/session": new URL("../../api/session.js", import.meta.url).href,
  "/api/signup": new URL("../../api/signup.js", import.meta.url).href,
  "/api/auth": new URL("../../api/auth.js", import.meta.url).href,
  "/api/auth-google": new URL("../../api/auth.js", import.meta.url).href,
  "/api/jsonbin": new URL("../../api/jsonbin.js", import.meta.url).href,
  "/api/push": new URL("../../api/push.js", import.meta.url).href,
  "/api/push-send-reminders": new URL("../../api/push-send-reminders.js", import.meta.url).href,
};

const handlers = new Map();

async function loadHandler(path) {
  if (!handlers.has(path)) {
    const mod = await import(ROUTES[path]);
    handlers.set(path, mod.default);
  }
  return handlers.get(path);
}

/** Minimal Vercel-ish res shim. */
function makeRes(nodeRes) {
  const res = {
    statusCode: 200,
    headers: {},
    setHeader(key, value) {
      this.headers[key.toLowerCase()] = value;
      nodeRes.setHeader(key, value);
    },
    getHeader(key) {
      return this.headers[key.toLowerCase()];
    },
    status(code) {
      this.statusCode = code;
      nodeRes.statusCode = code;
      return this;
    },
    json(payload) {
      const body = JSON.stringify(payload);
      nodeRes.setHeader("content-type", "application/json");
      nodeRes.end(body);
      return this;
    },
    end(body) {
      nodeRes.end(body);
      return this;
    },
  };
  return res;
}

function readBody(req) {
  return new Promise((resolve) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
    });
    req.on("end", () => {
      if (!raw) return resolve(undefined);
      try {
        resolve(JSON.parse(raw));
      } catch {
        resolve(raw);
      }
    });
  });
}

const server = http.createServer(async (nodeReq, nodeRes) => {
  const url = new URL(nodeReq.url, `http://127.0.0.1:${PORT}`);
  const handlerPath = ROUTES[url.pathname];
  if (!handlerPath) {
    nodeRes.writeHead(404, { "content-type": "application/json" });
    nodeRes.end(JSON.stringify({ error: "no_route", path: url.pathname }));
    return;
  }

  const query = {};
  for (const [key, value] of url.searchParams.entries()) query[key] = value;

  const body = await readBody(nodeReq);
  const req = {
    method: nodeReq.method,
    url: nodeReq.url,
    headers: nodeReq.headers,
    query,
    body,
    socket: nodeReq.socket,
  };

  try {
    const handler = await loadHandler(url.pathname);
    await handler(req, makeRes(nodeRes));
  } catch (err) {
    nodeRes.writeHead(500, { "content-type": "application/json" });
    nodeRes.end(JSON.stringify({ error: "handler_crash", message: String(err && err.stack) }));
  }
});

server.listen(PORT, "127.0.0.1", () => {
  process.stdout.write(`api-host listening on http://127.0.0.1:${PORT}\n`);
});
