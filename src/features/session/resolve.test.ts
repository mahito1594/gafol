import { describe, expect, it } from "vitest";
import { resolveSession, type SessionCandidate } from "./resolve.ts";

const s = (id: string, state: "active" | "closed"): SessionCandidate =>
  ({ session_id: id, title: id, state, created_at: "" }) as SessionCandidate;

const resolve = (requested: string | undefined, inRepo: SessionCandidate[], elsewhere: SessionCandidate[] = []) =>
  resolveSession({
    requested,
    inRepo,
    findAnywhere: (id) => elsewhere.find((x) => x.session_id === id),
    toCandidate: (x) => x,
  });

describe("resolveSession", () => {
  it("auto-selects the single active session", () => {
    const r = resolve(undefined, [s("a", "closed"), s("b", "active")]);
    expect(r.ok && r.value.session_id).toBe("b");
  });

  it("fails with candidates when there are zero or several active sessions", () => {
    const none = resolve(undefined, [s("a", "closed")]);
    expect(!none.ok && none.error).toMatchObject({ kind: "no_active_session", candidates: [{ session_id: "a" }] });
    const many = resolve(undefined, [s("a", "active"), s("b", "active")]);
    expect(!many.ok && many.error.kind).toBe("ambiguous_session");
  });

  it("honours an explicit id, also from another repository", () => {
    const r = resolve("a", [s("a", "closed"), s("b", "active")]);
    expect(r.ok && r.value.session_id).toBe("a");
    const other = resolve("x", [], [s("x", "active")]);
    expect(other.ok && other.value.session_id).toBe("x");
    const missing = resolve("zzz", []);
    expect(!missing.ok && missing.error.kind).toBe("session_not_found");
  });
});
