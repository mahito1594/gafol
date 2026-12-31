import { describe, expect, it } from "vitest";
import { project } from "../../../board/projection.ts";
import { events, INIT, option, topic } from "../../../board/test-support.ts";
import type { OptionId, Topic } from "../../shared/api/types.ts";
import {
  addQuestion,
  badgeLabel,
  chooseAction,
  EMPTY_DRAFT,
  editCurrent,
  editQuestion,
  incompleteTopics,
  pickOption,
  queuedCount,
  removeQuestion,
  toResponses,
  typeComment,
  type Draft,
  type TopicDraft,
} from "./model.ts";
import { parseDrafts } from "./persisted.ts";

const board = project(
  events(INIT, topic("T1"), option("T1", "A"), option("T1", "B", true), topic("T2")),
).board!;
const [t1, t2] = board.topics as [Topic, Topic];

const draft = (current: Draft, ...questions: string[]): TopicDraft => ({ current, questions });
const decideA = pickOption(undefined, "A" as OptionId);

describe("draft transitions", () => {
  it("decide preselects the recommended option", () => {
    expect(chooseAction(undefined, "decide", t1)).toEqual({ action: "decide", option: "B", comment: "" });
    expect(chooseAction(undefined, "decide", t2)).toEqual({ action: "decide", option: null, comment: "" });
  });

  it("picking an option without an action means decide, and keeps an existing action", () => {
    expect(pickOption(undefined, "A" as OptionId)).toMatchObject({ action: "decide", option: "A" });
    const investigating = chooseAction(undefined, "investigate", t1);
    expect(pickOption(investigating, "A" as OptionId).action).toBe("investigate");
  });

  it("typing a comment without an action means question", () => {
    expect(typeComment(undefined, "why?").action).toBe("question");
    expect(typeComment(undefined, "   ").action).toBeNull();
    expect(typeComment(chooseAction(undefined, "defer", t1), "later").action).toBe("defer");
  });
});

describe("added questions", () => {
  it("moves the comment out of the input and leaves nothing else queued", () => {
    const one = addQuestion(draft(typeComment(undefined, " why? ")));
    expect(one).toEqual(draft(EMPTY_DRAFT, "why?"));
    const two = addQuestion(editCurrent(one, (d) => typeComment(d, "how?")));
    expect(two).toEqual(draft(EMPTY_DRAFT, "why?", "how?"));
  });

  it("keeps a chosen decision, without the comment", () => {
    expect(addQuestion(draft(typeComment(decideA, "offline too?")))).toEqual(draft(decideA, "offline too?"));
  });

  it("ignores a blank comment", () => {
    const d = draft(typeComment(decideA, "  "));
    expect(addQuestion(d)).toBe(d);
  });

  it("can be edited and removed one by one", () => {
    const d = draft(decideA, "a", "b", "c");
    expect(editQuestion(d, 1, "B").questions).toEqual(["a", "B", "c"]);
    expect(removeQuestion(d, 0)).toEqual(draft(decideA, "b", "c"));
  });
});

describe("toResponses", () => {
  it("emits queued drafts in board order with options only for decide", () => {
    const drafts = {
      T2: draft(typeComment(undefined, " is this needed? ")),
      T1: draft(pickOption(chooseAction(undefined, "investigate", t1), "A" as OptionId)),
      T9: draft(chooseAction(undefined, "defer", t1)),
      T3: draft(EMPTY_DRAFT),
    };
    expect(queuedCount(drafts)).toBe(3);
    expect(toResponses(drafts, board)).toEqual([
      { topic_id: "T1", action: "investigate" },
      { topic_id: "T2", action: "question", comment: "is this needed?" },
    ]);
    expect(toResponses({ T1: draft(chooseAction(undefined, "decide", t1)) }, board)).toEqual([
      { topic_id: "T1", action: "decide", chosen_option: "B" },
    ]);
  });

  it("sends added questions before the edited draft and skips emptied ones", () => {
    const drafts = { T1: draft(decideA, "first", " ", "second"), T2: draft(EMPTY_DRAFT, "only") };
    expect(queuedCount(drafts)).toBe(4);
    expect(toResponses(drafts, board)).toEqual([
      { topic_id: "T1", action: "question", comment: "first" },
      { topic_id: "T1", action: "question", comment: "second" },
      { topic_id: "T1", action: "decide", chosen_option: "A" },
      { topic_id: "T2", action: "question", comment: "only" },
    ]);
  });

  it("flags decide drafts without an option once the topic has options", () => {
    const early = draft(chooseAction(undefined, "decide", t2)); // T2 has no options yet
    expect(incompleteTopics({ T2: early }, board)).toEqual([]);
    const t2WithOptions = { ...t2, options: t1.options };
    expect(incompleteTopics({ T2: early }, { ...board, topics: [t1, t2WithOptions] })).toEqual(["T2"]);
  });

  it("labels badges", () => {
    const question = typeComment(undefined, "x");
    expect(badgeLabel(draft(decideA))).toBe("◆ 決定:A");
    expect(badgeLabel(draft(decideA, "a", "b"))).toBe("◆ 決定:A +質問2");
    expect(badgeLabel(draft(question))).toBe("◆ 質問");
    expect(badgeLabel(draft(question, "a"))).toBe("◆ 質問2");
    expect(badgeLabel(draft(EMPTY_DRAFT, "a"))).toBe("◆ 質問");
    expect(badgeLabel(draft(EMPTY_DRAFT))).toBeNull();
  });
});

describe("parseDrafts", () => {
  it("reads back what the store writes", () => {
    const drafts = { T1: draft(decideA, "a", "b"), T2: draft(EMPTY_DRAFT) };
    expect(parseDrafts(JSON.stringify(drafts))).toEqual(drafts);
  });

  it("converts the earlier format with one draft per topic", () => {
    const text = JSON.stringify({ T1: decideA, T2: { action: "question", option: null, comment: "why?" } });
    expect(parseDrafts(text)).toEqual({
      T1: draft(decideA),
      T2: draft({ action: "question", option: null, comment: "why?" }),
    });
  });

  it("drops what it cannot read and keeps the rest", () => {
    expect(parseDrafts(null)).toEqual({});
    for (const text of ["", "{nope", "null", "3", "[]"]) expect(parseDrafts(text)).toEqual({});
    const mixed = { T1: decideA, T2: null, T3: { action: "nuke", option: null, comment: "" }, T4: { current: decideA } };
    expect(parseDrafts(JSON.stringify(mixed))).toEqual({ T1: draft(decideA) });
  });
});
