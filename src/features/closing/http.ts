/** `POST /api/close`: the Web UI side of the closing gate. */
import * as v from "valibot";
import { errorJson, parseBody, type RouteModule } from "../../server/http.ts";
import { err, ok } from "../../shared/result.ts";
import { commit } from "../../store/event-log.ts";
import { decideClose } from "./gate.ts";

const CloseRequestSchema = v.object({ defer_open: v.optional(v.boolean(), false) });

export const closingRoutes: RouteModule = (app, { paths, hub }) => {
  app.post("/api/close", async (c) => {
    const body = await parseBody(c, CloseRequestSchema);
    if (!body.ok) return errorJson(c, body.error);
    const r = commit(paths, (board) => {
      if (!board) return ok([]);
      const d = decideClose(board, { deferOpen: body.value.defer_open, actor: "human" });
      return d.kind === "blocked"
        ? err({ kind: "gate_blocked" as const, message: "closing gate blocked", gate: d.gate })
        : ok([d.event]);
    });
    if (!r.ok) {
      const e = r.error;
      return e.kind === "gate_blocked"
        ? c.json({ error: { kind: e.kind, message: e.message }, gate: e.gate }, 409)
        : errorJson(c, e);
    }
    return c.json(hub.refresh());
  });
};
