import { describe, expect, it } from "vitest";
import { project } from "../../../board/projection.ts";
import { events, INIT, topic, type RawBody } from "../../../board/test-support.ts";
import { treeOrder } from "./tree.ts";
import { awaitsAnswer, turnOf } from "./turn.ts";

const ask = (action: string) =>
  ({ event: "human_submit", actor: "human", responses: [{ topic_id: "T1", action, comment: "c" }] }) as const;
const reply: RawBody = { event: "agent_reply", topic_id: "T1", body: "answer" };
const status = (s: string): RawBody => ({ event: "status_change", topic_id: "T1", status: s });
const after = (...log: Parameters<typeof events>) => {
  const { board, rejected } = project(events(INIT, topic("T1"), ...log));
  expect(rejected).toEqual([]);
  return board!.topics[0]!;
};

describe("turnOf", () => {
  it.each([
    ["open without a conversation", [], "you"],
    ["open with a question", [ask("question")], "agent"],
    ["open with an answered question", [ask("question"), reply], "you"],
    ["open with another question after the answer", [ask("question"), reply, ask("question")], "agent"],
    ["proposed", [status("proposed")], "you"],
    ["proposed, reopened by a question", [status("proposed"), ask("question")], "agent"],
    ["investigating on request", [ask("investigate")], "agent"],
    ["investigating on request, reported", [ask("investigate"), reply], "you"],
    ["investigating on request, reported, then asked", [ask("investigate"), reply, ask("question")], "agent"],
    ["investigating on request again after a report", [ask("investigate"), reply, ask("investigate")], "agent"],
    ["investigating by the agent", [status("investigating")], "agent"],
    ["investigating by the agent after an answer", [ask("question"), reply, status("investigating")], "agent"],
    ["investigating by the agent, reported", [status("investigating"), reply], "you"],
    ["deferred", [ask("defer")], "deferred"],
    ["deferred with a question", [ask("defer"), ask("question")], "deferred"],
    ["decided", [ask("decide")], "done"],
    ["decided with a question", [ask("decide"), ask("question")], "done"],
    ["resolved", [status("resolved")], "done"],
    ["rejected", [status("rejected")], "done"],
  ] as const)("%s", (_name, log, turn) => {
    expect(turnOf(after(...log))).toBe(turn);
  });
});

describe("awaitsAnswer", () => {
  it("is true from a question until the next reply", () => {
    expect(awaitsAnswer(after(ask("decide")))).toBe(false);
    expect(awaitsAnswer(after(ask("decide"), ask("question")))).toBe(true);
    expect(awaitsAnswer(after(ask("decide"), ask("question"), reply))).toBe(false);
  });
});

describe("treeOrder", () => {
  it("puts children after their parent and keeps registration order otherwise", () => {
    const { board } = project(
      events(INIT, topic("T1"), topic("T2"), topic("T1.1", { parent_id: "T1" }), topic("T1.1.1", { parent_id: "T1.1" }), topic("T1.2", { parent_id: "T1" })),
    );
    expect(treeOrder(board!.topics).map((t) => t.id)).toEqual(["T1", "T1.1", "T1.1.1", "T1.2", "T2"]);
  });
});
