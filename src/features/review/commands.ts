/** Human review from the Web UI: batched responses and releasing a waiting agent. */
import * as v from "valibot";
import { SubmittedResponseSchema, type NewEvent, type SubmittedResponse } from "../../board/events.ts";
import { err, ok, type Result } from "../../shared/result.ts";

/** Body of `POST /api/submit`. */
export const SubmitRequestSchema = v.strictObject({
  responses: v.pipe(
    v.array(v.strictObject(SubmittedResponseSchema.entries)),
    v.minLength(1, "responses must contain at least one item"),
  ),
});

/** Comments are optional; an empty comment is dropped rather than stored. */
const normalize = (r: SubmittedResponse): SubmittedResponse => {
  const { comment, ...rest } = r;
  return comment ? { ...rest, comment } : rest;
};

export const decideSubmit = (
  responses: readonly SubmittedResponse[],
): Result<readonly NewEvent[], never> =>
  ok([{ actor: "human", body: { event: "human_submit", responses: responses.map(normalize) } }]);

export type ReleaseError = { readonly kind: "no_waiting_agent"; readonly message: string };

/**
 * Release a waiting agent. Without a live `gafol wait` the release is
 * refused: wake events persist until consumed, so a stray release would make
 * the agent's next wait return at once instead of waiting for reactions.
 */
export const decideRelease = (agentWaiting: boolean): Result<readonly NewEvent[], ReleaseError> =>
  agentWaiting
    ? ok([{ actor: "human", body: { event: "wait_release", reason: "return_to_chat" } }])
    : err({ kind: "no_waiting_agent", message: "no agent is waiting (gafol wait is not running)" });
