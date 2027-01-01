/**
 * Wire types of the local server API. They are the server's own types
 * (imported type-only), so the SPA and the server cannot drift apart.
 */
export type { BoardSnapshot } from "../../../features/session/summary.ts";
export type { GateResult } from "../../../features/closing/gate.ts";
export type { SubmittedResponse } from "../../../board/events.ts";
export type {
  AgentReplyEntry,
  BoardState,
  EvidenceItem,
  EvidenceLevel,
  HumanAction,
  HumanActionEntry,
  OptionId,
  OptionItem,
  ThreadEntry,
  Topic,
  TopicId,
  TopicStatus,
} from "../../../board/model.ts";
