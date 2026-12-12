import { describe, expect, it } from "vitest";
import { project } from "../../board/projection.ts";
import { evidence, events, INIT, topic } from "../../board/test-support.ts";
import type { TopicId } from "../../board/model.ts";
import { decideEvidenceAdd } from "../evidence/commands.ts";
import { nextTopicId } from "./commands.ts";

const b = project(
  events(INIT, topic("T1"), topic("T2"), topic("T1.1", { parent_id: "T1" }), topic("T1.3", { parent_id: "T1" }), evidence("T1", "E2", "docs")),
).board!;

describe("nextTopicId", () => {
  it("numbers top-level and child topics after the largest sibling", () => {
    expect(nextTopicId(b, null)).toBe("T3");
    expect(nextTopicId(b, "T1" as TopicId)).toBe("T1.4");
    expect(nextTopicId(b, "T2" as TopicId)).toBe("T2.1");
  });
});

describe("decideEvidenceAdd", () => {
  it("assigns ids after the largest one in the topic", () => {
    const r = decideEvidenceAdd(b, {
      topic: "T1" as TopicId,
      items: [
        { level: "unverified", text: "a" as never, ref: "" },
        { level: "docs", text: "b" as never, ref: "" },
      ],
    });
    expect(r.ok && r.value.map((e) => e.body.event === "evidence_append" && e.body.evidence.id)).toEqual(["E3", "E4"]);
  });
});
