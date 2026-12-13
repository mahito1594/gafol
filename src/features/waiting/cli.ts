/** `gafol wait`: block until the human submits, releases the agent, or closes the session. */
import { watch, type FSWatcher } from "node:fs";
import * as v from "valibot";
import {
  EXIT,
  parseFlags,
  printJson,
  targetSession,
  usageError,
  type CliCommand,
} from "../../cli/runtime.ts";
import { parseWith } from "../../shared/parse.ts";
import { readLog, withLock } from "../../store/event-log.ts";
import type { SessionPaths } from "../../store/paths.ts";
import { advanceCursor, pendingWakeEvents, type WaitOutput } from "./core.ts";
import { readCursor, removeWaiter, writeCursor, writeWaiter } from "./files.ts";

const MAX_TIMEOUT_SEC = Math.floor(2 ** 31 / 1000) - 1;

const TimeoutSchema = v.pipe(
  v.string(),
  v.transform(Number),
  v.number("--timeout must be a number of seconds"),
  v.minValue(0.1, "--timeout must be positive"),
  // setTimeout cannot represent longer delays (Node clamps them to 1 ms).
  v.maxValue(MAX_TIMEOUT_SEC, `--timeout must be at most ${MAX_TIMEOUT_SEC} seconds; omit it to wait forever`),
);

const POLL_MS = 250;

type Wake = Exclude<WaitOutput, { status: "timeout" }>;

/**
 * One check of the log: deliver pending wake events, report a closed session,
 * or keep waiting. Runs under the log lock so that two concurrent waits never
 * deliver the same event.
 */
const check = (paths: SessionPaths): Wake | null => {
  const r = withLock(paths, (): Wake | null => {
    const log = readLog(paths);
    const cursor = readCursor(paths);
    const rejected = new Set(log.projection.rejected.map((r) => r.seq));
    const pending = pendingWakeEvents(log.events, cursor, rejected);
    if (pending.length > 0) {
      writeCursor(paths, advanceCursor(cursor, pending));
      return { status: "event", events: pending };
    }
    if (log.projection.board?.state === "closed") return { status: "closed", events: [] };
    return null;
  });
  if (!r.ok) throw new Error(r.error.message);
  return r.value;
};

/** Resolve with the first wake-up, or null on timeout. */
const waitForWake = (paths: SessionPaths, timeoutMs: number | undefined): Promise<Wake | null> =>
  new Promise((resolve) => {
    let watcher: FSWatcher | undefined;
    const finish = (out: Wake | null) => {
      watcher?.close();
      clearInterval(poll);
      clearTimeout(timer);
      resolve(out);
    };
    const tick = () => {
      const out = check(paths);
      if (out) finish(out);
    };
    // fs.watch gives prompt wake-ups; the poll covers platforms where it misses events.
    // Inside some sandboxes fs.watch is unavailable (e.g. EMFILE); polling still works.
    try {
      watcher = watch(paths.dir, () => tick());
      watcher.on("error", () => watcher?.close());
    } catch {
      watcher = undefined;
    }
    const poll = setInterval(tick, POLL_MS);
    const timer = timeoutMs === undefined ? undefined : setTimeout(() => finish(null), timeoutMs);
    tick();
  });

export const waitCommand: CliCommand = {
  path: ["wait"],
  summary: "Wait for the human's batched responses from the Web UI",
  help: `Usage: gafol wait [--session <id>] [--timeout <sec>]

Block until the human acts in the Web UI, then print what happened and exit.
Run it in the background after registering topics, and read its output when
it finishes. Wake-up events:

  human_submit   the human sent reactions to one or more topics ([まとめて送信])
  wait_release   the human pressed [チャットへ戻る (待機解除)]: continue in chat
  session_close  the session was closed (from the browser or \`gafol close\`)

Events that arrived while no \`gafol wait\` was running are not lost: the next
\`gafol wait\` returns all of them at once without waiting. Each event is
delivered only once.

Options:
  --session <id>   Target session
  --timeout <sec>  Give up after this many seconds (default: wait forever)

Output (stdout, JSON):
  { "status": "event", "session_id": "...", "events": [
      { "seq": 14, "event": "human_submit", "actor": "human", "timestamp": "...",
        "responses": [
          { "topic_id": "T1", "action": "investigate", "comment": "measure it first" },
          { "topic_id": "T2", "action": "decide", "chosen_option": "A", "comment": "go" }
        ] } ] }
  { "status": "timeout" }                      (exit 124)
  { "status": "closed", "events": [] }         (session already closed, nothing pending)

Actions in responses and what they did to the topic:
  decide       → status decided (chosen_option, comment as reason)
  investigate  → status investigating: research more, then update the topic
  defer        → status deferred: leave it for a later session
  question     → a question or objection in comment; a proposed topic reopens as open

Exit codes: 0 event/closed, 124 timeout, 1 session not found.

Example (Claude Code): run in the background, then react to its output
  gafol wait --timeout 3600`,
  run: async (argv, ctx) => {
    const flags = parseFlags(argv, { session: { type: "string" }, timeout: { type: "string" } });
    if (!flags.ok) return usageError(ctx, flags.error.message, "wait");
    const f = flags.value.values;
    const timeout = f.timeout === undefined ? undefined : parseWith(TimeoutSchema, f.timeout, "--timeout");
    if (timeout && !timeout.ok) return usageError(ctx, timeout.error.message, "wait");
    const target = targetSession(ctx, f.session);
    if (!target.ok) return target.error;
    const { paths, board } = target.value;

    writeWaiter(paths, { pid: process.pid, started_at: new Date().toISOString() });
    const onSignal = (signal: NodeJS.Signals) => {
      removeWaiter(paths, process.pid);
      process.exit(signal === "SIGINT" ? 130 : 143);
    };
    process.once("SIGINT", onSignal);
    process.once("SIGTERM", onSignal);
    try {
      const out = await waitForWake(paths, timeout ? timeout.value * 1000 : undefined);
      if (!out) {
        printJson(ctx, { status: "timeout" });
        return EXIT.timeout;
      }
      printJson(ctx, { status: out.status, session_id: board.session_id, events: out.events });
      return EXIT.ok;
    } finally {
      process.off("SIGINT", onSignal);
      process.off("SIGTERM", onSignal);
      removeWaiter(paths, process.pid);
    }
  },
};
