/**
 * Sliding-window rate limit via Upstash Redis REST.
 *
 * Two different failure modes, deliberately:
 *   - Redis not configured: open, so local dev and a self-hosted install keep
 *     working.
 *   - Redis configured but erroring: closed for `sensitive` buckets (sign-in,
 *     signup), open for the rest. A broken counter must not turn the login
 *     endpoint into an unthrottled password oracle.
 *
 * Usage:
 *   const { allowed, remaining } = await rateLimit(`login:${ip}`, { limit: 20, windowMs: 60_000 });
 *   if (!allowed) return res.status(429).json({ error: "rate_limited" });
 */

import { redisConfigured, redisCommand } from "./redis.js";

/**
 * @param {string} key - logical bucket, e.g. "login:1.2.3.4"
 * @param {{ limit?: number, windowMs?: number }} opts
 * @returns {Promise<{ allowed: boolean, remaining: number, configured: boolean }>}
 */
function isProduction() {
  const env = String(process.env.VERCEL_ENV || "").toLowerCase();
  if (env) return env === "production";
  return String(process.env.NODE_ENV || "").toLowerCase() === "production";
}

export async function rateLimit(key, opts = {}) {
  const limit = Math.max(1, Number(opts.limit) || 30);
  const windowMs = Math.max(1000, Number(opts.windowMs) || 60_000);
  const sensitive = opts.sensitive === true;

  if (!redisConfigured()) {
    if (sensitive && isProduction()) {
      // A production deployment with no counter cannot protect a sign-in
      // endpoint, so it refuses instead of pretending to rate limit.
      return { allowed: false, remaining: 0, limit, windowMs, configured: false, degraded: true };
    }
    return { allowed: true, remaining: limit, limit, windowMs, configured: false };
  }

  const redisKey = `rl:${String(key || "anon").slice(0, 180)}`;
  try {
    const count = Number(await redisCommand("INCR", redisKey)) || 1;
    if (count === 1) {
      // First hit in window — set TTL in seconds
      const ttlSec = Math.ceil(windowMs / 1000);
      await redisCommand("EXPIRE", redisKey, String(ttlSec));
    }
    const remaining = Math.max(0, limit - count);
    return {
      allowed: count <= limit,
      remaining,
      limit,
      windowMs,
      configured: true,
    };
  } catch (err) {
    console.warn("[rateLimit] Redis error:", err?.message || err);
    if (sensitive) {
      // Refuse rather than let the counter silently disappear.
      return { allowed: false, remaining: 0, limit, windowMs, configured: true, degraded: true };
    }
    return { allowed: true, remaining: limit, limit, windowMs, configured: true };
  }
}

/** Best-effort client IP on Vercel / Node. */
export function clientIp(req) {
  const xf = req.headers?.["x-forwarded-for"];
  if (typeof xf === "string" && xf.trim()) {
    return xf.split(",")[0].trim();
  }
  if (Array.isArray(xf) && xf[0]) return String(xf[0]).trim();
  const real = req.headers?.["x-real-ip"];
  if (typeof real === "string" && real.trim()) return real.trim();
  return req.socket?.remoteAddress || "unknown";
}
