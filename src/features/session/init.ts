/** Creating a session: the first event of every log. */
import type { NewEvent } from "../../board/events.ts";
import type { NonEmptyText, RepoSlug, SessionId } from "../../board/model.ts";
import { ok, type Result } from "../../shared/result.ts";

export type InitInput = {
  readonly session_id: SessionId;
  readonly repo_slug: RepoSlug;
  readonly repo_name: string;
  readonly title: NonEmptyText;
};

export const decideInit = (input: InitInput): Result<readonly NewEvent[], never> =>
  ok([{ actor: "agent", body: { event: "session_init", ...input } }]);
