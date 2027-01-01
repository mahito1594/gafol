import { describe, expect, it } from "vitest";
import { project } from "./projection.ts";
import { evidence, events, INIT, type RawBody, option, topic } from "./test-support.ts";

const board = (...bodies: RawBody[]) => {
  const p = project(events(...bodies));
  if (!p.board) throw new Error("no board");
  return { board: p.board, rejected: p.rejected };
};

const codes = (r: { rejected: readonly { error: { code: string } }[] }) => r.rejected.map((x) => x.error.code);

describe("project", () => {
  it("starts an active session from session_init", () => {
    const { board: b } = board(INIT);
    expect(b.state).toBe("active");
    expect(b.topics).toEqual([]);
    expect(b.last_seq).toBe(1);
  });

  it("rejects everything before session_init", () => {
    const p = project(events(topic("T1"), INIT));
    expect(p.rejected.map((r) => r.error.code)).toEqual(["not_initialized"]);
    expect(p.board?.topics).toEqual([]);
  });

  it("keeps options, evidence and the thread on partial topic_upsert", () => {
    const { board: b } = board(
      INIT,
      topic("T1", { summary: "first" }),
      option("T1", "A"),
      evidence("T1", "E1", "docs"),
      { event: "human_submit", actor: "human", responses: [{ topic_id: "T1", action: "question", comment: "why?" }] },
      { event: "topic_upsert", topic_id: "T1", summary: "second" },
    );
    const t = b.topics[0]!;
    expect(t.title).toBe("Topic T1");
    expect(t.summary).toBe("second");
    expect(t.options.map((o) => o.id)).toEqual(["A"]);
    expect(t.evidence.map((e) => e.id)).toEqual(["E1"]);
    expect(t.thread).toHaveLength(1);
  });

  it("requires a title for a new topic", () => {
    expect(codes(board(INIT, { event: "topic_upsert", topic_id: "T1" }))).toEqual(["title_required"]);
  });

  it("rejects duplicate option ids and keeps registration order", () => {
    const r = board(INIT, topic("T1"), option("T1", "A"), option("T1", "B", true), {
      ...option("T1", "A"),
      option: { id: "A", label: "overwrite", gain: "", lose: "", break_cond: "", reversibility: "" },
    });
    expect(codes(r)).toEqual(["option_duplicate"]);
    expect(r.board.topics[0]!.options.map((o) => [o.id, o.label])).toEqual([
      ["A", "Option A"],
      ["B", "Option B"],
    ]);
  });

  describe("recommendation", () => {
    const recommend = (id: string | null) => ({ event: "topic_upsert", topic_id: "T1", recommended_option: id }) as const;
    const recommended = (r: ReturnType<typeof board>) => r.board.topics[0]!.recommended_option;

    it("keeps only the last recommended option of a log that recommends several", () => {
      const r = board(INIT, topic("T1"), option("T1", "A", true), option("T1", "D", true), option("T1", "E"));
      expect(codes(r)).toEqual([]);
      expect(recommended(r)).toBe("D");
      expect(r.board.topics[0]!.options.every((o) => !("recommended" in o))).toBe(true);
    });

    it("moves to a registered option, survives other edits, and can be withdrawn", () => {
      const base = [INIT, topic("T1"), option("T1", "A", true), option("T1", "B")] as const;
      expect(recommended(board(...base, recommend("B")))).toBe("B");
      expect(recommended(board(...base, recommend("B"), topic("T1", { summary: "edited" })))).toBe("B");
      expect(recommended(board(...base, recommend(null)))).toBeNull();
    });

    it("refuses an option the topic does not have, also on a new topic", () => {
      const r = board(INIT, topic("T1"), option("T1", "A", true), recommend("Z"), topic("T2", { recommended_option: "A" }));
      expect(codes(r)).toEqual(["option_not_found", "option_not_found"]);
      expect(recommended(r)).toBe("A");
    });

    it("changes neither the human's decision nor the order of the options", () => {
      const r = board(
        INIT,
        topic("T1"),
        option("T1", "A", true),
        option("T1", "B"),
        { event: "human_submit", actor: "human", responses: [{ topic_id: "T1", action: "decide", chosen_option: "A" }] },
        recommend("B"),
      );
      expect(codes(r)).toEqual([]);
      expect(r.board.topics[0]).toMatchObject({
        status: "decided",
        decided_option: "A",
        actor: "human",
        recommended_option: "B",
        options: [{ id: "A" }, { id: "B" }],
      });
    });
  });

  it("checks that the parent exists and rejects cycles", () => {
    const r = board(
      INIT,
      topic("T1"),
      topic("T1.1", { parent_id: "T1" }),
      topic("T2", { parent_id: "T9" }),
      { event: "topic_upsert", topic_id: "T1", parent_id: "T1.1" },
      { event: "topic_upsert", topic_id: "T1", parent_id: "T1" },
    );
    expect(codes(r)).toEqual(["parent_not_found", "parent_cycle", "parent_cycle"]);
    expect(r.board.topics.map((t) => [t.id, t.parent_id])).toEqual([
      ["T1", null],
      ["T1.1", "T1"],
    ]);
  });

  it("upgrades evidence with evidence_update", () => {
    const { board: b } = board(INIT, topic("T1"), evidence("T1", "E1", "unverified"), {
      event: "evidence_update",
      topic_id: "T1",
      evidence_id: "E1",
      level: "primary",
    });
    expect(b.topics[0]!.evidence[0]).toMatchObject({ id: "E1", level: "primary", text: "evidence E1" });
  });

  describe("status_change", () => {
    it("records which event brought the topic into its current status", () => {
      const at = (...log: Parameters<typeof board>) => board(...log).board.topics[0]!.status_seq;
      const base = [INIT, topic("T1"), { event: "status_change", topic_id: "T1", status: "investigating" }] as const;
      expect(at(INIT, topic("T1"))).toBe(2);
      expect(at(...base)).toBe(3);
      // Neither a reply nor the same status again is a change...
      expect(at(...base, { event: "agent_reply", topic_id: "T1", body: "b" }, topic("T1", { status: "investigating" }))).toBe(3);
      // ...but a human's request counts even if the topic already had that status.
      expect(
        at(...base, { event: "human_submit", actor: "human", responses: [{ topic_id: "T1", action: "investigate" }] }),
      ).toBe(4);
    });

    it("sets and clears the decision (human actor)", () => {
      const decided = board(INIT, topic("T1"), option("T1", "A"), {
        event: "status_change",
        actor: "human",
        topic_id: "T1",
        status: "decided",
        chosen_option: "A",
        reason: "cheap",
      });
      expect(decided.board.topics[0]).toMatchObject({
        status: "decided",
        decided_option: "A",
        decided_reason: "cheap",
      });
      const reopened = board(
        INIT,
        topic("T1"),
        option("T1", "A"),
        { event: "status_change", actor: "human", topic_id: "T1", status: "decided", chosen_option: "A" },
        { event: "status_change", actor: "human", topic_id: "T1", status: "open" },
      );
      expect(reopened.board.topics[0]).toMatchObject({ status: "open", decided_option: null, decided_reason: null });
    });

    it("requires an existing option when the topic has options", () => {
      const r = board(
        INIT,
        topic("T1"),
        option("T1", "A"),
        { event: "status_change", actor: "human", topic_id: "T1", status: "decided" },
        { event: "status_change", actor: "human", topic_id: "T1", status: "decided", chosen_option: "Z" },
      );
      expect(codes(r)).toEqual(["option_required", "option_not_found"]);
    });
  });

  describe("human_submit", () => {
    const base = [
      INIT,
      topic("T1"),
      option("T1", "A"),
      option("T1", "B"),
      topic("T2", { status: "proposed" }),
      topic("T3"),
      topic("T4", { status: "investigating" }),
    ] as const;

    it("applies the four actions and records them in the thread", () => {
      const { board: b } = board(...base, {
        event: "human_submit",
        actor: "human",
        responses: [
          { topic_id: "T1", action: "decide", chosen_option: "B", comment: "B is safer" },
          { topic_id: "T2", action: "question", comment: "what about X?" },
          { topic_id: "T3", action: "defer" },
          { topic_id: "T4", action: "question" },
        ],
      });
      const [t1, t2, t3, t4] = b.topics;
      expect(t1).toMatchObject({ status: "decided", decided_option: "B", decided_reason: "B is safer", actor: "human" });
      expect(t2).toMatchObject({ status: "open", actor: "human" });
      expect(t3).toMatchObject({ status: "deferred", actor: "human" });
      expect(t4).toMatchObject({ status: "investigating", actor: "agent" });
      expect(t1!.thread).toEqual([
        {
          kind: "human_action",
          seq: 8,
          timestamp: expect.any(String),
          actor: "human",
          action: "decide",
          chosen_option: "B",
          comment: "B is safer",
        },
      ]);
      expect(t2!.thread[0]).toMatchObject({ action: "question", comment: "what about X?" });
    });

    it("investigate clears an earlier decision", () => {
      const { board: b } = board(
        ...base,
        { event: "human_submit", actor: "human", responses: [{ topic_id: "T1", action: "decide", chosen_option: "A" }] },
        { event: "human_submit", actor: "human", responses: [{ topic_id: "T1", action: "investigate" }] },
      );
      expect(b.topics[0]).toMatchObject({ status: "investigating", decided_option: null, decided_reason: null });
    });

    it("rejects the whole submission when one response is invalid", () => {
      const r = board(...base, {
        event: "human_submit",
        actor: "human",
        responses: [
          { topic_id: "T3", action: "defer" },
          { topic_id: "T1", action: "decide", chosen_option: "Z" },
        ],
      });
      expect(codes(r)).toEqual(["option_not_found"]);
      expect(r.board.topics[2]!.status).toBe("open");
    });

    it("accepts any number of questions on one topic and keeps their order under one seq", () => {
      const r = board(...base, {
        event: "human_submit",
        actor: "human",
        responses: [
          { topic_id: "T2", action: "question", comment: "first" },
          { topic_id: "T3", action: "question", comment: "elsewhere" },
          { topic_id: "T2", action: "question", comment: "second" },
          { topic_id: "T2", action: "question", comment: "third" },
        ],
      });
      expect(codes(r)).toEqual([]);
      const thread = r.board.topics[1]!.thread;
      expect(thread.map((e) => [e.seq, e.kind === "human_action" && e.comment])).toEqual([
        [8, "first"],
        [8, "second"],
        [8, "third"],
      ]);
    });

    it.each([
      ["decide", "decided"],
      ["investigate", "investigating"],
      ["defer", "deferred"],
    ])("ends in the status of %s whether a question comes before or after it", (action, status) => {
      const settle = { topic_id: "T2", action };
      const question = { topic_id: "T2", action: "question", comment: "why?" };
      for (const responses of [[settle, question], [question, settle]]) {
        const r = board(...base, { event: "human_submit", actor: "human", responses });
        expect(codes(r)).toEqual([]);
        expect(r.board.topics[1]).toMatchObject({ status, actor: "human" });
        expect(r.board.topics[1]!.thread).toHaveLength(2);
      }
    });

    it("rejects a submission that is empty or sets one topic's status twice", () => {
      const r = board(
        ...base,
        { event: "human_submit", actor: "human", responses: [] },
        {
          event: "human_submit",
          actor: "human",
          responses: [
            { topic_id: "T3", action: "defer" },
            { topic_id: "T3", action: "investigate" },
          ],
        },
      );
      expect(codes(r)).toEqual(["empty_submit", "duplicate_response"]);
    });
  });

  describe("agent_reply", () => {
    const ask = {
      event: "human_submit",
      actor: "human",
      responses: [{ topic_id: "T1", action: "question", comment: "why?" }],
    } as const;

    it("adds replies to the thread in log order and leaves the rest of the topic alone", () => {
      const before = board(INIT, topic("T1", { summary: "the question", mermaid: "flowchart LR" }), ask);
      const r = board(
        INIT,
        topic("T1", { summary: "the question", mermaid: "flowchart LR" }),
        ask,
        { event: "agent_reply", topic_id: "T1", body: "because", mermaid: "flowchart TD" },
        ask,
        { event: "agent_reply", topic_id: "T1", body: "again" },
      );
      expect(codes(r)).toEqual([]);
      const { thread, updated_at: _u, ...rest } = r.board.topics[0]!;
      const { thread: _t, updated_at: _v, ...restBefore } = before.board.topics[0]!;
      expect(rest).toEqual(restBefore);
      expect(thread.map((e) => [e.seq, e.actor, e.kind])).toEqual([
        [3, "human", "human_action"],
        [4, "agent", "agent_reply"],
        [5, "human", "human_action"],
        [6, "agent", "agent_reply"],
      ]);
      expect(thread[1]).toEqual({
        kind: "agent_reply",
        seq: 4,
        timestamp: expect.any(String),
        actor: "agent",
        body: "because",
        mermaid: "flowchart TD",
      });
      expect(thread[3]).toMatchObject({ body: "again", mermaid: null });
    });

    it("answers a question on a decided topic without touching the decision", () => {
      const r = board(
        INIT,
        topic("T1"),
        option("T1", "A"),
        {
          event: "human_submit",
          actor: "human",
          responses: [
            { topic_id: "T1", action: "question", comment: "offline too?" },
            { topic_id: "T1", action: "decide", chosen_option: "A" },
          ],
        },
        { event: "agent_reply", topic_id: "T1", body: "yes" },
      );
      expect(codes(r)).toEqual([]);
      expect(r.board.topics[0]).toMatchObject({ status: "decided", decided_option: "A", actor: "human" });
      expect(r.board.topics[0]!.thread).toHaveLength(3);
    });

    it("rejects an unknown topic and a closed session", () => {
      const reply = { event: "agent_reply", topic_id: "T1", body: "x" };
      expect(codes(board(INIT, reply))).toEqual(["topic_not_found"]);
      expect(codes(board(INIT, topic("T1"), { event: "session_close", deferred_ids: [] }, reply))).toEqual([
        "session_closed",
      ]);
    });
  });

  describe("actor: who brought the topic into its current status", () => {
    const decidedByHuman = [
      INIT,
      topic("T1"),
      option("T1", "A"),
      { event: "human_submit", actor: "human", responses: [{ topic_id: "T1", action: "decide", chosen_option: "A" }] },
    ] as const;

    it("keeps the human as actor when an agent edits content or re-sends the same status", () => {
      const { board: b } = board(
        INIT,
        topic("T1"),
        { event: "human_submit", actor: "human", responses: [{ topic_id: "T1", action: "investigate" }] },
        { event: "topic_upsert", topic_id: "T1", summary: "researched" },
        { event: "topic_upsert", topic_id: "T1", status: "investigating" },
        { event: "status_change", topic_id: "T1", status: "investigating" },
      );
      expect(b.topics[0]).toMatchObject({ status: "investigating", actor: "human", summary: "researched" });
    });

    it("keeps a human decision and its actor when an agent edits the summary", () => {
      const r = board(...decidedByHuman, { event: "topic_upsert", topic_id: "T1", summary: "clarified" });
      expect(codes(r)).toEqual([]);
      expect(r.board.topics[0]).toMatchObject({ status: "decided", decided_option: "A", actor: "human", summary: "clarified" });
    });

    it("switches to the agent when the agent changes the status", () => {
      const { board: b } = board(
        INIT,
        topic("T1"),
        { event: "human_submit", actor: "human", responses: [{ topic_id: "T1", action: "investigate" }] },
        { event: "status_change", topic_id: "T1", status: "proposed" },
      );
      expect(b.topics[0]).toMatchObject({ status: "proposed", actor: "agent" });
    });
  });

  describe("agent status rules", () => {
    const humanDecided = [
      INIT,
      topic("T1"),
      option("T1", "A"),
      { event: "human_submit", actor: "human", responses: [{ topic_id: "T1", action: "decide", chosen_option: "A" }] },
    ] as const;

    it("rejects decided from an agent, on status_change and on topic_upsert", () => {
      const r = board(
        INIT,
        topic("T1"),
        option("T1", "A"),
        { event: "status_change", topic_id: "T1", status: "decided", chosen_option: "A" },
        { event: "topic_upsert", topic_id: "T1", status: "decided" },
        { event: "topic_upsert", actor: "human", topic_id: "T1", status: "decided" },
        topic("T2", { status: "decided" }),
      );
      expect(codes(r)).toEqual(["human_only_status", "human_only_status", "human_only_status", "human_only_status"]);
      expect(r.board.topics.map((t) => [t.id, t.status])).toEqual([["T1", "open"]]);
    });

    it("locks the status of a topic a human decided", () => {
      const r = board(
        ...humanDecided,
        { event: "status_change", topic_id: "T1", status: "proposed" },
        { event: "status_change", topic_id: "T1", status: "deferred" },
        { event: "topic_upsert", topic_id: "T1", status: "rejected" },
      );
      expect(codes(r)).toEqual(["human_decision_locked", "human_decision_locked", "human_decision_locked"]);
      expect(r.board.topics[0]).toMatchObject({ status: "decided", decided_option: "A", actor: "human" });
    });

    it("locks a topic the human deferred, but not one the agent deferred", () => {
      const r = board(
        INIT,
        topic("T1"),
        topic("T2"),
        { event: "human_submit", actor: "human", responses: [{ topic_id: "T1", action: "defer" }] },
        { event: "status_change", topic_id: "T2", status: "deferred" },
        { event: "status_change", topic_id: "T1", status: "proposed" },
        { event: "status_change", topic_id: "T2", status: "proposed" },
      );
      expect(codes(r)).toEqual(["human_decision_locked"]);
      expect(r.board.topics.map((t) => [t.id, t.status, t.actor])).toEqual([
        ["T1", "deferred", "human"],
        ["T2", "proposed", "agent"],
      ]);
    });

    it("accepts an agent re-sending the current status, and applies the content edit with it", () => {
      const r = board(
        INIT,
        topic("T1"),
        topic("T2"),
        { event: "human_submit", actor: "human", responses: [{ topic_id: "T2", action: "defer" }] },
        { event: "topic_upsert", topic_id: "T1", status: "open", summary: "open, edited" },
        { event: "topic_upsert", topic_id: "T2", status: "deferred", summary: "deferred, edited" },
        { event: "status_change", topic_id: "T2", status: "deferred" },
      );
      expect(codes(r)).toEqual([]);
      expect(r.board.topics.map((t) => [t.id, t.status, t.actor, t.summary])).toEqual([
        ["T1", "open", "agent", "open, edited"],
        ["T2", "deferred", "human", "deferred, edited"],
      ]);
    });

    it("does not lock a topic the human sent back for investigation", () => {
      const r = board(
        INIT,
        topic("T1"),
        { event: "human_submit", actor: "human", responses: [{ topic_id: "T1", action: "investigate" }] },
        { event: "status_change", topic_id: "T1", status: "proposed" },
      );
      expect(codes(r)).toEqual([]);
      expect(r.board.topics[0]!.status).toBe("proposed");
    });

    it("lets an agent create a topic as open but not move an existing topic back to open", () => {
      const r = board(
        INIT,
        topic("T1", { status: "open" }),
        topic("T2", { status: "proposed" }),
        { event: "status_change", topic_id: "T2", status: "open" },
        { event: "topic_upsert", topic_id: "T2", status: "open" },
      );
      expect(codes(r)).toEqual(["agent_status_not_allowed", "agent_status_not_allowed"]);
      expect(r.board.topics.map((t) => t.status)).toEqual(["open", "proposed"]);
    });

    it("lets an agent use every allowed status, including deferred", () => {
      for (const status of ["proposed", "investigating", "resolved", "rejected", "deferred"]) {
        const r = board(INIT, topic("T1"), { event: "status_change", topic_id: "T1", status });
        expect(codes(r)).toEqual([]);
        expect(r.board.topics[0]).toMatchObject({ status, actor: "agent" });
      }
    });

    it("rejects an agent's session_close that would defer a human-settled topic", () => {
      const r = board(...humanDecided, { event: "session_close", deferred_ids: ["T1"] });
      expect(codes(r)).toEqual(["human_decision_locked"]);
      expect(r.board.state).toBe("active");
    });

    it("skips an agent's decided found in an existing log on replay", () => {
      const r = board(
        INIT,
        topic("T1"),
        option("T1", "A"),
        { event: "status_change", topic_id: "T1", status: "decided", chosen_option: "A" },
        { event: "topic_upsert", topic_id: "T1", summary: "later edit" },
      );
      expect(r.rejected).toEqual([{ seq: 4, error: expect.objectContaining({ code: "human_only_status" }) }]);
      expect(r.board.topics[0]).toMatchObject({ status: "open", summary: "later edit" });
    });
  });

  it("session_close defers listed topics and blocks later writes", () => {
    const r = board(
      INIT,
      topic("T1"),
      topic("T2", { status: "resolved" }),
      { event: "session_close", deferred_ids: ["T1"] },
      topic("T3"),
    );
    expect(r.board.state).toBe("closed");
    expect(r.board.closed_at).not.toBeNull();
    expect(r.board.topics.map((t) => t.status)).toEqual(["deferred", "resolved"]);
    expect(codes(r)).toEqual(["session_closed"]);
  });
});
