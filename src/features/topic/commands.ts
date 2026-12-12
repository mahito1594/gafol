/** Topic commands: create/update a topic and change its status. */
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
