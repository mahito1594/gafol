/** Topic commands: create/update a topic, change its status and reply in its thread. */
import * as v from "valibot";
import type { NewEvent } from "../../board/events.ts";
import {
  NonEmptyTextSchema,
  OptionIdSchema,
  TopicIdSchema,
  TopicStatusSchema,
  type BoardState,
  type TopicId,
} from "../../board/model.ts";
import { ok, type Result } from "../../shared/result.ts";

/**
 * Input accepted by `gafol topic upsert` (flags or `--file` JSON). Strict:
 * unknown keys such as `topic_id` are rejected instead of ignored.
 */
export const TopicUpsertInputSchema = v.strictObject({
  id: v.optional(TopicIdSchema),
  parent: v.optional(v.nullable(TopicIdSchema)),
  title: v.optional(NonEmptyTextSchema),
  summary: v.optional(v.string()),
  status: v.optional(TopicStatusSchema),
  mermaid: v.optional(v.nullable(v.string())),
  recommended: v.optional(v.nullable(OptionIdSchema)),
});
export type TopicUpsertInput = v.InferOutput<typeof TopicUpsertInputSchema>;

/**
 * Next free id: `T<n>` at the top level, `<parent>.<n>` under a parent, where
 * n is one more than the largest sibling number in use.
 */
export const nextTopicId = (board: BoardState, parent: TopicId | null): TopicId => {
  const prefix = parent ? `${parent}.` : "T";
  const pattern = parent
    ? new RegExp(`^${parent.replace(/\./g, "\\.")}\\.(\\d+)$`)
    : /^T(\d+)$/;
  const max = board.topics.reduce((m, t) => {
    const match = pattern.exec(t.id);
    return match ? Math.max(m, Number(match[1])) : m;
  }, 0);
  return `${prefix}${max + 1}` as TopicId;
};

export const decideTopicUpsert = (
  board: BoardState | null,
  input: TopicUpsertInput,
): Result<readonly NewEvent[], never> => {
  const parent = input.parent ?? null;
  const topic_id = input.id ?? (board ? nextTopicId(board, parent) : ("T1" as TopicId));
  return ok([
    {
      actor: "agent",
      body: {
        event: "topic_upsert",
        topic_id,
        ...(input.parent !== undefined ? { parent_id: input.parent } : {}),
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.summary !== undefined ? { summary: input.summary } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.mermaid !== undefined ? { mermaid: input.mermaid } : {}),
        ...(input.recommended !== undefined ? { recommended_option: input.recommended } : {}),
      },
    },
  ]);
};

export const TopicStatusInputSchema = v.strictObject({
  topic: TopicIdSchema,
  status: TopicStatusSchema,
  option: v.optional(OptionIdSchema),
  reason: v.optional(v.string()),
});
export type TopicStatusInput = v.InferOutput<typeof TopicStatusInputSchema>;

export const decideTopicStatus = (input: TopicStatusInput): Result<readonly NewEvent[], never> =>
  ok([
    {
      actor: "agent",
      body: {
        event: "status_change",
        topic_id: input.topic,
        status: input.status,
        ...(input.option !== undefined ? { chosen_option: input.option } : {}),
        ...(input.reason !== undefined ? { reason: input.reason } : {}),
      },
    },
  ]);

/** One reply (flags, or one item of the `--file` JSON). Strict like the inputs above. */
export const TopicReplyInputSchema = v.strictObject({
  topic: TopicIdSchema,
  body: NonEmptyTextSchema,
  mermaid: v.optional(v.nullable(v.string())),
});
export type TopicReplyInput = v.InferOutput<typeof TopicReplyInputSchema>;

/**
 * `--file` JSON: one reply or a non-empty array of replies. A single reply is
 * wrapped first instead of using a union, whose errors would not say which
 * reply and field are wrong.
 */
export const TopicReplyFileSchema = v.pipe(
  v.unknown(),
  v.transform((x) => (Array.isArray(x) ? (x as unknown[]) : [x])),
  v.array(TopicReplyInputSchema),
  v.minLength(1, "must contain at least one reply"),
);

/** One event per reply; `commit` appends all of them or none. */
export const decideTopicReply = (replies: readonly TopicReplyInput[]): Result<readonly NewEvent[], never> =>
  ok(
    replies.map((r): NewEvent => ({
      actor: "agent",
      body: {
        event: "agent_reply",
        topic_id: r.topic,
        body: r.body,
        ...(r.mermaid != null ? { mermaid: r.mermaid } : {}),
      },
    })),
  );
