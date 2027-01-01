/** Whose turn a topic is, derived from its status and thread. */
import type { Topic } from "../../shared/api/types.ts";

export const TURNS = ["you", "agent", "deferred", "done"] as const;
export type Turn = (typeof TURNS)[number];

export const TURN_LABELS: Record<Turn, string> = {
  you: "あなたの番",
  agent: "エージェントの番",
  deferred: "保留",
  done: "完了",
};

/** For the tabs, which share one line on a phone. */
export const TURN_SHORT_LABELS: Record<Turn, string> = { ...TURN_LABELS, agent: "エージェント" };

const lastReplySeq = (t: Topic): number => t.thread.findLast((e) => e.kind === "agent_reply")?.seq ?? 0;

/** What the human asked for since the agent's last reply. */
const unanswered = (t: Topic, actions: readonly ("question" | "investigate")[]): boolean => {
  const replied = lastReplySeq(t);
  return t.thread.some((e) => e.kind === "human_action" && e.seq > replied && actions.some((a) => a === e.action));
};

/** True if a question of the human has no reply after it, whatever the status. */
export const awaitsAnswer = (t: Topic): boolean => unanswered(t, ["question"]);

export const turnOf = (t: Topic): Turn => {
  switch (t.status) {
    case "proposed":
      return "you";
    case "open":
      return unanswered(t, ["question", "investigate"]) ? "agent" : "you";
    case "investigating":
      // The agent may start investigating unasked; it reports with a reply.
      return unanswered(t, ["question", "investigate"]) || lastReplySeq(t) < t.status_seq ? "agent" : "you";
    case "deferred":
      return "deferred";
    case "decided":
    case "resolved":
    case "rejected":
      return "done";
  }
};
