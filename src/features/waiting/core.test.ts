import { describe, expect, it } from "vitest";
import { events, INIT, topic } from "../../board/test-support.ts";
import { advanceCursor, INITIAL_CURSOR, isAgentWaiting, pendingWakeEvents, registrationDecision } from "./core.ts";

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

  it("is not woken by the agent's own reply", () => {
    const replied = events(INIT, topic("T1"), { event: "agent_reply", topic_id: "T1", body: "answer" });
    expect(pendingWakeEvents(replied, INITIAL_CURSOR)).toEqual([]);
  });

  it("never moves the cursor backwards", () => {
    expect(advanceCursor({ last_consumed_seq: 9 }, [])).toEqual({ last_consumed_seq: 9 });
  });
});

const waiter = { pid: 4242, started_at: "2026-12-12T00:00:00Z", timeout_at: null, delivering: false };
const delivering = { ...waiter, delivering: true };

describe("isAgentWaiting", () => {
  it("is true only for a live pid that has not started delivering", () => {
    expect(isAgentWaiting(waiter, () => true)).toBe(true);
    expect(isAgentWaiting(waiter, () => false)).toBe(false);
    expect(isAgentWaiting(null, () => true)).toBe(false);
    expect(isAgentWaiting(delivering, () => true)).toBe(false);
  });
});

describe("registrationDecision", () => {
  const SELF = 1;
  it("registers when nobody waits or the recorded wait has exited", () => {
    expect(registrationDecision(null, () => true, SELF)).toEqual({ kind: "register" });
    expect(registrationDecision(waiter, () => false, SELF)).toEqual({ kind: "register" });
  });

  it("refuses while another live wait owns the session, even while it delivers", () => {
    expect(registrationDecision(waiter, () => true, SELF)).toEqual({ kind: "refuse", waiter });
    expect(registrationDecision(delivering, () => true, SELF)).toEqual({ kind: "refuse", waiter: delivering });
  });

  it("lets the same process register again", () => {
    expect(registrationDecision(waiter, () => true, waiter.pid)).toEqual({ kind: "register" });
  });
});
