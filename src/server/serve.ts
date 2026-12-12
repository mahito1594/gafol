/**
 * `gafol serve`: run the Web UI for one session on the host (outside the
 * agent's sandbox). The server stops by itself shortly after the session is
 * closed, and on SIGINT/SIGTERM.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { serve } from "@hono/node-server";
import { EXIT, failWith, parseFlags, targetSession, usageError, type CliCommand, type CliContext } from "../cli/runtime.ts";
import { createApp } from "./app.ts";
import { LOOPBACK_HOSTNAMES } from "./guard.ts";
import { createBoardHub } from "./hub.ts";

/** Time between showing "Closed" in the browser and shutting the server down. */
const CLOSE_GRACE_MS = 1000;

/** The SPA ships next to the bundled CLI: `dist/cli.js` + `dist/web/`. */
export const defaultWebDistDir = (): string => path.resolve(import.meta.dirname, "web");

const openBrowser = (url: string): void => {
  const cmd = process.platform === "darwin" ? "open" : process.platform === "win32" ? "cmd" : "xdg-open";
  const args = process.platform === "win32" ? ["/c", "start", "", url] : [url];
  try {
    spawn(cmd, args, { stdio: "ignore", detached: true }).on("error", () => {}).unref();
  } catch {
    // Opening a browser is best effort; the URL is printed anyway.
  }
};

const PortSchema = (raw: string): number | null => {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 && n <= 65535 ? n : null;
};

export const serveCommand: CliCommand = {
  path: ["serve"],
  summary: "Start the local Web UI for a session (run on the host, not in the sandbox)",
  help: `Usage: gafol serve [session_id] [--port <n>] [--host <addr>] [--no-open]

Start the decision board Web UI for one session and open it in the browser.
Run this in a host terminal (outside the agent sandbox) inside the same
repository. Without session_id the single active session of the repository
is used (GAFOL_SESSION also works).

Options:
  --port <n>     Port to listen on (default 0 = any free port)
  --host <addr>  Address to bind (default 127.0.0.1)
  --no-open      Do not open a browser; just print the URL

The server stops about one second after the session is closed (from the
browser or \`gafol close\`), or on Ctrl+C.`,
  run: (argv, ctx) => runServe(argv, ctx),
};

const runServe = async (argv: string[], ctx: CliContext): Promise<number> => {
  const flags = parseFlags(
    argv,
    { port: { type: "string" }, host: { type: "string" }, "no-open": { type: "boolean" } },
    true,
  );
  if (!flags.ok) return usageError(ctx, flags.error.message, "serve");
  const { values: f, positionals } = flags.value;
  if (positionals.length > 1) return usageError(ctx, "at most one session_id", "serve");
  const port = PortSchema(f.port ?? "0");
  if (port === null) return usageError(ctx, "--port must be an integer between 0 and 65535", "serve");
  const hostname = f.host ?? "127.0.0.1";

  const target = targetSession(ctx, positionals[0]);
  if (!target.ok) return target.error;
  const { paths, board } = target.value;

  const webDistDir = ctx.env.GAFOL_WEB_DIR ? path.resolve(ctx.env.GAFOL_WEB_DIR) : defaultWebDistDir();
  if (!existsSync(path.join(webDistDir, "index.html"))) {
    ctx.stderr(`gafol: warning: Web UI assets not found in ${webDistDir} (run \`pnpm build\`)\n`);
  }

  const hub = createBoardHub(paths);
  // Binding to every interface means the user expects access by other names.
  const anyHost = hostname === "0.0.0.0" || hostname === "::";
  const allowedHostnames = anyHost ? null : [...LOOPBACK_HOSTNAMES, hostname.includes(":") ? `[${hostname}]` : hostname];
  const app = createApp({ paths, hub, webDistDir, allowedHostnames });

  return new Promise<number>((resolve) => {
    const server = serve({ fetch: app.fetch, port, hostname }, (info: AddressInfo) => {
      const url = `http://${hostname.includes(":") ? `[${hostname}]` : hostname}:${info.port}/`;
      ctx.stdout(`gafol: serving "${board.title}" (${board.session_id}) at ${url}\n`);
      ctx.stdout("gafol: press Ctrl+C to stop\n");
      if (!f["no-open"]) openBrowser(url);
    });

    // Listening errors (port in use, address not available) are reported
    // as a CLI error instead of an uncaught exception.
    server.on("error", (e: NodeJS.ErrnoException) => {
      hub.stop();
      process.off("SIGINT", onSigint);
      process.off("SIGTERM", onSigterm);
      resolve(
        failWith(ctx, EXIT.error, {
          kind: "listen_error",
          message: `cannot listen on ${hostname}:${port}: ${e.code ?? e.message}`,
        }),
      );
    });

    let stopping = false;
    const stop = (reason: string, code: number) => {
      if (stopping) return;
      stopping = true;
      ctx.stdout(`gafol: stopping (${reason})\n`);
      hub.stop();
      process.off("SIGINT", onSigint);
      process.off("SIGTERM", onSigterm);
      server.close(() => resolve(code));
      if ("closeAllConnections" in server) server.closeAllConnections();
    };
    const onSigint = () => stop("SIGINT", EXIT.ok);
    const onSigterm = () => stop("SIGTERM", EXIT.ok);
    process.on("SIGINT", onSigint);
    process.on("SIGTERM", onSigterm);

    const stopWhenClosed = (state: string) => {
      if (state === "closed") setTimeout(() => stop("session closed", EXIT.ok), CLOSE_GRACE_MS);
    };
    hub.subscribe((s) => stopWhenClosed(s.board.state));
    hub.start();
    stopWhenClosed(hub.current().board.state);
  });
};
