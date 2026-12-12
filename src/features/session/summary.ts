/** Snapshot of one board as returned by `gafol status` and `GET /api/state`. */
import type { BoardState } from "../../board/model.ts";
import { evaluateGate, type GateResult } from "../closing/gate.ts";

export type BoardSnapshot = {
  readonly board: BoardState;
  readonly agent_waiting: boolean;
  readonly gate: GateResult;
  readonly open_count: number;
  readonly unverified_count: number;
};

export const snapshotOf = (board: BoardState, agentWaiting: boolean): BoardSnapshot => {
  const gate = evaluateGate(board);
  return {
    board,
    agent_waiting: board.state === "active" && agentWaiting,
    gate,
    open_count: gate.open_topics.length,
    unverified_count: gate.unverified_evidence.length,
  };
};
