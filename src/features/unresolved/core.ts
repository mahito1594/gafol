/** Cross-session query for topics that still need attention (`gafol list`). */
import {
  UNRESOLVED_STATUSES,
  type BoardState,
  type EvidenceItem,
  type Topic,
} from "../../board/model.ts";
import { unverifiedEvidenceOf } from "../closing/gate.ts";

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

/**
 * Why a topic still needs attention:
 * - `undecided`: open, proposed, investigating or deferred.
 * - `unverified_evidence`: settled (decided, resolved) but resting on an
 *   assumption nobody verified. Closing keeps such topics as they are, so
 *   this is the only place they surface afterwards.
 */
export type UnresolvedReason = "undecided" | "unverified_evidence";

export type UnresolvedTopicRow = {
  readonly session: Omit<SessionRow, "topic_count" | "unresolved_count">;
  readonly topic: Pick<Topic, "id" | "parent_id" | "title" | "summary" | "status" | "actor" | "updated_at"> & {
    readonly reason: UnresolvedReason;
    readonly unverified_evidence: readonly Pick<EvidenceItem, "id" | "text" | "ref">[];
  };
};

/** The reason a topic is listed by `--unresolved`, or null if it is not. Rejected topics never are. */
const unresolvedReason = (t: Topic): UnresolvedReason | null => {
  if (UNRESOLVED_STATUSES.includes(t.status)) return "undecided";
  if (t.status !== "rejected" && unverifiedEvidenceOf(t).length > 0) return "unverified_evidence";
  return null;
};

export const sessionRow = (b: BoardState): SessionRow => ({
  session_id: b.session_id,
  repo_slug: b.repo_slug,
  repo_name: b.repo_name,
  title: b.title,
  state: b.state,
  created_at: b.created_at,
  closed_at: b.closed_at,
  topic_count: b.topics.length,
  unresolved_count: b.topics.filter((t) => unresolvedReason(t) !== null).length,
});

/** Topics that still need attention (see `UnresolvedReason`) with their session, oldest session first. */
export const unresolvedTopics = (boards: readonly BoardState[]): UnresolvedTopicRow[] =>
  boards.flatMap((b) => {
    const { topic_count: _c, unresolved_count: _u, ...session } = sessionRow(b);
    return b.topics.flatMap((t) => {
      const reason = unresolvedReason(t);
      if (reason === null) return [];
      return [
        {
          session,
          topic: {
            id: t.id,
            parent_id: t.parent_id,
            title: t.title,
            summary: t.summary,
            status: t.status,
            actor: t.actor,
            updated_at: t.updated_at,
            reason,
            unverified_evidence: unverifiedEvidenceOf(t).map((e) => ({ id: e.id, text: e.text, ref: e.ref })),
          },
        },
      ];
    });
  });
