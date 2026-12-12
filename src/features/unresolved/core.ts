/** Cross-session query for topics that still need attention (`gafol list`). */
import {
  UNRESOLVED_STATUSES,
  type BoardState,
  type Topic,
} from "../../board/model.ts";

export type SessionRow = {
  readonly session_id: string;
  readonly repo_slug: string;
  readonly repo_name: string;
  readonly title: string;
  readonly state: BoardState["state"];
  readonly created_at: string;
  readonly closed_at: string | null;
  readonly topic_count: number;
  readonly unresolved_count: number;
};

export type UnresolvedTopicRow = {
  readonly session: Omit<SessionRow, "topic_count" | "unresolved_count">;
  readonly topic: Pick<Topic, "id" | "parent_id" | "title" | "summary" | "status" | "actor" | "updated_at">;
};

const isUnresolved = (t: Topic) => UNRESOLVED_STATUSES.includes(t.status);

export const sessionRow = (b: BoardState): SessionRow => ({
  session_id: b.session_id,
  repo_slug: b.repo_slug,
  repo_name: b.repo_name,
  title: b.title,
  state: b.state,
  created_at: b.created_at,
  closed_at: b.closed_at,
  topic_count: b.topics.length,
  unresolved_count: b.topics.filter(isUnresolved).length,
});

/** Unresolved topics (open, proposed, investigating, deferred) with their session, oldest session first. */
export const unresolvedTopics = (boards: readonly BoardState[]): UnresolvedTopicRow[] =>
  boards.flatMap((b) => {
    const { topic_count: _c, unresolved_count: _u, ...session } = sessionRow(b);
    return b.topics.filter(isUnresolved).map((t) => ({
      session,
      topic: {
        id: t.id,
        parent_id: t.parent_id,
        title: t.title,
        summary: t.summary,
        status: t.status,
        actor: t.actor,
        updated_at: t.updated_at,
      },
    }));
  });
