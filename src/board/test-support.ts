/**
 * Test helpers for building logs from event bodies. Used by unit tests only;
 * production code never imports this module.
 */
import { parseBoardEvent, type BoardEvent, type EventBody, type NewEvent } from "./events.ts";
import type { Actor } from "./model.ts";

export type RawBody = { readonly event: EventBody["event"] | (string & {}) } & Record<string, unknown>;

/** Parse raw bodies into stamped events (seq 1..n), failing loudly on malformed input. */
export const events = (...bodies: (RawBody & { actor?: Actor })[]): BoardEvent[] =>
  bodies.map((b, i) => {
    const parsed = parseBoardEvent({
      actor: "agent",
      timestamp: `2026-12-12T00:00:${String(i).padStart(2, "0")}.000Z`,
      seq: i + 1,
      ...b,
    });
    if (!parsed.ok) throw new Error(`bad test event #${i + 1}: ${parsed.error.message}`);
    return parsed.value;
  });

/** Parse raw bodies into unstamped events, as a command would produce them. */
export const newEvents = (...bodies: (RawBody & { actor?: Actor })[]): NewEvent[] =>
  events(...bodies).map(({ seq: _s, actor, timestamp: _t, ...body }) => ({ actor, body }));

export const INIT: RawBody = {
  event: "session_init",
  session_id: "20261212-000000-abcd",
  repo_slug: "repo-0123abcd",
  repo_name: "repo",
  title: "Test session",
};

export const topic = (id: string, extra: Record<string, unknown> = {}): RawBody => ({
  event: "topic_upsert",
  topic_id: id,
  title: `Topic ${id}`,
  ...extra,
});

export const option = (topicId: string, id: string, recommended = false): RawBody => ({
  event: "option_append",
  topic_id: topicId,
  option: {
    id,
    recommended,
    label: `Option ${id}`,
    gain: "g",
    lose: "l",
    break_cond: "b",
    reversibility: "high",
  },
});

export const evidence = (topicId: string, id: string, level: string): RawBody => ({
  event: "evidence_append",
  topic_id: topicId,
  evidence: { id, level, text: `evidence ${id}`, ref: "ref" },
});
