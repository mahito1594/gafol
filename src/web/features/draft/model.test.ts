import { describe, expect, it } from "vitest";
import { project } from "../../../board/projection.ts";
import { events, INIT, option, topic } from "../../../board/test-support.ts";
import type { BoardState, OptionId, Topic } from "../../shared/api/types.ts";
import {
  activeChoice,
  addQuestion,
  badgeLabel,
  choose,
  editQuestion,
  EMPTY_TOPIC_DRAFT,
  finishQuestion,
  incompleteTopics,
  removeQuestion,
  summarize,
  toResponses,
  typeReason,
  typeText,
  withdrawChoice,
  withoutSent,
  type TopicDraft,
} from "./model.ts";
import { parseDrafts } from "./persisted.ts";

const board = project(
  events(INIT, topic("T1"), option("T1", "A"), option("T1", "B", true), topic("T2")),
).board!;
const [t1, t2] = board.topics as [Topic, Topic];
const A = "A" as OptionId;
const B = "B" as OptionId;

const decidedT1: BoardState = {
  ...board,
  topics: [{ ...t1, status: "decided", decided_option: A, decided_reason: null }, t2],
};

/** A draft with questions added one after another. */
const asked = (...questions: string[]): TopicDraft =>
  questions.reduce((d, q) => addQuestion(typeText(d, q)), EMPTY_TOPIC_DRAFT);
const comments = (d: TopicDraft) => d.questions.map((q) => q.comment);

describe("questions", () => {
  it("are added in order, emptying the input each time", () => {
    const d = asked(" why? ", "how?\nand when?");
    expect(comments(d)).toEqual(["why?", "how?\nand when?"]);
    expect(d.text).toBe("");
  });

  it("are not added from blank text", () => {
    const d = typeText(asked("why?"), " \n ");
    expect(addQuestion(d)).toBe(d);
  });

  it("can be edited and removed one by one; one left empty is removed", () => {
    const d = asked("a", "b", "c");
    expect(comments(editQuestion(d, 2, "B"))).toEqual(["a", "B", "c"]);
    expect(comments(removeQuestion(d, 1))).toEqual(["b", "c"]);
    expect(comments(finishQuestion(d, 2))).toEqual(["a", "b", "c"]);
    expect(comments(finishQuestion(editQuestion(d, 2, " "), 2))).toEqual(["a", "c"]);
  });
});

describe("choice", () => {
  it("is replaced by a newer one, keeping the reason", () => {
    const d = typeReason(choose(EMPTY_TOPIC_DRAFT, "decide", A), "cheap");
    expect(choose(d, "decide", B).choice).toEqual({ action: "decide", option: "B", reason: "cheap" });
    expect(choose(d, "defer").choice).toEqual({ action: "defer", option: null, reason: "cheap" });
  });

  it("can be withdrawn without touching the questions or the input", () => {
    const d = typeText(asked("why?"), "half");
    expect(withdrawChoice(choose(d, "decide", A))).toEqual(d);
  });

  it("no longer counts once the topic is decided", () => {
    const d = choose(asked("why?"), "decide", B);
    expect(activeChoice(d, t1)).not.toBeNull();
    expect(activeChoice(d, decidedT1.topics[0]!)).toBeNull();
    expect(toResponses({ T1: d }, decidedT1)).toEqual([{ topic_id: "T1", action: "question", comment: "why?" }]);
    expect(summarize({ T1: d }, decidedT1)).toMatchObject({ count: 1, breakdown: "質問 1" });
  });
});

describe("toResponses", () => {
  it("sends every topic in board order, questions before the choice, without the input", () => {
    const drafts = {
      T2: typeReason(choose(asked("needed?"), "decide"), " yes "),
      T1: typeText(choose(asked("first", "second"), "decide", A), "half-written"),
    };
    const responses = toResponses(drafts, board);
    expect(responses).toEqual([
      { topic_id: "T1", action: "question", comment: "first" },
      { topic_id: "T1", action: "question", comment: "second" },
      { topic_id: "T1", action: "decide", chosen_option: "A" },
      { topic_id: "T2", action: "question", comment: "needed?" },
      { topic_id: "T2", action: "decide", comment: "yes" },
    ]);
    const submitted = project(
      events(INIT, topic("T1"), option("T1", "A"), topic("T2"), { event: "human_submit", actor: "human", responses }),
    );
    expect(submitted.rejected).toEqual([]);
  });

  it("sends nothing for text that is only in the input", () => {
    const drafts = { T1: typeText(EMPTY_TOPIC_DRAFT, "half-written") };
    expect(toResponses(drafts, board)).toEqual([]);
    expect(summarize(drafts, board)).toEqual({ count: 0, breakdown: "", written: 1 });
  });

  it("flags a decision without an option once the topic has options", () => {
    const early = choose(EMPTY_TOPIC_DRAFT, "decide");
    expect(incompleteTopics({ T2: early }, board)).toEqual([]);
    const later = { ...board, topics: [t1, { ...t2, options: t1.options }] };
    expect(incompleteTopics({ T2: early }, later)).toEqual(["T2"]);
    expect(incompleteTopics({ T2: choose(early, "decide", A) }, later)).toEqual([]);
  });
});

describe("withoutSent", () => {
  it("keeps the input and whatever was added or changed during the submission", () => {
    const sent = { T1: typeText(choose(asked("a"), "investigate"), "half"), T2: asked("b") };
    const now = { T1: typeReason(addQuestion(typeText(sent.T1, "late")), "because"), T2: sent.T2 };
    const left = withoutSent(now, sent);
    expect(comments(left.T1!)).toEqual(["late"]);
    expect(left.T1!.choice).toMatchObject({ action: "investigate", reason: "because" });
    expect(left.T2).toEqual(EMPTY_TOPIC_DRAFT);
    expect(withoutSent(sent, sent).T1).toEqual(typeText(EMPTY_TOPIC_DRAFT, "half"));
  });
});

describe("labels", () => {
  it("shows the breakdown in the sidebar badge", () => {
    expect(badgeLabel(choose(EMPTY_TOPIC_DRAFT, "decide", A), t1)).toBe("◆ 決定:A");
    expect(badgeLabel(choose(asked("a", "b"), "decide", A), t1)).toBe("◆ 決定:A +質問2");
    expect(badgeLabel(choose(asked("a"), "defer"), t1)).toBe("◆ 保留 +質問1");
    expect(badgeLabel(asked("a"), t1)).toBe("◆ 質問");
    expect(badgeLabel(asked("a", "b"), t1)).toBe("◆ 質問2");
    expect(badgeLabel(typeText(EMPTY_TOPIC_DRAFT, "half"), t1)).toBeNull();
  });

  it("summarizes all topics for the submit bar", () => {
    const drafts = { T1: choose(asked("a"), "decide", B), T2: typeText(choose(asked("b"), "investigate"), "half") };
    expect(summarize(drafts, board)).toEqual({ count: 4, breakdown: "決定：案B、要追加調査、質問 2", written: 1 });
  });
});

describe("parseDrafts", () => {
  it("reads back what the store writes", () => {
    const drafts = { T1: typeText(choose(asked("a", "b"), "decide", A), "half"), T2: EMPTY_TOPIC_DRAFT };
    expect(parseDrafts(JSON.stringify(drafts))).toEqual(drafts);
  });

  it("converts the earlier format with one reaction per topic", () => {
    const text = JSON.stringify({
      T1: { action: "decide", option: "A", comment: "go" },
      T2: { action: "question", option: null, comment: "why?" },
      T3: { action: "defer", option: "A", comment: "" },
    });
    expect(parseDrafts(text)).toEqual({
      T1: typeReason(choose(EMPTY_TOPIC_DRAFT, "decide", A), "go"),
      T2: typeText(EMPTY_TOPIC_DRAFT, "why?"),
      T3: choose(EMPTY_TOPIC_DRAFT, "defer"),
    });
  });

  it("drops what it cannot read and keeps the rest", () => {
    expect(parseDrafts(null)).toEqual({});
    for (const text of ["", "{nope", "null", "3", "[]"]) expect(parseDrafts(text)).toEqual({});
    const mixed = { T1: asked("a"), T2: null, T3: { action: "nuke", option: null, comment: "" }, T4: { text: "x" } };
    expect(parseDrafts(JSON.stringify(mixed))).toEqual({ T1: asked("a") });
  });
});
