/** `gafol wait`: block until the human submits, releases the agent, or closes the session. */
import { watch, type FSWatcher } from "node:fs";
import * as v from "valibot";
import {
  EXIT,
  failWith,
  parseFlags,
  printJson,
  reportError,
  targetSession,
  usageError,
  type CliCommand,
} from "../../cli/runtime.ts";
import { parseWith } from "../../shared/parse.ts";
import { err, ok, type Result } from "../../shared/result.ts";
import { readLog, withLock, type LockError } from "../../store/event-log.ts";
import type { SessionPaths } from "../../store/paths.ts";
import { advanceCursor, pendingWakeEvents, registrationDecision, type Cursor, type Registration, type WaitOutput } from "./core.ts";
import {
  markDelivering,
  processAlive,
  readCursor,
  readWaiter,
  removeWaiter,
  writeCursor,
  writeWaiter,
  type CursorError,
} from "./files.ts";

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
const WATCH_DEBOUNCE_MS = 50;

/** What to print, and the cursor to store once it has been printed. */
type Wake = { readonly output: Exclude<WaitOutput, { status: "timeout" }>; readonly next: Cursor };

type WaitError = CursorError | LockError | { readonly kind: "internal_error"; readonly message: string };

/** Pending wake events or a closed session, read without taking the lock. */
const scan = (paths: SessionPaths): Result<Wake | null, CursorError> => {
  const cursor = readCursor(paths);
  if (!cursor.ok) return cursor;
  const log = readLog(paths);
  const rejected = new Set(log.projection.rejected.map((r) => r.seq));
  const pending = pendingWakeEvents(log.events, cursor.value, rejected);
  if (pending.length > 0) {
    return ok({ output: { status: "event", events: pending }, next: advanceCursor(cursor.value, pending) });
  }
  if (log.projection.board?.state === "closed") {
    return ok({ output: { status: "closed", events: [] }, next: cursor.value });
  }
  return ok(null);
};

/**
 * One check of the log. Idle checks only read; the lock is taken only once
 * there is something to deliver, so a waiting process creates no files (and
 * does not wake itself through the directory watcher). Under the lock the
 * log is read again and the waiter is marked as delivering: a release
 * checked under the same lock either lands before (and is delivered now) or
 * after (and is refused because nobody waits any more).
 */
const check = (paths: SessionPaths): Result<Wake | null, WaitError> => {
  const quick = scan(paths);
  if (!quick.ok || quick.value === null) return quick;
  const locked = withLock(paths, () => {
    const r = scan(paths);
    if (r.ok && r.value !== null) markDelivering(paths, process.pid);
    return r;
  });
  return locked.ok ? locked.value : locked;
};

type WaitResult = Result<Wake | null, WaitError>;

/** Resolve with the first wake-up, null on timeout, or an error. */
const waitForWake = (paths: SessionPaths, timeoutMs: number | undefined): Promise<WaitResult> =>
  new Promise((resolve) => {
    let watcher: FSWatcher | undefined;
    let debounce: NodeJS.Timeout | undefined;
    let done = false;
    const finish = (out: WaitResult) => {
      if (done) return;
      done = true;
      watcher?.close();
      clearInterval(poll);
      clearTimeout(timer);
      clearTimeout(debounce);
      resolve(out);
    };
    const tick = () => {
      if (done) return;
      try {
        const out = check(paths);
        if (!out.ok || out.value !== null) finish(out);
      } catch (e) {
        finish(err({ kind: "internal_error", message: e instanceof Error ? e.message : String(e) }));
      }
    };
    // fs.watch gives prompt wake-ups; the poll covers platforms where it misses events.
    // Inside some sandboxes fs.watch is unavailable (e.g. EMFILE); polling still works.
    // Only the log matters: waiter.json, the cursor and the lock change for other reasons.
    try {
      watcher = watch(paths.dir, (_type, file) => {
        if (file !== null && file !== "events.jsonl") return;
        clearTimeout(debounce);
        debounce = setTimeout(tick, WATCH_DEBOUNCE_MS);
      });
      watcher.on("error", () => watcher?.close());
    } catch {
      watcher = undefined;
    }
    const poll = setInterval(tick, POLL_MS);
    const timer = timeoutMs === undefined ? undefined : setTimeout(() => finish(ok(null)), timeoutMs);
    tick();
  });

/** Claim the session for this process, unless another live wait owns it. */
const register = (paths: SessionPaths, timeoutMs: number | undefined): Result<Registration, LockError> => {
  const now = new Date();
  return withLock(paths, () => {
    const decision = registrationDecision(readWaiter(paths), processAlive, process.pid);
    if (decision.kind === "register") {
      writeWaiter(paths, {
        pid: process.pid,
        started_at: now.toISOString(),
        timeout_at: timeoutMs === undefined ? null : new Date(now.getTime() + timeoutMs).toISOString(),
        delivering: false,
      });
    }
    return decision;
  });
};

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
\`gafol wait\` returns all of them at once without waiting.

Delivery is at least once. An event counts as delivered only after its JSON
was written to stdout; if \`gafol wait\` is killed in between, the next wait
returns the same event again with the same seq. Skip events whose seq you
have already handled.

Only one \`gafol wait\` runs per session. While one is running, another exits
at once with "already_waiting" (exit 1), naming the running wait's pid and
when it times out. A background wait from earlier is usually still yours:
wait for its result instead of starting another. Prefer --timeout so that a
forgotten wait ends by itself; otherwise the user can stop it with the kill
command in the error.

Options:
  --session <id>   Target session
  --timeout <sec>  Give up after this many seconds (default: wait forever)

Output (stdout, JSON):
  { "status": "event", "session_id": "...", "events": [
      { "seq": 14, "event": "human_submit", "actor": "human", "timestamp": "...",
        "responses": [
          { "topic_id": "T1", "action": "investigate", "comment": "measure it first" },
          { "topic_id": "T2", "action": "question", "comment": "does it work offline?" },
          { "topic_id": "T2", "action": "decide", "chosen_option": "A", "comment": "go" }
        ] } ] }
  { "status": "timeout" }                      (exit 124)
  { "status": "closed", "session_id": "...", "events": [] }
                                               (session already closed, nothing pending)

Errors (stderr, JSON, exit 1):
  { "error": { "kind": "already_waiting", "message": "...", "pid": 4242,
               "started_at": "...", "timeout_at": "..." | null } }
  { "error": { "kind": "cursor_corrupt", "message": "... how to recover ...", "path": "..." } }
  { "error": { "kind": "lock_timeout" | "lock_lost", "message": "..." } }   (retry)

Actions in responses and what they did to the topic:
  decide       → status decided (chosen_option, comment as reason)
  investigate  → status investigating: research more, then report with a reply
  defer        → status deferred: leave it for a later session
  question     → a question or objection in comment; a proposed topic reopens as open

How to respond:
  - Answer every question and report on every investigate with
    \`gafol topic reply\`. Do not overwrite the topic's summary with the answer;
    the summary defines the question and stays as it is.
  - One submission can hold several questions on the same topic, and at most
    one decide, investigate or defer per topic. Answer all the questions.
  - A question can come together with a decide, as for T2 above. The topic is
    decided, but the question still needs an answer: reply to it and leave the
    status alone.
  - Your own replies do not wake \`gafol wait\`, so you can reply and then wait.

Exit codes: 0 event/closed, 124 timeout, 1 error (see above, or session not found).

Example (Claude Code): run in the background, then react to its output
  gafol wait --timeout 3600`,
  run: async (argv, ctx) => {
    const flags = parseFlags(argv, { session: { type: "string" }, timeout: { type: "string" } });
    if (!flags.ok) return usageError(ctx, flags.error.message, "wait");
    const f = flags.value.values;
    const timeout = f.timeout === undefined ? undefined : parseWith(TimeoutSchema, f.timeout, "--timeout");
    if (timeout && !timeout.ok) return usageError(ctx, timeout.error.message, "wait");
    const timeoutMs = timeout ? timeout.value * 1000 : undefined;
    const target = targetSession(ctx, f.session);
    if (!target.ok) return target.error;
    const { paths, board } = target.value;

    const registered = register(paths, timeoutMs);
    if (!registered.ok) return reportError(ctx, registered.error);
    if (registered.value.kind === "refuse") {
      const w = registered.value.waiter;
      return failWith(ctx, EXIT.error, {
        kind: "already_waiting",
        message:
          `another gafol wait (pid ${w.pid}, started ${w.started_at}) is already waiting on session ` +
          `${board.session_id}. If it is your earlier background wait, read its result when it ends. ` +
          (w.timeout_at ? `It times out at ${w.timeout_at}. ` : "It has no timeout. ") +
          `To stop it, ask the user to run: kill ${w.pid}`,
        pid: w.pid,
        started_at: w.started_at,
        timeout_at: w.timeout_at,
      });
    }

    const onSignal = (signal: NodeJS.Signals) => {
      removeWaiter(paths, process.pid);
      process.exit(signal === "SIGINT" ? 130 : 143);
    };
    process.once("SIGINT", onSignal);
    process.once("SIGTERM", onSignal);
    try {
      const out = await waitForWake(paths, timeoutMs);
      if (!out.ok) return reportError(ctx, out.error);
      if (out.value === null) {
        await printJson(ctx, { status: "timeout" });
        return EXIT.timeout;
      }
      const { output, next } = out.value;
      // The cursor moves only after stdout accepted the JSON: if printing
      // fails or the process dies first, the next wait delivers it again.
      await printJson(ctx, { status: output.status, session_id: board.session_id, events: output.events });
      writeCursor(paths, next);
      return EXIT.ok;
    } finally {
      process.off("SIGINT", onSignal);
      process.off("SIGTERM", onSignal);
      removeWaiter(paths, process.pid);
    }
  },
};
