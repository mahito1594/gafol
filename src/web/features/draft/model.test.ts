import { describe, expect, it } from "vitest";
import { project } from "../../../board/projection.ts";
import { events, INIT, option, topic } from "../../../board/test-support.ts";
import type { OptionId, Topic } from "../../shared/api/types.ts";
import { badgeLabel, chooseAction, incompleteTopics, pickOption, queuedCount, toResponses, typeComment } from "./model.ts";

const board = project(
  events(INIT, topic("T1"), option("T1", "A"), option("T1", "B", true), topic("T2")),
).board!;
const [t1, t2] = board.topics as [Topic, Topic];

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

describe("toResponses", () => {
  it("emits queued drafts in board order with options only for decide", () => {
    const drafts = {
      T2: typeComment(undefined, " is this needed? "),
      T1: pickOption(chooseAction(undefined, "investigate", t1), "A" as OptionId),
      T9: chooseAction(undefined, "defer", t1),
      T3: { action: null, option: null, comment: "" },
    };
    expect(queuedCount(drafts)).toBe(3);
    expect(toResponses(drafts, board)).toEqual([
      { topic_id: "T1", action: "investigate" },
      { topic_id: "T2", action: "question", comment: "is this needed?" },
    ]);
    expect(toResponses({ T1: chooseAction(undefined, "decide", t1) }, board)).toEqual([
      { topic_id: "T1", action: "decide", chosen_option: "B" },
    ]);
  });

  it("flags decide drafts without an option once the topic has options", () => {
    const early = chooseAction(undefined, "decide", t2); // T2 has no options yet
    expect(incompleteTopics({ T2: early }, board)).toEqual([]);
    const t2WithOptions = { ...t2, options: t1.options };
    expect(incompleteTopics({ T2: early }, { ...board, topics: [t1, t2WithOptions] })).toEqual(["T2"]);
  });

  it("labels badges", () => {
    expect(badgeLabel({ action: "decide", option: "A" as OptionId, comment: "" })).toBe("◆ 決定:A");
    expect(badgeLabel({ action: "question", option: null, comment: "x" })).toBe("◆ 質問");
  });
});
