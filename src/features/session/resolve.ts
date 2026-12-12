/**
 * Which session a command acts on.
 *
 * Order: explicit `--session` > `GAFOL_SESSION` > the single active session of
 * the current repository. Zero or several active sessions is an error that
 * lists the candidates so the caller can pick one.
 */
import type { BoardState, SessionId } from "../../board/model.ts";
import { err, ok, type Result } from "../../shared/result.ts";

export type SessionCandidate = {
  readonly session_id: SessionId;
  readonly title: string;
  readonly state: BoardState["state"];
  readonly created_at: string;
};

export type ResolveError =
  | { readonly kind: "session_not_found"; readonly session_id: string; readonly message: string }
  | {
      readonly kind: "no_active_session" | "ambiguous_session";
      readonly message: string;
      readonly candidates: readonly SessionCandidate[];
    };

export type ResolveInput<S> = {
  /** `--session` flag or the `GAFOL_SESSION` variable, flag first. */
  readonly requested: string | undefined;
  /** Sessions of the current repository. */
  readonly inRepo: readonly S[];
  /** Fallback lookup for an explicit id that belongs to another repository. */
  readonly findAnywhere: (id: string) => S | undefined;
  readonly toCandidate: (s: S) => SessionCandidate;
};

export const resolveSession = <S>(input: ResolveInput<S>): Result<S, ResolveError> => {
  const { requested, inRepo, findAnywhere, toCandidate } = input;
  if (requested !== undefined) {
    const found =
      inRepo.find((s) => toCandidate(s).session_id === requested) ?? findAnywhere(requested);
    return found
      ? ok(found)
      : err({
          kind: "session_not_found",
          session_id: requested,
          message: `session ${requested} was not found`,
        });
  }
  const active = inRepo.filter((s) => toCandidate(s).state === "active");
  if (active.length === 1) return ok(active[0]!);
  const candidates = (active.length === 0 ? inRepo : active).map(toCandidate);
  return active.length === 0
    ? err({
        kind: "no_active_session",
        message: "this repository has no active session; run `gafol init --title <text>` first",
        candidates,
      })
    : err({
        kind: "ambiguous_session",
        message: "several active sessions exist; pass --session <id> or set GAFOL_SESSION",
        candidates,
      });
};
