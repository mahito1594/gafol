import { describe, expect, it } from "vitest";
import { project } from "../../board/projection.ts";
import { evidence, events, INIT, type RawBody, topic } from "../../board/test-support.ts";
import { decideClose, evaluateGate } from "./gate.ts";

const boardOf = (...bodies: RawBody[]) => {
  const b = project(events(...bodies)).board;
  if (!b) throw new Error("no board");
  return b;
};

describe("evaluateGate", () => {
  it("passes when everything is settled", () => {
    const b = boardOf(INIT, topic("T1", { status: "resolved" }), evidence("T1", "E1", "primary"));
    expect(evaluateGate(b)).toEqual({ passable: true, open_topics: [], unverified_evidence: [] });
  });

  it("blocks on undecided topics and on unverified evidence of live topics", () => {
    const b = boardOf(
      INIT,
      topic("T1"),
      topic("T2", { status: "proposed" }),
      topic("T3", { status: "investigating" }),
      topic("T4", { status: "resolved" }),
      evidence("T4", "E1", "unverified"),
      topic("T5", { status: "deferred" }),
      evidence("T5", "E1", "unverified"),
      topic("T6", { status: "rejected" }),
      evidence("T6", "E1", "unverified"),
    );
    const gate = evaluateGate(b);
    expect(gate.passable).toBe(false);
    expect(gate.open_topics.map((t) => t.topic_id)).toEqual(["T1", "T2", "T3"]);
    expect(gate.unverified_evidence.map((e) => `${e.topic_id}/${e.evidence_id}`)).toEqual(["T4/E1"]);
  });

  it("is cleared by upgrading the evidence", () => {
    const b = boardOf(INIT, topic("T1", { status: "resolved" }), evidence("T1", "E1", "unverified"), {
      event: "evidence_update",
      topic_id: "T1",
      evidence_id: "E1",
      level: "primary",
    });
    expect(evaluateGate(b).passable).toBe(true);
  });
});

describe("decideClose", () => {
  const b = boardOf(
    INIT,
    topic("T1"),
    topic("T2", { status: "resolved" }),
    evidence("T2", "E1", "unverified"),
    topic("T3", { status: "resolved" }),
  );

  it("is blocked without deferOpen", () => {
    expect(decideClose(b, { deferOpen: false, actor: "agent" }).kind).toBe("blocked");
  });

  it("defers undecided topics with deferOpen and keeps settled ones", () => {
    const d = decideClose(b, { deferOpen: true, actor: "human" });
    expect(d.kind).toBe("close");
    if (d.kind !== "close") return;
    expect(d.event).toEqual({ actor: "human", body: { event: "session_close", deferred_ids: ["T1"] } });
  });
});
