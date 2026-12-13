/**
 * Closing gate: a session may close unconditionally only when nothing is
 * left undecided and no live topic rests on an unverified assumption.
 */
import type { NewEvent } from "../../board/events.ts";
import {
  UNDECIDED_STATUSES,
  type Actor,
  type BoardState,
  type EvidenceId,
  type EvidenceItem,
  type Topic,
  type TopicId,
  type TopicStatus,
} from "../../board/model.ts";

export type OpenTopicItem = {
  readonly topic_id: TopicId;
  readonly title: string;
  readonly status: TopicStatus;
};

export type UnverifiedEvidenceItem = {
  readonly topic_id: TopicId;
  readonly evidence_id: EvidenceId;
  readonly text: string;
};

export type GateResult = {
  readonly passable: boolean;
  readonly open_topics: readonly OpenTopicItem[];
  readonly unverified_evidence: readonly UnverifiedEvidenceItem[];
};

/** Topics whose unverified evidence no longer blocks closing. */
const EVIDENCE_EXEMPT: readonly TopicStatus[] = ["deferred", "rejected"];

/** Evidence of the topic that is still at level unverified, in registration order. */
export const unverifiedEvidenceOf = (t: Topic): readonly EvidenceItem[] =>
  t.evidence.filter((e) => e.level === "unverified");

export const evaluateGate = (board: BoardState): GateResult => {
  const open_topics = board.topics
    .filter((t) => UNDECIDED_STATUSES.includes(t.status))
    .map((t) => ({ topic_id: t.id, title: t.title, status: t.status }));
  const unverified_evidence = board.topics
    .filter((t) => !EVIDENCE_EXEMPT.includes(t.status))
    .flatMap((t) =>
      unverifiedEvidenceOf(t).map((e) => ({ topic_id: t.id, evidence_id: e.id, text: e.text })),
    );
  return {
    passable: open_topics.length === 0 && unverified_evidence.length === 0,
    open_topics,
    unverified_evidence,
  };
};

export type CloseDecision =
  | { readonly kind: "close"; readonly event: NewEvent; readonly gate: GateResult }
  | { readonly kind: "blocked"; readonly gate: GateResult };

/**
 * Decide how to close: blocked when the gate fails and the caller did not ask
 * to defer the remainder; otherwise one `session_close` that defers every
 * undecided topic, in board order. Settled topics (decided, resolved, ...)
 * keep their status and decision even if they still carry unverified
 * evidence: deferring them would erase a recorded decision.
 */
export const decideClose = (
  board: BoardState,
  opts: { readonly deferOpen: boolean; readonly actor: Actor },
): CloseDecision => {
  const gate = evaluateGate(board);
  if (!gate.passable && !opts.deferOpen) return { kind: "blocked", gate };
  const deferred_ids = gate.open_topics.map((t) => t.topic_id);
  return {
    kind: "close",
    gate,
    event: { actor: opts.actor, body: { event: "session_close", deferred_ids } },
  };
};
