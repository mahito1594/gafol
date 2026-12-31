/** HTTP API tests through `app.request()`: no port is bound. */
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { evidence, events, INIT, option, topic } from "../board/test-support.ts";
import { encodeEvents, readLog } from "../store/event-log.ts";
import { sessionPaths } from "../store/paths.ts";
import { createApp } from "./app.ts";
import { createBoardHub, type BoardHub } from "./hub.ts";
import { statusOf } from "./http.ts";

const hubs: BoardHub[] = [];
afterEach(() => hubs.splice(0).forEach((h) => h.stop()));

const setup = (opts: { web?: boolean } = {}) => {
  const root = mkdtempSync(path.join(tmpdir(), "gafol-app-"));
  const paths = sessionPaths(path.join(root, "session"));
  mkdirSync(paths.dir);
  writeFileSync(
    paths.events,
    encodeEvents(
      events(
        INIT,
        topic("T1", { status: "proposed" }),
        option("T1", "A"),
        option("T1", "B", true),
        topic("T2"),
        evidence("T2", "E1", "unverified"),
      ),
    ),
  );
  let webDistDir: string | undefined;
  if (opts.web) {
    webDistDir = path.join(root, "web");
    mkdirSync(path.join(webDistDir, "assets"), { recursive: true });
    writeFileSync(path.join(webDistDir, "index.html"), "<!doctype html><title>gafol</title>");
    writeFileSync(path.join(webDistDir, "assets", "app.js"), "console.log(1)");
  }
  const hub = createBoardHub(paths, { debounceMs: 10, pollMs: 100 });
  hubs.push(hub);
  return { paths, hub, app: createApp({ paths, hub, ...(webDistDir ? { webDistDir } : {}) }) };
};

const post = (app: ReturnType<typeof setup>["app"], url: string, body: unknown) =>
  app.request(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

describe("GET /api/state", () => {
  it("returns board, agent_waiting and gate", async () => {
    const { app } = setup();
    const res = await app.request("/api/state");
    expect(res.status).toBe(200);
    const json = (await res.json()) as any;
    expect(json.board.topics.map((t: any) => t.id)).toEqual(["T1", "T2"]);
    expect(json.agent_waiting).toBe(false);
    expect(json.gate.passable).toBe(false);
  });
});

describe("POST /api/submit", () => {
  it("appends human_submit and returns the updated state", async () => {
    const { app, paths } = setup();
    const res = await post(app, "/api/submit", {
      responses: [
        { topic_id: "T1", action: "decide", chosen_option: "A", comment: "go" },
        { topic_id: "T2", action: "investigate", comment: "" },
      ],
    });
    expect(res.status).toBe(200);
    const json = (await res.json()) as any;
    expect(json.board.topics.map((t: any) => t.status)).toEqual(["decided", "investigating"]);
    const last = readLog(paths).events.at(-1)!;
    expect(last).toMatchObject({ event: "human_submit", actor: "human" });
    expect(last.event === "human_submit" && last.responses[1]).toEqual({ topic_id: "T2", action: "investigate" });
  });

  it("accepts a decision and several questions on the same topic", async () => {
    const { app } = setup();
    const res = await post(app, "/api/submit", {
      responses: [
        { topic_id: "T1", action: "question", comment: "one" },
        { topic_id: "T1", action: "question", comment: "two" },
        { topic_id: "T1", action: "decide", chosen_option: "A" },
      ],
    });
    expect(res.status).toBe(200);
    const [t1] = ((await res.json()) as any).board.topics;
    expect(t1.status).toBe("decided");
    expect(t1.thread.map((e: any) => [e.action, e.comment])).toEqual([
      ["question", "one"],
      ["question", "two"],
      ["decide", undefined],
    ]);
  });

  it.each([
    ["empty responses", { responses: [] }],
    ["unknown topic", { responses: [{ topic_id: "T9", action: "defer" }] }],
    ["unknown option", { responses: [{ topic_id: "T1", action: "decide", chosen_option: "Z" }] }],
    ["missing option", { responses: [{ topic_id: "T1", action: "decide" }] }],
    [
      "two status-setting responses on one topic",
      { responses: [{ topic_id: "T2", action: "defer" }, { topic_id: "T2", action: "investigate" }] },
    ],
    ["bad action", { responses: [{ topic_id: "T1", action: "nuke" }] }],
    ["invalid JSON", "{nope"],
  ])("rejects %s with 400 and writes nothing", async (_name, body) => {
    const { app, paths } = setup();
    const before = readLog(paths).events.length;
    const res = await post(app, "/api/submit", body);
    expect(res.status).toBe(400);
    expect(((await res.json()) as any).error.message).toBeTruthy();
    expect(readLog(paths).events.length).toBe(before);
  });

  it("succeeds after taking over a lock that a crashed writer left moments ago", async () => {
    const { app, paths } = setup();
    mkdirSync(paths.lock);
    const res = await post(app, "/api/submit", { responses: [{ topic_id: "T2", action: "defer" }] });
    expect(res.status).toBe(200);
    expect(readLog(paths).events.at(-1)).toMatchObject({ event: "human_submit" });
  }, 15_000);
});

describe("statusOf", () => {
  it("maps lock failures to 503 so the client may retry", () => {
    expect(statusOf({ kind: "lock_timeout", message: "" })).toBe(503);
    expect(statusOf({ kind: "lock_lost", message: "" })).toBe(503);
  });
});

describe("POST /api/release", () => {
  it("appends wait_release while an agent waits", async () => {
    const { app, paths } = setup();
    writeFileSync(paths.waiter, JSON.stringify({ pid: process.pid, started_at: "now" }));
    expect((await post(app, "/api/release", {})).status).toBe(200);
    expect(readLog(paths).events.at(-1)).toMatchObject({ event: "wait_release", reason: "return_to_chat" });
  });

  it("refuses with 409 once the wait has started delivering, so the release cannot outlive it", async () => {
    const { app, paths } = setup();
    writeFileSync(paths.waiter, JSON.stringify({ pid: process.pid, started_at: "now", delivering: true }));
    const before = readLog(paths).events.length;
    expect((await post(app, "/api/release", {})).status).toBe(409);
    expect(readLog(paths).events.length).toBe(before);
  });

  it("refuses with 409 when no agent waits, so no stale release is queued", async () => {
    const { app, paths } = setup();
    const before = readLog(paths).events.length;
    const res = await post(app, "/api/release", {});
    expect(res.status).toBe(409);
    expect(readLog(paths).events.length).toBe(before);
  });
});

describe("request guard", () => {
  it("rejects cross-site and rebinding requests", async () => {
    const { app, paths } = setup();
    const before = readLog(paths).events.length;
    const plain = await app.request("/api/close", {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: JSON.stringify({ defer_open: true }),
    });
    expect(plain.status).toBe(415);
    const crossOrigin = await app.request("/api/close", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://evil.example" },
      body: JSON.stringify({ defer_open: true }),
    });
    expect(crossOrigin.status).toBe(403);
    expect((await app.request("http://evil.example/api/state")).status).toBe(403);
    expect(readLog(paths).events.length).toBe(before);
    const sameOrigin = await app.request("http://127.0.0.1:5000/api/state");
    expect(sameOrigin.status).toBe(200);
  });

  it("rejects unknown keys in the submit body", async () => {
    const { app } = setup();
    const res = await post(app, "/api/submit", { responses: [{ topic_id: "T2", action: "defer", extra: 1 }] });
    expect(res.status).toBe(400);
  });
});

describe("BoardHub", () => {
  it("keeps the last snapshot when the log is briefly empty", async () => {
    const { paths, hub } = setup();
    hub.start();
    const before = hub.current();
    writeFileSync(paths.events, "");
    await new Promise((r) => setTimeout(r, 300));
    expect(hub.current()).toBe(before);
  });
});

describe("POST /api/close", () => {
  it("returns 409 with the gate, then closes with defer_open", async () => {
    const { app } = setup();
    const blocked = await post(app, "/api/close", {});
    expect(blocked.status).toBe(409);
    const gate = ((await blocked.json()) as any).gate;
    expect(gate.open_topics.map((t: any) => t.topic_id)).toEqual(["T1", "T2"]);
    expect(gate.unverified_evidence).toHaveLength(1);

    const closed = await post(app, "/api/close", { defer_open: true });
    expect(closed.status).toBe(200);
    const json = (await closed.json()) as any;
    expect(json.board.state).toBe("closed");
    expect(json.board.topics.map((t: any) => t.status)).toEqual(["deferred", "deferred"]);

    const after = await post(app, "/api/submit", { responses: [{ topic_id: "T1", action: "defer" }] });
    expect(after.status).toBe(409);
  });
});

describe("GET /api/events (SSE)", () => {
  const readEvent = async (reader: ReadableStreamDefaultReader<Uint8Array>) => {
    const decoder = new TextDecoder();
    let buf = "";
    while (!buf.includes("\n\n")) {
      const { value, done } = await reader.read();
      if (done) throw new Error("stream ended");
      buf += decoder.decode(value);
    }
    const data = buf.split("\n").find((l) => l.startsWith("data: "))!.slice(6);
    return { raw: buf, json: JSON.parse(data) as any };
  };

  it("sends the state on connect and again after an external write", async () => {
    const { app, paths, hub } = setup();
    hub.start();
    const res = await app.request("/api/events");
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const reader = res.body!.getReader();
    const first = await readEvent(reader);
    expect(first.raw.startsWith("event: state\n")).toBe(true);
    expect(first.json.board.topics).toHaveLength(2);

    // Another process (the CLI) appends a topic directly to the log.
    const { commit } = await import("../store/event-log.ts");
    const { decideTopicUpsert } = await import("../features/topic/commands.ts");
    commit(paths, (b) => decideTopicUpsert(b, { title: "New" as never }));
    const second = await readEvent(reader);
    expect(second.json.board.topics.map((t: any) => t.id)).toEqual(["T1", "T2", "T3"]);
    await reader.cancel();
  });
});

describe("static SPA", () => {
  it("serves index.html for unknown paths and 404 for missing assets", async () => {
    const { app } = setup({ web: true });
    const index = await app.request("/");
    expect(await index.text()).toContain("<title>gafol</title>");
    expect((await app.request("/some/route")).status).toBe(200);
    expect((await app.request("/assets/app.js")).status).toBe(200);
    expect((await app.request("/assets/missing.js")).status).toBe(404);
    expect((await app.request("/api/nope")).status).toBe(404);
  });
});
