/**
 * Event schema of the append-only log (`events.jsonl`).
 *
 * Each line is one `BoardEvent`. Commands produce `EventBody` values (no seq,
 * no timestamp); the event store stamps them while holding the log lock.
 */
import * as v from "valibot";
import { parseWith, type ParseError } from "../shared/parse.ts";
import { andThen, map, type Result } from "../shared/result.ts";
import {
  ActorSchema,
  EvidenceIdSchema,
  EvidenceLevelSchema,
  HumanActionSchema,
  NonEmptyTextSchema,
  OptionIdSchema,
  OptionItemSchema,
  RepoSlugSchema,
  SessionIdSchema,
  TopicIdSchema,
  TopicStatusSchema,
} from "./model.ts";

const header = {
  seq: v.pipe(v.number(), v.integer(), v.minValue(1)),
  actor: ActorSchema,
  timestamp: v.string(),
};

const SessionInitBody = v.object({
  event: v.literal("session_init"),
  session_id: SessionIdSchema,
  repo_slug: RepoSlugSchema,
  repo_name: v.string(),
  title: NonEmptyTextSchema,
});

const TopicUpsertBody = v.object({
  event: v.literal("topic_upsert"),
  topic_id: TopicIdSchema,
  parent_id: v.optional(v.nullable(TopicIdSchema)),
  title: v.optional(NonEmptyTextSchema),
  summary: v.optional(v.string()),
  status: v.optional(TopicStatusSchema),
  mermaid: v.optional(v.nullable(v.string())),
  /** Moves the agent's recommendation to this option; null withdraws it. */
  recommended_option: v.optional(v.nullable(OptionIdSchema)),
});

/**
 * An option as it is appended. `recommended: true` moves the topic's
 * recommendation to this option, so the last one appended wins.
 */
export const AppendedOptionSchema = v.object({
  ...OptionItemSchema.entries,
  recommended: v.optional(v.boolean(), false),
});
export type AppendedOption = v.InferOutput<typeof AppendedOptionSchema>;

const OptionAppendBody = v.object({
  event: v.literal("option_append"),
  topic_id: TopicIdSchema,
  option: AppendedOptionSchema,
});

export const EvidenceItemSchema = v.object({
  id: EvidenceIdSchema,
  level: EvidenceLevelSchema,
  text: NonEmptyTextSchema,
  ref: v.optional(v.string(), ""),
});

const EvidenceAppendBody = v.object({
  event: v.literal("evidence_append"),
  topic_id: TopicIdSchema,
  evidence: EvidenceItemSchema,
});

const EvidenceUpdateBody = v.object({
  event: v.literal("evidence_update"),
  topic_id: TopicIdSchema,
  evidence_id: EvidenceIdSchema,
  level: v.optional(EvidenceLevelSchema),
  text: v.optional(NonEmptyTextSchema),
  ref: v.optional(v.string()),
});

const StatusChangeBody = v.object({
  event: v.literal("status_change"),
  topic_id: TopicIdSchema,
  status: TopicStatusSchema,
  chosen_option: v.optional(OptionIdSchema),
  reason: v.optional(v.string()),
});

const AgentReplyBody = v.object({
  event: v.literal("agent_reply"),
  topic_id: TopicIdSchema,
  body: NonEmptyTextSchema,
  mermaid: v.optional(v.nullable(v.string())),
});

export const SubmittedResponseSchema = v.object({
  topic_id: TopicIdSchema,
  action: HumanActionSchema,
  chosen_option: v.optional(OptionIdSchema),
  comment: v.optional(v.pipe(v.string(), v.trim())),
});
export type SubmittedResponse = v.InferOutput<typeof SubmittedResponseSchema>;

const HumanSubmitBody = v.object({
  event: v.literal("human_submit"),
  responses: v.array(SubmittedResponseSchema),
});

const WaitReleaseBody = v.object({
  event: v.literal("wait_release"),
  reason: v.literal("return_to_chat"),
});

const SessionCloseBody = v.object({
  event: v.literal("session_close"),
  deferred_ids: v.array(TopicIdSchema),
});

const bodies = [
  SessionInitBody,
  TopicUpsertBody,
  OptionAppendBody,
  EvidenceAppendBody,
  EvidenceUpdateBody,
  StatusChangeBody,
  AgentReplyBody,
  HumanSubmitBody,
  WaitReleaseBody,
  SessionCloseBody,
] as const;

export const EventBodySchema = v.variant("event", bodies);
export type EventBody = v.InferOutput<typeof EventBodySchema>;
export type EventName = EventBody["event"];

const EventHeaderSchema = v.object(header);

/** A stamped event as stored in `events.jsonl`. */
export type BoardEvent = EventBody & v.InferOutput<typeof EventHeaderSchema>;

/** Parse one decoded JSON line of the log into a typed event. */
export const parseBoardEvent = (raw: unknown): Result<BoardEvent, ParseError> =>
  andThen(parseWith(EventHeaderSchema, raw, "event header"), (h) =>
    map(parseWith(EventBodySchema, raw, "event body"), (b): BoardEvent => ({ ...b, ...h })),
  );

/** An event body together with the actor that issued it, before stamping. */
export type NewEvent = { readonly actor: BoardEvent["actor"]; readonly body: EventBody };

/**
 * Events that wake up `gafol wait`. Agent events are not listed: an agent
 * that replies and then waits would be woken by its own reply.
 */
export const WAKE_EVENTS: readonly EventName[] = ["human_submit", "wait_release", "session_close"];

export const stamp = (e: NewEvent, seq: number, timestamp: string): BoardEvent => ({
  ...e.body,
  seq,
  actor: e.actor,
  timestamp,
});
