/**
 * Domain model of a decision board (one discussion session).
 *
 * Primitive identifiers are branded and can only be obtained through the
 * valibot schemas below, so a value typed `TopicId` is always well-formed.
 * The JSON shape of `BoardState` is also the public output of `gafol status`
 * and `GET /api/state`.
 */
import * as v from "valibot";

// ---------------------------------------------------------------------------
// Constrained primitives
// ---------------------------------------------------------------------------

export const TopicIdSchema = v.pipe(
  v.string(),
  v.trim(),
  v.regex(/^T\d+(\.\d+)*$/, 'topic id must look like "T1", "T1.2", ...'),
  v.brand("TopicId"),
);
export type TopicId = v.InferOutput<typeof TopicIdSchema>;

export const OptionIdSchema = v.pipe(
  v.string(),
  v.trim(),
  v.regex(/^[A-Z][A-Z0-9]{0,7}$/, 'option id must be uppercase like "A", "B", "C2"'),
  v.brand("OptionId"),
);
export type OptionId = v.InferOutput<typeof OptionIdSchema>;

export const EvidenceIdSchema = v.pipe(
  v.string(),
  v.trim(),
  v.regex(/^E\d+$/, 'evidence id must look like "E1", "E2", ...'),
  v.brand("EvidenceId"),
);
export type EvidenceId = v.InferOutput<typeof EvidenceIdSchema>;

export const SessionIdSchema = v.pipe(
  v.string(),
  v.regex(/^\d{8}-\d{6}-[a-z0-9]{4}$/, 'session id must look like "20261212-153000-k7m2"'),
  v.brand("SessionId"),
);
export type SessionId = v.InferOutput<typeof SessionIdSchema>;

export const RepoSlugSchema = v.pipe(
  v.string(),
  v.regex(/^[A-Za-z0-9._-]+-[0-9a-f]{8}$/, 'repo slug must look like "name-1a2b3c4d"'),
  v.brand("RepoSlug"),
);
export type RepoSlug = v.InferOutput<typeof RepoSlugSchema>;

/** Text that must carry meaning (titles, labels): trimmed and non-empty. */
export const NonEmptyTextSchema = v.pipe(
  v.string(),
  v.trim(),
  v.minLength(1, "must not be empty"),
  v.brand("NonEmptyText"),
);
export type NonEmptyText = v.InferOutput<typeof NonEmptyTextSchema>;

// ---------------------------------------------------------------------------
// Enumerations
// ---------------------------------------------------------------------------

export const TOPIC_STATUSES = [
  "open",
  "investigating",
  "proposed",
  "decided",
  "deferred",
  "resolved",
  "rejected",
] as const;
export const TopicStatusSchema = v.picklist(TOPIC_STATUSES);
export type TopicStatus = v.InferOutput<typeof TopicStatusSchema>;

export const ActorSchema = v.picklist(["human", "agent"]);
export type Actor = v.InferOutput<typeof ActorSchema>;

export const EVIDENCE_LEVELS = ["primary", "docs", "unverified"] as const;
export const EvidenceLevelSchema = v.picklist(EVIDENCE_LEVELS);
export type EvidenceLevel = v.InferOutput<typeof EvidenceLevelSchema>;

export const HUMAN_ACTIONS = ["decide", "investigate", "defer", "question"] as const;
export const HumanActionSchema = v.picklist(HUMAN_ACTIONS);
export type HumanAction = v.InferOutput<typeof HumanActionSchema>;

/**
 * Actions that set the topic's status. One submission may carry at most one
 * of them per topic; questions are not limited.
 */
export const STATUS_ACTIONS: readonly HumanAction[] = ["decide", "investigate", "defer"];

/**
 * Statuses an agent may move an existing topic to. "decided" is reserved for
 * the human (Web UI submissions); an agent proposes instead and waits.
 */
export const AGENT_STATUSES: readonly TopicStatus[] = [
  "proposed",
  "investigating",
  "resolved",
  "rejected",
  "deferred",
];

/** Statuses that still need a human or agent decision before closing. */
export const UNDECIDED_STATUSES: readonly TopicStatus[] = ["open", "proposed", "investigating"];
/** Statuses reported by `gafol list --unresolved`. */
export const UNRESOLVED_STATUSES: readonly TopicStatus[] = [...UNDECIDED_STATUSES, "deferred"];

// ---------------------------------------------------------------------------
// Entities
// ---------------------------------------------------------------------------

export const OptionItemSchema = v.object({
  id: OptionIdSchema,
  label: NonEmptyTextSchema,
  gain: v.string(),
  lose: v.string(),
  break_cond: v.string(),
  reversibility: v.string(),
});
/** One row of the comparison table. Which row the AI recommends is `Topic.recommended_option`. */
export type OptionItem = v.InferOutput<typeof OptionItemSchema>;

export type EvidenceItem = {
  readonly id: EvidenceId;
  readonly level: EvidenceLevel;
  readonly text: NonEmptyText;
  readonly ref: string;
};

type ThreadEntryHeader = {
  /** Seq of the event the entry came from. Entries of one submission share it. */
  readonly seq: number;
  readonly timestamp: string;
  readonly actor: Actor;
};

/** One reaction of a `human_submit`. */
export type HumanActionEntry = ThreadEntryHeader & {
  readonly kind: "human_action";
  readonly action: HumanAction;
  readonly chosen_option?: OptionId;
  readonly comment?: string;
};

/** An agent's answer or report (`agent_reply`). */
export type AgentReplyEntry = ThreadEntryHeader & {
  readonly kind: "agent_reply";
  readonly body: NonEmptyText;
  /** Diagram explaining this reply; the topic's own diagram is `Topic.mermaid`. */
  readonly mermaid: string | null;
};

export type ThreadEntry = HumanActionEntry | AgentReplyEntry;

/**
 * A decision exists only on decided topics. Encoding it as a union keeps the
 * flat JSON shape (`decided_option` / `decided_reason`) while making
 * "decided_option set on an open topic" unrepresentable.
 */
export type TopicDecision =
  | {
      readonly status: "decided";
      readonly decided_option: OptionId | null;
      readonly decided_reason: string | null;
    }
  | {
      readonly status: Exclude<TopicStatus, "decided">;
      readonly decided_option: null;
      readonly decided_reason: null;
    };

export type Topic = TopicDecision & {
  readonly id: TopicId;
  readonly parent_id: TopicId | null;
  readonly title: NonEmptyText;
  readonly summary: string;
  /** Who brought the topic into its current status. */
  readonly actor: Actor;
  /** Seq of the event that brought the topic into its current status. */
  readonly status_seq: number;
  readonly mermaid: string | null;
  readonly options: readonly OptionItem[];
  /** The option the agent currently recommends (always one of `options`); null = none. */
  readonly recommended_option: OptionId | null;
  readonly evidence: readonly EvidenceItem[];
  /**
   * The conversation, oldest first. The list is append-only, so an entry's
   * position identifies it; `seq` alone does not.
   */
  readonly thread: readonly ThreadEntry[];
  readonly updated_at: string;
};

export type SessionState = "active" | "closed";

export type BoardState = {
  readonly session_id: SessionId;
  readonly repo_slug: RepoSlug;
  readonly repo_name: string;
  readonly title: NonEmptyText;
  readonly state: SessionState;
  readonly created_at: string;
  readonly closed_at: string | null;
  /** Topics in registration order. */
  readonly topics: readonly Topic[];
  readonly last_seq: number;
};

/** Build the decision part of a topic for a status that is not "decided". */
export const undecided = (status: Exclude<TopicStatus, "decided">): TopicDecision => ({
  status,
  decided_option: null,
  decided_reason: null,
});

/**
 * True if the topic's current status is a human's call that an agent must not
 * override: a decision, or a deferral made by the human. A human's
 * "investigate" is not included, so the agent can propose after researching.
 */
export const isHumanSettled = (t: Pick<Topic, "status" | "actor">): boolean =>
  t.status === "decided" || (t.status === "deferred" && t.actor === "human");

export const findTopic =(board: BoardState, id: TopicId): Topic | undefined =>
  board.topics.find((t) => t.id === id);
