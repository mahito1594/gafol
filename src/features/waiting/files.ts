/** `waiter.json` and `wait_cursor.json`: small state files next to the event log. */
import { readFileSync, rmSync, writeFileSync, renameSync } from "node:fs";
import type * as v from "valibot";
import { parseJson, parseWith } from "../../shared/parse.ts";
import { err, ok, type Result } from "../../shared/result.ts";
import type { SessionPaths } from "../../store/paths.ts";
import {
  CursorSchema,
  INITIAL_CURSOR,
  isAgentWaiting,
  WaiterSchema,
  type Cursor,
  type Waiter,
} from "./core.ts";

type ReadFailure = { readonly missing: true } | { readonly missing: false; readonly message: string };

const readJsonFile = <S extends v.GenericSchema>(
  file: string,
  schema: S,
): Result<v.InferOutput<S>, ReadFailure> => {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return err({ missing: true });
    return err({ missing: false, message: (e as Error).message });
  }
  const json = parseJson(text);
  if (!json.ok) return err({ missing: false, message: json.error.message });
  const parsed = parseWith(schema, json.value);
  return parsed.ok ? ok(parsed.value) : err({ missing: false, message: parsed.error.message });
};

/** Write via a temp file + rename so readers never see a half-written file. */
const writeJsonFile = (file: string, value: unknown): void => {
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(value)}\n`);
  renameSync(tmp, file);
};

/** The recorded waiter; an unreadable file counts as no waiter (it is replaced on the next wait). */
export const readWaiter = (paths: SessionPaths): Waiter | null => {
  const r = readJsonFile(paths.waiter, WaiterSchema);
  return r.ok ? r.value : null;
};
export const writeWaiter = (paths: SessionPaths, waiter: Waiter): void => writeJsonFile(paths.waiter, waiter);
/** Remove waiter.json only if it still names `pid` (another wait may have replaced it). */
export const removeWaiter = (paths: SessionPaths, pid: number): void => {
  if (readWaiter(paths)?.pid === pid) rmSync(paths.waiter, { force: true });
};
/** Mark the waiter `pid` as delivering, so it no longer shows as waiting. */
export const markDelivering = (paths: SessionPaths, pid: number): void => {
  const waiter = readWaiter(paths);
  if (waiter?.pid === pid) writeWaiter(paths, { ...waiter, delivering: true });
};

export type CursorError = { readonly kind: "cursor_corrupt"; readonly path: string; readonly message: string };

/**
 * The delivery cursor. A missing file means nothing was delivered yet. A
 * corrupt one is an error rather than a silent reset: resetting would hand
 * the agent every past reaction again as if it were new.
 */
export const readCursor = (paths: SessionPaths): Result<Cursor, CursorError> => {
  const r = readJsonFile(paths.cursor, CursorSchema);
  if (r.ok) return r;
  if (r.error.missing) return ok(INITIAL_CURSOR);
  return err({
    kind: "cursor_corrupt",
    path: paths.cursor,
    message:
      `cannot read ${paths.cursor} (${r.error.message}). Delete the file to have the next ` +
      "`gafol wait` return every wake event of the session again (use seq to skip the ones " +
      'already handled), or write {"last_consumed_seq": <last seq you handled>} into it.',
  });
};
export const writeCursor = (paths: SessionPaths, cursor: Cursor): void => writeJsonFile(paths.cursor, cursor);

export const processAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    // EPERM: the process exists but may not be signalled by us (another
    // user's, or one started by a different sandboxed command).
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
};

export const agentWaiting = (paths: SessionPaths): boolean =>
  isAgentWaiting(readWaiter(paths), processAlive);
