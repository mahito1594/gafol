/** Helpers shared by the HTTP route modules of each feature. */
import type { Context, Hono } from "hono";
import type * as v from "valibot";
import type { DomainError } from "../board/projection.ts";
import { parseWith, type ParseError } from "../shared/parse.ts";
import { err, type Result } from "../shared/result.ts";
import type { LockError } from "../store/event-log.ts";
import type { SessionPaths } from "../store/paths.ts";
import type { BoardHub } from "./hub.ts";

export type ServerDeps = { readonly paths: SessionPaths; readonly hub: BoardHub };

export type RouteModule = (app: Hono, deps: ServerDeps) => void;

/** Read and parse a JSON body; malformed JSON is a ParseError like any schema failure. */
export const parseBody = async <S extends v.GenericSchema>(
  c: Context,
  schema: S,
): Promise<Result<v.InferOutput<S>, ParseError>> => {
  let raw: unknown;
  try {
    const text = await c.req.text();
    raw = text.trim() === "" ? {} : (JSON.parse(text) as unknown);
  } catch (e) {
    return err({ kind: "parse_error", message: `invalid JSON body: ${(e as Error).message}` });
  }
  return parseWith(schema, raw, "body");
};

/** A request the current state does not allow (as opposed to a malformed one). */
type ConflictError = { readonly kind: "no_waiting_agent"; readonly message: string };

type RouteError = DomainError | ParseError | ConflictError | LockError;

/**
 * Status for a rejected command: state conflicts are 409, malformed requests
 * 400, and a log lock that could not be held is 503 (retrying may succeed).
 */
export const statusOf = (e: RouteError): 400 | 409 | 503 => {
  if (e.kind === "lock_timeout" || e.kind === "lock_lost") return 503;
  return e.kind === "no_waiting_agent" || (e.kind === "domain_error" && e.code === "session_closed") ? 409 : 400;
};

export const errorJson = (c: Context, e: RouteError) => c.json({ error: e }, statusOf(e));
