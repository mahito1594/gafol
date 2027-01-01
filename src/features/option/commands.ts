/** Option command: append rows to a topic's comparison table (append-only, order fixed). */
import * as v from "valibot";
import { AppendedOptionSchema, type AppendedOption, type NewEvent } from "../../board/events.ts";
import type { TopicId } from "../../board/model.ts";
import { ok, type Result } from "../../shared/result.ts";

/** One option in an input file; strict, so a misspelled key is an error. */
export const OptionInputSchema = v.strictObject(AppendedOptionSchema.entries);

/**
 * `--file` JSON for `gafol option add`: one option object or an array of them.
 * At most one may be recommended: a topic has a single recommendation.
 */
export const OptionFileSchema = v.pipe(
  v.union([
    v.pipe(v.array(OptionInputSchema), v.minLength(1, "at least one option is required")),
    v.pipe(
      OptionInputSchema,
      v.transform((o) => [o]),
    ),
    v.pipe(
      v.strictObject({ options: v.pipe(v.array(OptionInputSchema), v.minLength(1)) }),
      v.transform((o) => o.options),
    ),
  ]),
  v.check(
    (options) => options.filter((o) => o.recommended).length <= 1,
    "only one option can be recommended; a topic has a single recommendation",
  ),
);

export type OptionAddInput = { readonly topic: TopicId; readonly options: readonly AppendedOption[] };

/**
 * One `option_append` per option, in the given order. Duplicate ids (against
 * the table or within the batch) are rejected by the projection, so the
 * whole batch fails without touching existing options.
 */
export const decideOptionAdd = (input: OptionAddInput): Result<readonly NewEvent[], never> =>
  ok(
    input.options.map((option) => ({
      actor: "agent" as const,
      body: { event: "option_append" as const, topic_id: input.topic, option },
    })),
  );
