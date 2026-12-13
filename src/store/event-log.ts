/**
 * The append-only event log (`events.jsonl`): the single source of truth that
 * the sandboxed CLI and the host-side server share.
 *
 * Writers go through `commit`, which holds a lock directory while it replays
 * the log, asks a pure `decide` function for new events, checks them with the
 * projection, assigns consecutive `seq` numbers and appends them in one write.
 */
import { appendFileSync, mkdirSync, readFileSync, rmdirSync, statSync } from "node:fs";
import { parseBoardEvent, stamp, type BoardEvent, type NewEvent } from "../board/events.ts";
import type { BoardState } from "../board/model.ts";
import { applyEvent, project, type DomainError, type Projection } from "../board/projection.ts";
import { parseJson } from "../shared/parse.ts";
import { err, ok, type Result } from "../shared/result.ts";
import type { SessionPaths } from "./paths.ts";

// ---------------------------------------------------------------------------
// Pure log decoding
// ---------------------------------------------------------------------------

export type MalformedLine = { readonly line: number; readonly message: string };

export type DecodedLog = {
  readonly events: readonly BoardEvent[];
  readonly malformed: readonly MalformedLine[];
  /** Highest seq seen in any parsable line; new events continue from here. */
  readonly max_seq: number;
  /** The text does not end with a newline (a crashed write or a manual edit). */
  readonly unterminated: boolean;
};

/**
 * Decode the log text. Undecodable lines are reported, not fatal. A final
 * line without a trailing newline counts only if it is a complete event
 * (e.g. the newline was lost in a manual edit); otherwise it is a write in
 * progress and is ignored.
 */
export const decodeLog = (text: string): DecodedLog => {
  const lines = text.split("\n");
  // The element after the last "\n" is "" or an unterminated line.
  const tail = lines.pop() ?? "";
  const events: BoardEvent[] = [];
  const malformed: MalformedLine[] = [];
  let max_seq = 0;
  const accept = (e: BoardEvent) => {
    events.push(e);
    max_seq = Math.max(max_seq, e.seq);
  };
  const decode = (raw: string) => {
    const json = parseJson(raw);
    return json.ok ? parseBoardEvent(json.value) : json;
  };
  lines.forEach((raw, i) => {
    if (raw.trim() === "") return;
    const parsed = decode(raw);
    if (parsed.ok) accept(parsed.value);
    else malformed.push({ line: i + 1, message: parsed.error.message });
  });
  if (tail.trim() !== "") {
    const parsed = decode(tail);
    if (parsed.ok) accept(parsed.value);
  }
  return { events, malformed, max_seq, unterminated: tail !== "" };
};

export const encodeEvents = (events: readonly BoardEvent[]): string =>
  events.map((e) => `${JSON.stringify(e)}\n`).join("");

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

export type LoadedLog = DecodedLog & { readonly projection: Projection };

export const readLog = (paths: SessionPaths): LoadedLog => {
  let text = "";
  try {
    text = readFileSync(paths.events, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  const decoded = decodeLog(text);
  return { ...decoded, projection: project(decoded.events) };
};

// ---------------------------------------------------------------------------
// Locking
// ---------------------------------------------------------------------------

/**
 * A lock is held for a few milliseconds (one replay and one append), so one
 * older than this was left by a crashed or suspended writer.
 */
const LOCK_STALE_MS = 5_000;
/**
 * How long to wait for the lock. It must exceed LOCK_STALE_MS so that a lock
 * left by a crash is taken over within one wait instead of failing.
 */
const LOCK_TIMEOUT_MS = 8_000;
/** A takeover lock is held for microseconds; one this old was left by a crash. */
const TAKEOVER_STALE_MS = 30_000;
const sleepSync = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

const errno = (e: unknown) => (e as NodeJS.ErrnoException).code;

export type LockError = {
  /** lock_timeout: could not acquire it; lock_lost: another process took it over meanwhile. */
  readonly kind: "lock_timeout" | "lock_lost";
  readonly message: string;
};

export type LockOptions = { readonly staleMs?: number; readonly timeoutMs?: number };

/**
 * Identity of one lock directory. A directory recreated at the same path by
 * another process differs in birth time even if the inode number is reused.
 */
type LockToken = { readonly ino: bigint; readonly birthtimeNs: bigint };

const tokenOf = (lockPath: string): LockToken | null => {
  try {
    const s = statSync(lockPath, { bigint: true });
    return { ino: s.ino, birthtimeNs: s.birthtimeNs };
  } catch (e) {
    if (errno(e) === "ENOENT") return null;
    throw e;
  }
};

const sameToken = (a: LockToken | null, b: LockToken): boolean =>
  a !== null && a.ino === b.ino && a.birthtimeNs === b.birthtimeNs;

/** Passed to the function run under the lock. */
export type HeldLock = {
  /** False once another process has taken the lock over as stale. */
  readonly stillHeld: () => boolean;
};

/**
 * Remove `paths.lock` if it is stale. Removal happens only while holding the
 * separate takeover lock and only if the lock is still the same stale
 * directory (same inode and mtime), so a fresh lock created by another
 * process can never be deleted by mistake.
 */
const removeStaleLock = (paths: SessionPaths, staleMs: number): void => {
  const takeover = `${paths.lock}.takeover`;
  let seen;
  try {
    seen = statSync(paths.lock);
  } catch {
    return; // Released meanwhile.
  }
  if (Date.now() - seen.mtimeMs <= staleMs) return;
  try {
    mkdirSync(takeover);
  } catch (e) {
    if (errno(e) !== "EEXIST") throw e;
    try {
      if (Date.now() - statSync(takeover).mtimeMs > TAKEOVER_STALE_MS) rmdirSync(takeover);
    } catch {
      // Someone else finished the takeover.
    }
    return;
  }
  try {
    const now = statSync(paths.lock);
    if (now.ino === seen.ino && now.mtimeMs === seen.mtimeMs) rmdirSync(paths.lock);
  } catch {
    // Released meanwhile.
  } finally {
    try {
      rmdirSync(takeover);
    } catch {
      // Already removed as stale by another process.
    }
  }
};

/**
 * Run `fn` while holding `<session>/.lock` (a directory, created atomically).
 * The lock is released only if it is still ours: a writer that was suspended
 * past the stale threshold must not delete the lock of the process that took
 * it over. `fn` can call `stillHeld()` right before a write to detect that.
 */
export const withLock = <T>(
  paths: SessionPaths,
  fn: (lock: HeldLock) => T,
  opts: LockOptions = {},
): Result<T, LockError> => {
  const staleMs = opts.staleMs ?? LOCK_STALE_MS;
  const deadline = Date.now() + (opts.timeoutMs ?? LOCK_TIMEOUT_MS);
  let token: LockToken | null = null;
  while (token === null) {
    try {
      mkdirSync(paths.lock);
      token = tokenOf(paths.lock);
    } catch (e) {
      if (errno(e) !== "EEXIST") throw e;
      removeStaleLock(paths, staleMs);
      if (Date.now() > deadline) {
        return err({ kind: "lock_timeout", message: `timed out waiting for lock ${paths.lock}` });
      }
      sleepSync(10);
    }
  }
  const owned = token;
  const stillHeld = () => sameToken(tokenOf(paths.lock), owned);
  try {
    return ok(fn({ stillHeld }));
  } finally {
    if (stillHeld()) {
      try {
        rmdirSync(paths.lock);
      } catch (e) {
        if (errno(e) !== "ENOENT") throw e;
      }
    }
  }
};

const lockLost = (paths: SessionPaths): LockError => ({
  kind: "lock_lost",
  message: `lock ${paths.lock} was taken over by another process; nothing was written`,
});

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

export type Decide<E> = (board: BoardState | null) => Result<readonly NewEvent[], E>;

export type Committed = {
  readonly board: BoardState;
  readonly appended: readonly BoardEvent[];
};

/**
 * Replay, decide, validate and append atomically. Nothing is written unless
 * every new event is accepted by the projection and the lock is still ours.
 */
export const commit = <E>(
  paths: SessionPaths,
  decide: Decide<E>,
  now: () => Date = () => new Date(),
  lockOptions?: LockOptions,
): Result<Committed, E | DomainError | LockError> => {
  const r = withLock(paths, (lock): Result<Committed, E | DomainError | LockError> => {
    const log = readLog(paths);
    const decided = decide(log.projection.board);
    if (!decided.ok) return decided;

    const timestamp = now().toISOString();
    let board = log.projection.board;
    const appended: BoardEvent[] = [];
    for (const [i, e] of decided.value.entries()) {
      const stamped = stamp(e, log.max_seq + i + 1, timestamp);
      const applied = applyEvent(board, stamped);
      if (!applied.ok) return applied;
      board = applied.value;
      appended.push(stamped);
    }
    if (!board) {
      return err<DomainError>({
        kind: "domain_error",
        code: "not_initialized",
        message: "the session has no session_init event",
      });
    }
    if (appended.length > 0) {
      // A writer suspended past the stale threshold may have lost the lock;
      // the new holder numbered its events from the same log, so writing now
      // would duplicate seq numbers.
      if (!lock.stillHeld()) return err(lockLost(paths));
      // Never glue a new event onto an unterminated last line: terminate it
      // first so it stays a separate (malformed, reported) line.
      appendFileSync(paths.events, (log.unterminated ? "\n" : "") + encodeEvents(appended));
    }
    return ok({ board, appended });
  }, lockOptions);
  return r.ok ? r.value : r;
};
