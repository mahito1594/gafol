/**
 * Request guard against other web pages talking to the local server.
 *
 * - DNS rebinding: a page on evil.example can resolve its own name to
 *   127.0.0.1; the request then carries `Host: evil.example`, so only the
 *   addresses the server is reached by are accepted.
 * - Cross-site POSTs: a form or `fetch(..., { mode: "no-cors" })` can send a
 *   `text/plain` POST without a CORS preflight. State-changing requests must
 *   come from the same origin and carry `Content-Type: application/json`,
 *   which a cross-site page cannot send without a preflight we never answer.
 */
import type { MiddlewareHandler } from "hono";

export const LOOPBACK_HOSTNAMES: readonly string[] = ["127.0.0.1", "localhost", "[::1]"];

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** `allowedHostnames: null` disables the Host check (server bound to all interfaces). */
export const requestGuard = (allowedHostnames: readonly string[] | null): MiddlewareHandler =>
  async (c, next) => {
    const url = new URL(c.req.url);
    if (allowedHostnames !== null && !allowedHostnames.includes(url.hostname)) {
      return c.json({ error: { kind: "forbidden", message: `unexpected Host ${url.host}` } }, 403);
    }
    if (!SAFE_METHODS.has(c.req.method)) {
      const origin = c.req.header("origin");
      if (origin !== undefined && origin !== url.origin) {
        return c.json({ error: { kind: "forbidden", message: `cross-origin request from ${origin}` } }, 403);
      }
      const type = c.req.header("content-type") ?? "";
      if (!/^application\/json\b/i.test(type)) {
        return c.json({ error: { kind: "unsupported_media_type", message: "Content-Type must be application/json" } }, 415);
      }
    }
    await next();
  };
