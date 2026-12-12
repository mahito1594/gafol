/**
 * Where sessions live on disk and how a repository is identified.
 *
 * Layout: `<state_dir>/<repo_slug>/<session_id>/{events.jsonl,waiter.json,wait_cursor.json}`.
 * Pure naming rules are exported separately from the functions that touch
 * the environment, git, or the clock.
 */
import { execFileSync } from "node:child_process";
import { createHash, randomInt } from "node:crypto";
import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { parseWith } from "../shared/parse.ts";
import type { RepoSlug, SessionId } from "../board/model.ts";
import { RepoSlugSchema, SessionIdSchema } from "../board/model.ts";

// ---------------------------------------------------------------------------
// Pure naming rules
// ---------------------------------------------------------------------------

export type RepoIdentity = { readonly repo_slug: RepoSlug; readonly repo_name: string };

/** `<name>-<8 hex of sha256(path)>`; the name is reduced to filesystem-safe characters. */
export const repoIdentityOf = (name: string, absolutePath: string): RepoIdentity => {
  const safe = name.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^[._-]+/, "") || "repo";
  const hash = createHash("sha256").update(absolutePath).digest("hex").slice(0, 8);
  const slug = parseWith(RepoSlugSchema, `${safe}-${hash}`);
  if (!slug.ok) throw new Error(`internal: invalid repo slug (${slug.error.message})`);
  return { repo_slug: slug.value, repo_name: name };
};

/** Repository name for a git common dir: `/x/utaita/.git` → `utaita`, `/x/utaita.git` → `utaita`. */
export const repoNameFromCommonDir = (commonDir: string): string => {
  const base = path.basename(commonDir);
  if (base === ".git") return path.basename(path.dirname(commonDir));
  return base.replace(/\.git$/, "");
};

const ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

/** `YYYYMMDD-HHMMSS-xxxx` in UTC: sortable by creation time. */
export const formatSessionId = (now: Date, randomIndexes: readonly number[]): SessionId => {
  const p = (n: number, w = 2) => String(n).padStart(w, "0");
  const date = `${now.getUTCFullYear()}${p(now.getUTCMonth() + 1)}${p(now.getUTCDate())}`;
  const time = `${p(now.getUTCHours())}${p(now.getUTCMinutes())}${p(now.getUTCSeconds())}`;
  const suffix = randomIndexes.map((i) => ID_ALPHABET[i % ID_ALPHABET.length]).join("");
  const id = parseWith(SessionIdSchema, `${date}-${time}-${suffix}`);
  if (!id.ok) throw new Error(`internal: invalid session id (${id.error.message})`);
  return id.value;
};

export const sessionPaths = (sessionDir: string) => ({
  dir: sessionDir,
  events: path.join(sessionDir, "events.jsonl"),
  waiter: path.join(sessionDir, "waiter.json"),
  cursor: path.join(sessionDir, "wait_cursor.json"),
  lock: path.join(sessionDir, ".lock"),
});
export type SessionPaths = ReturnType<typeof sessionPaths>;

// ---------------------------------------------------------------------------
// Environment-dependent resolution (imperative shell)
// ---------------------------------------------------------------------------

export type Env = Readonly<Record<string, string | undefined>>;

export const resolveStateDir = (env: Env = process.env): string => {
  if (env.GAFOL_STATE_DIR) return path.resolve(env.GAFOL_STATE_DIR);
  if (env.XDG_STATE_HOME) return path.join(path.resolve(env.XDG_STATE_HOME), "gafol");
  return path.join(homedir(), ".local", "state", "gafol");
};

/**
 * Identify the repository containing `cwd`. Worktrees of one repository share
 * the git common dir, so they share one identity; outside git the directory
 * itself is the identity.
 */
export const identifyRepo = (cwd: string = process.cwd()): RepoIdentity => {
  try {
    const out = execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    const commonDir = realpathSync(out);
    return repoIdentityOf(repoNameFromCommonDir(commonDir), commonDir);
  } catch {
    const dir = realpathSync(cwd);
    return repoIdentityOf(path.basename(dir) || "root", dir);
  }
};

export const newSessionId = (now: Date = new Date()): SessionId =>
  formatSessionId(now, [0, 0, 0, 0].map(() => randomInt(ID_ALPHABET.length)));
