import { describe, expect, it } from "vitest";
import { events, INIT, topic } from "../../board/test-support.ts";
import { advanceCursor, INITIAL_CURSOR, isAgentWaiting, pendingWakeEvents } from "./core.ts";

describe("pendingWakeEvents", () => {
  const log = events(
    INIT,
    topic("T1"),
    { event: "human_submit", actor: "human", responses: [{ topic_id: "T1", action: "defer" }] },
    { event: "wait_release", actor: "human", reason: "return_to_chat" },
    topic("T2"),
  );

  it("returns every unconsumed wake event once", () => {
    const first = pendingWakeEvents(log, INITIAL_CURSOR);
    expect(first.map((e) => e.event)).toEqual(["human_submit", "wait_release"]);
    const cursor = advanceCursor(INITIAL_CURSOR, first);
    expect(cursor).toEqual({ last_consumed_seq: 4 });
    expect(pendingWakeEvents(log, cursor)).toEqual([]);
  });

  it("skips wake events the projection rejected", () => {
    expect(pendingWakeEvents(log, INITIAL_CURSOR, new Set([3])).map((e) => e.seq)).toEqual([4]);
  });

  it("never moves the cursor backwards", () => {
    expect(advanceCursor({ last_consumed_seq: 9 }, [])).toEqual({ last_consumed_seq: 9 });
  });
});

describe("isAgentWaiting", () => {
  const waiter = { pid: 4242, started_at: "2026-12-12T00:00:00Z" };
  it("is true only for a live pid", () => {
    expect(isAgentWaiting(waiter, () => true)).toBe(true);
    expect(isAgentWaiting(waiter, () => false)).toBe(false);
    expect(isAgentWaiting(null, () => true)).toBe(false);
  });
});
