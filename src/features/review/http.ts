/** `POST /api/submit` and `POST /api/release`. */
import * as v from "valibot";
import type { RouteModule } from "../../server/http.ts";
import { errorJson, parseBody } from "../../server/http.ts";
import { commit } from "../../store/event-log.ts";
import { agentWaiting } from "../waiting/files.ts";
import { decideRelease, decideSubmit, SubmitRequestSchema } from "./commands.ts";

export const reviewRoutes: RouteModule = (app, { paths, hub }) => {
  app.post("/api/submit", async (c) => {
    const body = await parseBody(c, SubmitRequestSchema);
    if (!body.ok) return errorJson(c, body.error);
    const r = commit(paths, () => decideSubmit(body.value.responses));
    if (!r.ok) return errorJson(c, r.error);
    return c.json(hub.refresh());
  });

  app.post("/api/release", async (c) => {
    const body = await parseBody(c, v.object({}));
    if (!body.ok) return errorJson(c, body.error);
    // Checked under the log lock, the same lock `gafol wait` holds when it
    // starts delivering, so a release can never land after a wait finished.
    const r = commit(paths, () => decideRelease(agentWaiting(paths)));
    if (!r.ok) return errorJson(c, r.error);
    return c.json(hub.refresh());
  });
};
