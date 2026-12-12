/** Hono application bound to one session: REST + SSE under /api, the SPA everywhere else. */
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { closingRoutes } from "../features/closing/http.ts";
import { reviewRoutes } from "../features/review/http.ts";
import { sessionRoutes } from "../features/session/http.ts";
import type { SessionPaths } from "../store/paths.ts";
import { LOOPBACK_HOSTNAMES, requestGuard } from "./guard.ts";
import type { ServerDeps } from "./http.ts";
import type { BoardHub } from "./hub.ts";

export type AppOptions = {
  readonly paths: SessionPaths;
  readonly hub: BoardHub;
  /** Absolute path of the built SPA (`dist/web`). Omit to serve the API only. */
  readonly webDistDir?: string;
  /** Host names the server may be reached by; null accepts any. Default: loopback names. */
  readonly allowedHostnames?: readonly string[] | null;
};

export const createApp = ({ paths, hub, webDistDir, allowedHostnames = LOOPBACK_HOSTNAMES }: AppOptions): Hono => {
  const app = new Hono();
  app.use("*", requestGuard(allowedHostnames));
  const deps: ServerDeps = { paths, hub };
  for (const routes of [sessionRoutes, reviewRoutes, closingRoutes]) routes(app, deps);
  app.all("/api/*", (c) => c.json({ error: { kind: "not_found", message: "unknown API route" } }, 404));

  if (webDistDir) {
    app.use("/*", serveStatic({ root: webDistDir }));
    // A missing asset is a real 404; any other path falls back to the SPA shell.
    app.get("/assets/*", (c) => c.notFound());
    app.get("*", serveStatic({ root: webDistDir, path: "index.html" }));
  }
  return app;
};
