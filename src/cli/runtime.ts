/**
 * Shared plumbing for CLI commands: argument parsing, session lookup, input
 * files and JSON output. Commands receive a `CliContext` instead of touching
 * `process` directly so tests can run them in-process.
 */
import { readFileSync } from "node:fs";
import { parseArgs, type ParseArgsConfig } from "node:util";
import type * as v from "valibot";
import { resolveSession, type SessionCandidate } from "../features/session/resolve.ts";
import { parseJson, parseWith, type ParseError } from "../shared/parse.ts";
import { err, ok, type Result } from "../shared/result.ts";
import { identifyRepo, resolveStateDir, type Env } from "../store/paths.ts";
import { listAllSessions, listSessions, type StoredSession } from "../store/sessions.ts";

export type CliContext = {
  readonly env: Env;
  readonly cwd: string;
  /** Resolves once the text was handed to the OS (pipes are asynchronous on POSIX); rejects if writing failed. */
  readonly stdout: (text: string) => Promise<void>;
  readonly stderr: (text: string) => void;
  readonly readStdin: () => string;
};

export const EXIT = {
  ok: 0,
  error: 1,
  gateBlocked: 2,
  usage: 64,
  timeout: 124,
} as const;

export type CliCommand = {
  /** Words after `gafol`, e.g. `["topic", "upsert"]`. */
  readonly path: readonly string[];
  readonly summary: string;
  readonly help: string;
  readonly run: (argv: string[], ctx: CliContext) => number | Promise<number>;
};

/** Await it when something must happen only after the output was written. */
export const printJson = (ctx: CliContext, value: unknown): Promise<void> =>
  ctx.stdout(`${JSON.stringify(value, null, 2)}\n`);

/** Errors go to stderr as JSON so agents can parse them too. */
export const failWith = (
  ctx: CliContext,
  code: number,
  error: { readonly kind: string; readonly message: string } & Record<string, unknown>,
): number => {
  ctx.stderr(`${JSON.stringify({ error }, null, 2)}\n`);
  return code;
};

export const usageError = (ctx: CliContext, message: string, command: string): number =>
  failWith(ctx, EXIT.usage, { kind: "usage_error", message: `${message} (see \`gafol ${command} --help\`)` });

export type Options = NonNullable<ParseArgsConfig["options"]>;

/** Strict flag parsing; unknown flags and missing values are usage errors. */
export const parseFlags = <O extends Options>(
  argv: string[],
  options: O,
  allowPositionals = false,
) => {
  try {
    return ok(
      parseArgs({ args: argv, options: { ...options, help: { type: "boolean", short: "h" } }, allowPositionals, strict: true }),
    );
  } catch (e) {
    return err({ kind: "usage_error" as const, message: e instanceof Error ? e.message : String(e) });
  }
};

export const wantsHelp = (argv: readonly string[]): boolean => argv.includes("--help") || argv.includes("-h");

/** Read `--file <path>` content; `-` means stdin. */
export const readInputFile = (ctx: CliContext, file: string): Result<string, ParseError> => {
  try {
    return ok(file === "-" ? ctx.readStdin() : readFileSync(file, "utf8"));
  } catch (e) {
    return err({ kind: "parse_error", message: `cannot read ${file}: ${(e as Error).message}` });
  }
};

/** Read and parse a JSON input file against a schema. */
export const readJsonInput = <S extends v.GenericSchema>(
  ctx: CliContext,
  file: string,
  schema: S,
): Result<v.InferOutput<S>, ParseError> => {
  const text = readInputFile(ctx, file);
  if (!text.ok) return text;
  const json = parseJson(text.value, file === "-" ? "stdin" : file);
  return json.ok ? parseWith(schema, json.value, file === "-" ? "stdin" : file) : json;
};

const candidateOf = (s: StoredSession): SessionCandidate => ({
  session_id: s.board.session_id,
  title: s.board.title,
  state: s.board.state,
  created_at: s.board.created_at,
});

/**
 * Resolve the target session (`--session` > `GAFOL_SESSION` > single active
 * session of the current repository). On failure the error, with candidates,
 * is already printed and the exit code is returned.
 */
export const targetSession = (
  ctx: CliContext,
  requested: string | undefined,
): Result<StoredSession, number> => {
  const stateDir = resolveStateDir(ctx.env);
  const repo = identifyRepo(ctx.cwd);
  const r = resolveSession({
    requested: requested ?? ctx.env.GAFOL_SESSION,
    inRepo: listSessions(stateDir, repo.repo_slug),
    findAnywhere: (id) => listAllSessions(stateDir).find((s) => s.board.session_id === id),
    toCandidate: candidateOf,
  });
  return r.ok ? r : err(failWith(ctx, EXIT.error, { ...r.error, repo_slug: repo.repo_slug }));
};

/** Report a domain or parse failure. */
export const reportError = (
  ctx: CliContext,
  e: { readonly kind: string; readonly message: string },
  code: number = EXIT.error,
): number => failWith(ctx, code, e);
