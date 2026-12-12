/** Enumerating sessions stored under the state directory. */
import { readdirSync } from "node:fs";
import path from "node:path";
import type { BoardState, RepoSlug } from "../board/model.ts";
import { RepoSlugSchema, SessionIdSchema } from "../board/model.ts";
import { parseWith } from "../shared/parse.ts";
import { readLog } from "./event-log.ts";
import { sessionPaths, type SessionPaths } from "./paths.ts";

export type StoredSession = { readonly paths: SessionPaths; readonly board: BoardState };

const subdirs = (dir: string): string[] => {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw e;
  }
};

export const listRepoSlugs = (stateDir: string): RepoSlug[] =>
  subdirs(stateDir).flatMap((name) => {
    const slug = parseWith(RepoSlugSchema, name);
    return slug.ok ? [slug.value] : [];
  });

/** Sessions of one repository, oldest first (session ids sort by creation time). */
export const listSessions = (stateDir: string, slug: RepoSlug): StoredSession[] =>
  subdirs(path.join(stateDir, slug))
    .filter((name) => parseWith(SessionIdSchema, name).ok)
    .sort()
    .flatMap((name) => {
      const paths = sessionPaths(path.join(stateDir, slug, name));
      const board = readLog(paths).projection.board;
      return board ? [{ paths, board }] : [];
    });

export const listAllSessions = (stateDir: string): StoredSession[] =>
  listRepoSlugs(stateDir).flatMap((slug) => listSessions(stateDir, slug));
