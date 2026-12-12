/** `waiter.json` and `wait_cursor.json`: small state files next to the event log. */
import { readFileSync, rmSync, writeFileSync, renameSync } from "node:fs";
import type * as v from "valibot";
import { parseJson, parseWith } from "../../shared/parse.ts";
import type { SessionPaths } from "../../store/paths.ts";
import {
  CursorSchema,
  INITIAL_CURSOR,
  isAgentWaiting,
  WaiterSchema,
  type Cursor,
  type Waiter,
} from "./core.ts";

const readJsonFile = <S extends v.GenericSchema>(file: string, schema: S): v.InferOutput<S> | null => {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return null;
  }
  const json = parseJson(text);
  if (!json.ok) return null;
  const parsed = parseWith(schema, json.value);
  return parsed.ok ? parsed.value : null;
};

/** Write via a temp file + rename so readers never see a half-written file. */
const writeJsonFile = (file: string, value: unknown): void => {
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(value)}\n`);
  renameSync(tmp, file);
};

export const readWaiter = (paths: SessionPaths): Waiter | null => readJsonFile(paths.waiter, WaiterSchema);
export const writeWaiter = (paths: SessionPaths, waiter: Waiter): void => writeJsonFile(paths.waiter, waiter);
/** Remove waiter.json only if it still names `pid` (another wait may have replaced it). */
export const removeWaiter = (paths: SessionPaths, pid: number): void => {
  if (readWaiter(paths)?.pid === pid) rmSync(paths.waiter, { force: true });
};

export const readCursor = (paths: SessionPaths): Cursor =>
  readJsonFile(paths.cursor, CursorSchema) ?? INITIAL_CURSOR;
export const writeCursor = (paths: SessionPaths, cursor: Cursor): void => writeJsonFile(paths.cursor, cursor);

export const processAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    // EPERM: the process exists but belongs to someone else.
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
};

export const agentWaiting = (paths: SessionPaths): boolean =>
  isAgentWaiting(readWaiter(paths), processAlive);
