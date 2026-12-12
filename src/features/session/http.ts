/** `GET /api/state` and the live stream `GET /api/events` (SSE). */
import { streamSSE } from "hono/streaming";
import type { RouteModule } from "../../server/http.ts";
import type { BoardSnapshot } from "./summary.ts";

export const sessionRoutes: RouteModule = (app, { hub }) => {
  app.get("/api/state", (c) => c.json(hub.current()));

  app.get("/api/events", (c) =>
    streamSSE(c, async (stream) => {
      const send = (s: BoardSnapshot) =>
        stream.writeSSE({ event: "state", data: JSON.stringify(s), id: String(s.board.last_seq) });
      // Register the abort handler before the first await: listeners added
      // after the client disconnected are never called.
      const closed = new Promise<void>((resolve) => stream.onAbort(resolve));
      const unsubscribe = hub.subscribe((s) => void send(s));
      try {
        await send(hub.current());
        if (!stream.aborted) await closed;
      } finally {
        unsubscribe();
      }
    }),
  );
};
