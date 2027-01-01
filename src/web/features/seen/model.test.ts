import { describe, expect, it } from "vitest";
import { project } from "../../../board/projection.ts";
import { events, INIT, topic } from "../../../board/test-support.ts";
import { hasNewReply, markSeen, mergeSeen, parseSeen } from "./model.ts";

const ask = {
  event: "human_submit",
  actor: "human",
  responses: [{ topic_id: "T1", action: "question", comment: "c" }],
} as const;
const reply = { event: "agent_reply", topic_id: "T1", body: "answer" };
const after = (...log: Parameters<typeof events>) => project(events(INIT, topic("T1"), ...log)).board!.topics[0]!;

describe("hasNewReply", () => {
  it("is true for a reply after the topic was last open, until it is opened again", () => {
    const seen = markSeen({}, after(ask));
    expect(hasNewReply(seen, after(ask))).toBe(false);
    const replied = after(ask, reply);
    expect(hasNewReply(seen, replied)).toBe(true);
    expect(hasNewReply(markSeen(seen, replied), replied)).toBe(false);
  });

  it("keeps a reply new when a question sent from the board follows it", () => {
    expect(hasNewReply(markSeen({}, after(ask)), after(ask, reply, ask))).toBe(true);
  });

  it("without a record, counts only replies after the human's last reaction", () => {
    expect(hasNewReply({}, after(ask, reply))).toBe(true);
    expect(hasNewReply({}, after(ask, reply, ask))).toBe(false);
    expect(hasNewReply({}, after())).toBe(false);
  });
});

describe("mergeSeen", () => {
  it("keeps every topic, and the later entry where both records have one", () => {
    expect(mergeSeen({ T1: 5, T2: 2 }, { T2: 7, T3: 1 })).toEqual({ T1: 5, T2: 7, T3: 1 });
    expect(mergeSeen({ T2: 7 }, { T2: 2 })).toEqual({ T2: 7 });
  });
});

describe("parseSeen", () => {
  it("reads what was stored and drops anything malformed", () => {
    expect(parseSeen('{"T1":3}')).toEqual({ T1: 3 });
    for (const bad of [null, "", "x", "null", '{"T1":"3"}']) expect(parseSeen(bad)).toEqual({});
  });
});
