/** Evidence commands: record assumptions/grounds of a topic and upgrade them once verified. */
import * as v from "valibot";
import type { NewEvent } from "../../board/events.ts";
import {
  EvidenceIdSchema,
  EvidenceLevelSchema,
  NonEmptyTextSchema,
  TopicIdSchema,
  type BoardState,
  type EvidenceId,
  type TopicId,
} from "../../board/model.ts";
import { ok, type Result } from "../../shared/result.ts";

/** Input schemas are strict: a misspelled key is an error, not silently dropped. */
export const EvidenceDraftSchema = v.strictObject({
  id: v.optional(EvidenceIdSchema),
  level: EvidenceLevelSchema,
  text: NonEmptyTextSchema,
  ref: v.optional(v.string(), ""),
});
export type EvidenceDraft = v.InferOutput<typeof EvidenceDraftSchema>;

/** `--file` JSON for `gafol evidence add`: one item, an array, or `{ "evidence": [...] }`. */
export const EvidenceFileSchema = v.union([
  v.pipe(v.array(EvidenceDraftSchema), v.minLength(1, "at least one evidence item is required")),
  v.pipe(
    EvidenceDraftSchema,
    v.transform((e) => [e]),
  ),
  v.pipe(
    v.strictObject({ evidence: v.pipe(v.array(EvidenceDraftSchema), v.minLength(1)) }),
    v.transform((o) => o.evidence),
  ),
]);

export type EvidenceAddInput = { readonly topic: TopicId; readonly items: readonly EvidenceDraft[] };

const evidenceNumber = (id: string): number => Number(id.slice(1));

/** Assign `E<n>` ids (continuing after the largest id in the topic) to items without one. */
export const decideEvidenceAdd = (
  board: BoardState | null,
  input: EvidenceAddInput,
): Result<readonly NewEvent[], never> => {
  const existing = board?.topics.find((t) => t.id === input.topic)?.evidence ?? [];
  let next =
    Math.max(0, ...existing.map((e) => evidenceNumber(e.id)), ...input.items.flatMap((e) => (e.id ? [evidenceNumber(e.id)] : []))) + 1;
  return ok(
    input.items.map((item) => {
      const id = item.id ?? (`E${next++}` as EvidenceId);
      return {
        actor: "agent" as const,
        body: {
          event: "evidence_append" as const,
          topic_id: input.topic,
          evidence: { id, level: item.level, text: item.text, ref: item.ref },
        },
      };
    }),
  );
};

export const EvidenceUpdateInputSchema = v.pipe(
  v.strictObject({
    topic: TopicIdSchema,
    id: EvidenceIdSchema,
    level: v.optional(EvidenceLevelSchema),
    text: v.optional(NonEmptyTextSchema),
    ref: v.optional(v.string()),
  }),
  v.check(
    (i) => i.level !== undefined || i.text !== undefined || i.ref !== undefined,
    "pass at least one of --level, --text, --ref",
  ),
);
export type EvidenceUpdateInput = v.InferOutput<typeof EvidenceUpdateInputSchema>;

export const decideEvidenceUpdate = (input: EvidenceUpdateInput): Result<readonly NewEvent[], never> =>
  ok([
    {
      actor: "agent",
      body: {
        event: "evidence_update",
        topic_id: input.topic,
        evidence_id: input.id,
        ...(input.level !== undefined ? { level: input.level } : {}),
        ...(input.text !== undefined ? { text: input.text } : {}),
        ...(input.ref !== undefined ? { ref: input.ref } : {}),
      },
    },
  ]);
