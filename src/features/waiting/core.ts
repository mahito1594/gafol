/**
 * Pure rules of `gafol wait`: which events wake the agent, whether a recorded
 * waiter process still counts as waiting, and whether another wait may start.
 *
 * Delivery is at-least-once: the cursor advances only after the output was
 * written, so a wait that dies in between returns the same events again.
 */
import * as v from "valibot";
import { WAKE_EVENTS, type BoardEvent } from "../../board/events.ts";

export const WaiterSchema = v.object({
  pid: v.pipe(v.number(), v.integer(), v.minValue(1)),
  started_at: v.string(),
  /** When the wait gives up by itself; null without --timeout. */
  timeout_at: v.optional(v.nullable(v.string()), null),
  /**
   * The wait has picked its events and is printing them. It no longer counts
   * as waiting (a release now would only wake the next wait), but it still
   * owns the session: another wait must not deliver the same events.
   */
  delivering: v.optional(v.boolean(), false),
});
export type Waiter = v.InferOutput<typeof WaiterSchema>;

export const CursorSchema = v.object({
  last_consumed_seq: v.pipe(v.number(), v.integer(), v.minValue(0)),
});
export type Cursor = v.InferOutput<typeof CursorSchema>;

export const INITIAL_CURSOR: Cursor = { last_consumed_seq: 0 };

/**
 * Wake events the agent has not consumed yet, in log order. Events the
 * projection rejected (e.g. after a manual edit) never wake the agent.
 */
export const pendingWakeEvents = (
  events: readonly BoardEvent[],
  cursor: Cursor,
  rejectedSeqs: ReadonlySet<number> = new Set(),
): BoardEvent[] =>
  events.filter(
    (e) => e.seq > cursor.last_consumed_seq && WAKE_EVENTS.includes(e.event) && !rejectedSeqs.has(e.seq),
  );

/** The cursor after handing `delivered` to the agent. */
export const advanceCursor = (cursor: Cursor, delivered: readonly BoardEvent[]): Cursor => ({
  last_consumed_seq: Math.max(cursor.last_consumed_seq, ...delivered.map((e) => e.seq)),
});

/**
 * Whether an agent is waiting for the human: a live waiter that has not
 * started delivering. A dead pid is a stale file.
 */
export const isAgentWaiting = (
  waiter: Waiter | null,
  isProcessAlive: (pid: number) => boolean,
): boolean => waiter !== null && !waiter.delivering && isProcessAlive(waiter.pid);

export type Registration =
  | { readonly kind: "register" }
  | { readonly kind: "refuse"; readonly waiter: Waiter };

/**
 * One wait per session: a new wait is refused while another live wait owns
 * the session, delivering or not. A dead one is replaced.
 */
export const registrationDecision = (
  existing: Waiter | null,
  isProcessAlive: (pid: number) => boolean,
  selfPid: number,
): Registration =>
  existing !== null && existing.pid !== selfPid && isProcessAlive(existing.pid)
    ? { kind: "refuse", waiter: existing }
    : { kind: "register" };

export type WaitOutput =
  | { readonly status: "event"; readonly events: readonly BoardEvent[] }
  | { readonly status: "timeout" }
  | { readonly status: "closed"; readonly events: readonly [] };
