/**
 * Pure rules of `gafol wait`: which events wake the agent, and whether a
 * recorded waiter process still counts as waiting.
 */
import * as v from "valibot";
import { WAKE_EVENTS, type BoardEvent } from "../../board/events.ts";

export const WaiterSchema = v.object({
  pid: v.pipe(v.number(), v.integer(), v.minValue(1)),
  started_at: v.string(),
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

/** A waiter file only counts while its process is alive; a dead pid is stale. */
export const isAgentWaiting = (
  waiter: Waiter | null,
  isProcessAlive: (pid: number) => boolean,
): boolean => waiter !== null && isProcessAlive(waiter.pid);

export type WaitOutput =
  | { readonly status: "event"; readonly events: readonly BoardEvent[] }
  | { readonly status: "timeout" }
  | { readonly status: "closed"; readonly events: readonly [] };
