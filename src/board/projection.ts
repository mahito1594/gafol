/**
 * Projection of the event log into `BoardState`.
 *
 * `applyEvent` is the single place that knows which transitions are legal:
 * command handlers append an event only if `applyEvent` accepts it, and replay
 * skips (and reports) any event it rejects, so a hand-edited log can never
 * corrupt the projected board.
 */
import { err, ok, type Result } from "../shared/result.ts";
import type { BoardEvent, SubmittedResponse } from "./events.ts";
import {
  AGENT_STATUSES,
  isHumanSettled,
  STATUS_ACTIONS,
  undecided,
  type Actor,
  type BoardState,
  type HumanActionEntry,
  type OptionId,
  type Topic,
  type TopicDecision,
  type TopicId,
  type TopicStatus,
} from "./model.ts";

export type DomainErrorCode =
  | "not_initialized"
  | "already_initialized"
  | "session_closed"
  | "topic_not_found"
  | "title_required"
  | "parent_not_found"
  | "parent_cycle"
  | "human_only_status"
  | "human_decision_locked"
  | "agent_status_not_allowed"
  | "option_duplicate"
  | "option_required"
  | "option_not_found"
  | "option_not_allowed"
  | "evidence_duplicate"
  | "evidence_not_found"
  | "empty_submit"
  | "duplicate_response";

export type DomainError = {
  readonly kind: "domain_error";
  readonly code: DomainErrorCode;
  readonly message: string;
};

const fail = (code: DomainErrorCode, message: string): Result<never, DomainError> =>
  err({ kind: "domain_error", code, message });

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const replaceTopic = (board: BoardState, topic: Topic): BoardState => ({
  ...board,
  topics: board.topics.map((t) => (t.id === topic.id ? topic : t)),
});

const requireTopic = (board: BoardState, id: TopicId): Result<Topic, DomainError> => {
  const topic = board.topics.find((t) => t.id === id);
  return topic ? ok(topic) : fail("topic_not_found", `topic ${id} does not exist`);
};

/** True if making `parentId` the parent of `topicId` would create a cycle. */
const createsCycle = (board: BoardState, topicId: TopicId, parentId: TopicId): boolean => {
  const seen = new Set<TopicId>();
  let cursor: TopicId | null = parentId;
  while (cursor !== null) {
    if (cursor === topicId) return true;
    if (seen.has(cursor)) return true;
    seen.add(cursor);
    cursor = board.topics.find((t) => t.id === cursor)?.parent_id ?? null;
  }
  return false;
};

/**
 * Validate the option chosen for a decision against the topic's options:
 * required (and must exist) when the topic has options, forbidden otherwise.
 */
export const checkChosenOption = (
  topic: Topic,
  chosen: OptionId | undefined,
): Result<OptionId | null, DomainError> => {
  if (topic.options.length === 0) {
    return chosen === undefined
      ? ok(null)
      : fail("option_not_allowed", `topic ${topic.id} has no options; do not pass an option`);
  }
  if (chosen === undefined) {
    return fail(
      "option_required",
      `topic ${topic.id} has options (${topic.options.map((o) => o.id).join(", ")}); choose one`,
    );
  }
  return topic.options.some((o) => o.id === chosen)
    ? ok(chosen)
    : fail("option_not_found", `option ${chosen} does not exist in topic ${topic.id}`);
};

/** Extract only the decision fields (so spreading a Topic does not leak them). */
const decisionOf = (d: TopicDecision): TopicDecision =>
  d.status === "decided"
    ? { status: d.status, decided_option: d.decided_option, decided_reason: d.decided_reason }
    : undecided(d.status);

const decisionFor = (
  status: TopicStatus,
  option: OptionId | null,
  reason: string | null,
): TopicDecision =>
  status === "decided"
    ? { status, decided_option: option, decided_reason: reason }
    : undecided(status);

const HUMAN_ONLY_DECIDED =
  "status 'decided' is set only by a human from the Web UI; set the topic to proposed and wait for the human's decision (`gafol wait`)";

/**
 * Status rules for agents: the human decides, the agent proposes.
 * - "decided" is never set by an agent.
 * - Re-sending a topic's current status is not a change, so it passes; the
 *   rest of the event (e.g. a summary edit in the same upsert) still applies.
 * - A topic the human settled (see `isHumanSettled`) keeps its status.
 * - An existing topic may only move to one of `AGENT_STATUSES`; a new topic
 *   may also start as "open".
 * Human events are not restricted here.
 */
const checkAgentStatus = (
  actor: Actor,
  topic: Topic | undefined,
  next: TopicStatus,
): Result<null, DomainError> => {
  if (actor !== "agent") return ok(null);
  if (next === "decided") return fail("human_only_status", HUMAN_ONLY_DECIDED);
  if (!topic || topic.status === next) return ok(null);
  if (isHumanSettled(topic)) {
    return fail(
      "human_decision_locked",
      `topic ${topic.id} was set to ${topic.status} by a human; an agent cannot change its status ` +
        "(summary, diagram, options and evidence can still be edited)",
    );
  }
  if (!AGENT_STATUSES.includes(next)) {
    return fail(
      "agent_status_not_allowed",
      `an agent can set an existing topic only to ${AGENT_STATUSES.join(", ")} (got ${next})`,
    );
  }
  return ok(null);
};

/**
 * `actor` and `status_seq` record who brought the topic into its current
 * status and when, so they only change when the status actually changes.
 */
const statusOrigin = (
  t: Topic,
  nextStatus: TopicStatus,
  e: Pick<BoardEvent, "actor" | "seq">,
): Pick<Topic, "actor" | "status_seq"> =>
  t.status === nextStatus
    ? { actor: t.actor, status_seq: t.status_seq }
    : { actor: e.actor, status_seq: e.seq };

// ---------------------------------------------------------------------------
// Event handlers
// ---------------------------------------------------------------------------

type Handler<E extends BoardEvent["event"]> = (
  board: BoardState,
  e: Extract<BoardEvent, { event: E }>,
) => Result<BoardState, DomainError>;

const onTopicUpsert: Handler<"topic_upsert"> = (board, e) => {
  // Human decisions are created only by human_submit, whoever the actor is.
  if (e.status === "decided") return fail("human_only_status", HUMAN_ONLY_DECIDED);
  const existing = board.topics.find((t) => t.id === e.topic_id);
  if (e.status !== undefined) {
    const allowed = checkAgentStatus(e.actor, existing, e.status);
    if (!allowed.ok) return allowed;
  }
  if (e.parent_id != null) {
    if (!board.topics.some((t) => t.id === e.parent_id)) {
      return fail("parent_not_found", `parent topic ${e.parent_id} does not exist`);
    }
    if (createsCycle(board, e.topic_id, e.parent_id)) {
      return fail("parent_cycle", `making ${e.parent_id} the parent of ${e.topic_id} creates a cycle`);
    }
  }
  if (e.recommended_option != null && !existing?.options.some((o) => o.id === e.recommended_option)) {
    return fail(
      "option_not_found",
      `option ${e.recommended_option} does not exist in topic ${e.topic_id}; only a registered option can be recommended`,
    );
  }
  if (!existing) {
    if (e.title === undefined) {
      return fail("title_required", `new topic ${e.topic_id} needs a title`);
    }
    const created: Topic = {
      id: e.topic_id,
      parent_id: e.parent_id ?? null,
      title: e.title,
      summary: e.summary ?? "",
      ...undecided(e.status ?? "open"),
      actor: e.actor,
      status_seq: e.seq,
      mermaid: e.mermaid ?? null,
      options: [],
      recommended_option: null,
      evidence: [],
      thread: [],
      updated_at: e.timestamp,
    };
    return ok({ ...board, topics: [...board.topics, created] });
  }
  const decision: TopicDecision =
    e.status === undefined ? existing : undecided(e.status);
  return ok(
    replaceTopic(board, {
      ...existing,
      ...decisionOf(decision),
      parent_id: e.parent_id === undefined ? existing.parent_id : e.parent_id,
      title: e.title ?? existing.title,
      summary: e.summary ?? existing.summary,
      mermaid: e.mermaid === undefined ? existing.mermaid : e.mermaid,
      recommended_option:
        e.recommended_option === undefined ? existing.recommended_option : e.recommended_option,
      ...statusOrigin(existing, decision.status, e),
      updated_at: e.timestamp,
    }),
  );
};

const onOptionAppend: Handler<"option_append"> = (board, e) => {
  const topic = requireTopic(board, e.topic_id);
  if (!topic.ok) return topic;
  if (topic.value.options.some((o) => o.id === e.option.id)) {
    return fail(
      "option_duplicate",
      `option ${e.option.id} already exists in topic ${e.topic_id}; options are append-only and immutable`,
    );
  }
  const { recommended, ...option } = e.option;
  return ok(
    replaceTopic(board, {
      ...topic.value,
      options: [...topic.value.options, option],
      recommended_option: recommended ? option.id : topic.value.recommended_option,
      updated_at: e.timestamp,
    }),
  );
};

const onEvidenceAppend: Handler<"evidence_append"> = (board, e) => {
  const topic = requireTopic(board, e.topic_id);
  if (!topic.ok) return topic;
  if (topic.value.evidence.some((x) => x.id === e.evidence.id)) {
    return fail("evidence_duplicate", `evidence ${e.evidence.id} already exists in topic ${e.topic_id}`);
  }
  return ok(
    replaceTopic(board, {
      ...topic.value,
      evidence: [...topic.value.evidence, e.evidence],
      updated_at: e.timestamp,
    }),
  );
};

const onEvidenceUpdate: Handler<"evidence_update"> = (board, e) => {
  const topic = requireTopic(board, e.topic_id);
  if (!topic.ok) return topic;
  if (!topic.value.evidence.some((x) => x.id === e.evidence_id)) {
    return fail("evidence_not_found", `evidence ${e.evidence_id} does not exist in topic ${e.topic_id}`);
  }
  return ok(
    replaceTopic(board, {
      ...topic.value,
      evidence: topic.value.evidence.map((x) =>
        x.id === e.evidence_id
          ? { ...x, level: e.level ?? x.level, text: e.text ?? x.text, ref: e.ref ?? x.ref }
          : x,
      ),
      updated_at: e.timestamp,
    }),
  );
};

const onStatusChange: Handler<"status_change"> = (board, e) => {
  const topic = requireTopic(board, e.topic_id);
  if (!topic.ok) return topic;
  const allowed = checkAgentStatus(e.actor, topic.value, e.status);
  if (!allowed.ok) return allowed;
  let decision: TopicDecision;
  if (e.status === "decided") {
    const chosen = checkChosenOption(topic.value, e.chosen_option);
    if (!chosen.ok) return chosen;
    decision = decisionFor("decided", chosen.value, e.reason ?? null);
  } else {
    if (e.chosen_option !== undefined) {
      return fail("option_not_allowed", "an option can only be passed with status 'decided'");
    }
    decision = undecided(e.status);
  }
  return ok(
    replaceTopic(board, {
      ...topic.value,
      ...decision,
      ...statusOrigin(topic.value, decision.status, e),
      updated_at: e.timestamp,
    }),
  );
};

/** A reply only adds to the conversation; it never changes the status. */
const onAgentReply: Handler<"agent_reply"> = (board, e) => {
  const topic = requireTopic(board, e.topic_id);
  if (!topic.ok) return topic;
  return ok(
    replaceTopic(board, {
      ...topic.value,
      thread: [
        ...topic.value.thread,
        {
          kind: "agent_reply",
          seq: e.seq,
          timestamp: e.timestamp,
          actor: e.actor,
          body: e.body,
          mermaid: e.mermaid ?? null,
        },
      ],
      updated_at: e.timestamp,
    }),
  );
};

/** The decision state a topic moves to when a human responds to it. */
const decisionAfterResponse = (
  t: Topic,
  r: SubmittedResponse,
): Result<TopicDecision, DomainError> => {
  switch (r.action) {
    case "decide": {
      const chosen = checkChosenOption(t, r.chosen_option);
      return chosen.ok ? ok(decisionFor("decided", chosen.value, r.comment || null)) : chosen;
    }
    case "investigate":
      return ok(undecided("investigating"));
    case "defer":
      return ok(undecided("deferred"));
    case "question":
      // A question reopens an AI proposal; otherwise the status is kept and
      // only the thread records the question.
      return ok(t.status === "proposed" ? undecided("open") : t);
  }
};

const onHumanSubmit: Handler<"human_submit"> = (board, e) => {
  if (e.responses.length === 0) return fail("empty_submit", "a submission needs at least one response");
  const ids = e.responses.filter((r) => STATUS_ACTIONS.includes(r.action)).map((r) => r.topic_id);
  const dup = ids.find((id, i) => ids.indexOf(id) !== i);
  if (dup) {
    return fail(
      "duplicate_response",
      `topic ${dup} has more than one of ${STATUS_ACTIONS.join(", ")} in one submission`,
    );
  }

  let next = board;
  for (const r of e.responses) {
    const topic = requireTopic(next, r.topic_id);
    if (!topic.ok) return topic;
    const t = topic.value;
    const decision = decisionAfterResponse(t, r);
    if (!decision.ok) return decision;
    const entry: HumanActionEntry = {
      kind: "human_action",
      seq: e.seq,
      timestamp: e.timestamp,
      actor: e.actor,
      action: r.action,
      ...(r.chosen_option !== undefined && r.action === "decide" ? { chosen_option: r.chosen_option } : {}),
      ...(r.comment ? { comment: r.comment } : {}),
    };
    next = replaceTopic(next, {
      ...t,
      ...decisionOf(decision.value),
      // decide/investigate/defer are the human's call even if the status is
      // unchanged; a question only counts when it reopened a proposal.
      ...(r.action === "question"
        ? statusOrigin(t, decision.value.status, e)
        : { actor: e.actor, status_seq: e.seq }),
      thread: [...t.thread, entry],
      updated_at: e.timestamp,
    });
  }
  return ok(next);
};

const onSessionClose: Handler<"session_close"> = (board, e) => {
  let next = board;
  for (const id of e.deferred_ids) {
    const topic = requireTopic(next, id);
    if (!topic.ok) return topic;
    if (e.actor === "agent" && isHumanSettled(topic.value)) {
      return fail(
        "human_decision_locked",
        `topic ${id} was set to ${topic.value.status} by a human; closing cannot defer it`,
      );
    }
    next = replaceTopic(next, {
      ...topic.value,
      ...undecided("deferred"),
      ...statusOrigin(topic.value, "deferred", e),
      updated_at: e.timestamp,
    });
  }
  return ok({ ...next, state: "closed", closed_at: e.timestamp });
};

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** Apply one event to the board, or explain why the event is not allowed. */
export const applyEvent = (
  board: BoardState | null,
  e: BoardEvent,
): Result<BoardState, DomainError> => {
  if (e.event === "session_init") {
    if (board) return fail("already_initialized", "the session is already initialized");
    return ok({
      session_id: e.session_id,
      repo_slug: e.repo_slug,
      repo_name: e.repo_name,
      title: e.title,
      state: "active",
      created_at: e.timestamp,
      closed_at: null,
      topics: [],
      last_seq: e.seq,
    });
  }
  if (!board) return fail("not_initialized", "the log does not start with session_init");
  if (board.state === "closed") return fail("session_closed", "the session is already closed");

  const result = ((): Result<BoardState, DomainError> => {
    switch (e.event) {
      case "topic_upsert":
        return onTopicUpsert(board, e);
      case "option_append":
        return onOptionAppend(board, e);
      case "evidence_append":
        return onEvidenceAppend(board, e);
      case "evidence_update":
        return onEvidenceUpdate(board, e);
      case "status_change":
        return onStatusChange(board, e);
      case "agent_reply":
        return onAgentReply(board, e);
      case "human_submit":
        return onHumanSubmit(board, e);
      case "wait_release":
        return ok(board);
      case "session_close":
        return onSessionClose(board, e);
    }
  })();
  return result.ok ? ok({ ...result.value, last_seq: e.seq }) : result;
};

export type RejectedEvent = { readonly seq: number; readonly error: DomainError };

export type Projection = {
  readonly board: BoardState | null;
  /** Events present in the log that replay refused (e.g. after manual edits). */
  readonly rejected: readonly RejectedEvent[];
};

/** Replay a whole log. Rejected events are skipped and reported, never fatal. */
export const project = (events: readonly BoardEvent[]): Projection => {
  let board: BoardState | null = null;
  const rejected: RejectedEvent[] = [];
  for (const e of events) {
    const r = applyEvent(board, e);
    if (r.ok) board = r.value;
    else rejected.push({ seq: e.seq, error: r.error });
  }
  return { board, rejected };
};
