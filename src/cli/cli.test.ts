/**
 * CLI integration tests. Each test gets its own state directory
 * (GAFOL_STATE_DIR) and a non-git working directory. Most commands run
 * in-process; `gafol wait` runs as a real child process.
 */
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { runCli } from "./router.ts";

const MAIN = path.resolve(import.meta.dirname, "main.ts");

type Run = { code: number; out: string; err: string; json: any };

let env: Record<string, string>;
let cwd: string;

beforeEach(() => {
  const root = mkdtempSync(path.join(tmpdir(), "gafol-cli-"));
  env = { GAFOL_STATE_DIR: path.join(root, "state"), PATH: process.env.PATH ?? "" };
  cwd = mkdtempSync(path.join(root, "work-"));
});

const gafol = async (args: string[], stdin = ""): Promise<Run> => {
  let out = "";
  let err = "";
  const code = await runCli(args, {
    env,
    cwd,
    stdout: (t) => (out += t),
    stderr: (t) => (err += t),
    readStdin: () => stdin,
  });
  let json: unknown = null;
  try {
    json = JSON.parse(out || err);
  } catch {
    json = null;
  }
  return { code, out, err, json };
};

/** Start `gafol wait` as a child process. */
const spawnWait = (args: string[] = []) => {
  const child = spawn(process.execPath, [MAIN, "wait", ...args], { cwd, env });
  let out = "";
  child.stdout.on("data", (d) => (out += d));
  const done = new Promise<{ code: number | null; json: any }>((resolve) =>
    child.on("close", (code) => {
      let json: unknown = null;
      try {
        json = JSON.parse(out);
      } catch {
        json = { unparsable: out };
      }
      resolve({ code, json });
    }),
  );
  return { child, done };
};

const waitUntil = async (cond: () => Promise<boolean>, ms = 5000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await cond()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("condition not met in time");
};

const setupBoard = async () => {
  await gafol(["init", "--title", "Design"]);
  await gafol(["topic", "upsert", "--title", "Scope", "--status", "proposed"]);
  await gafol(["topic", "upsert", "--parent", "T1", "--title", "Child"]);
  writeFileSync(
    path.join(cwd, "options.json"),
    JSON.stringify([
      { id: "A", label: "Inside", gain: "small", lose: "anon", break_cond: "anon req", reversibility: "中" },
      { id: "B", recommended: true, label: "Public", gain: "share", lose: "work", break_cond: "401", reversibility: "中" },
    ]),
  );
  await gafol(["option", "add", "--topic", "T1", "--file", path.join(cwd, "options.json")]);
  await gafol(["evidence", "add", "--topic", "T1", "--level", "unverified", "--text", "not measured"]);
};

describe("help", () => {
  it("documents the workflow and every command", async () => {
    const r = await gafol(["--help"]);
    expect(r.code).toBe(0);
    for (const c of ["init", "status", "list", "topic upsert", "topic status", "option add", "evidence add", "evidence update", "wait", "close", "serve"]) {
      expect(r.out).toContain(`gafol ${c}`);
    }
    const sub = await gafol(["option", "add", "--help"]);
    expect(sub.out).toContain('"break_cond"');
  });

  it("rejects unknown commands and flags as usage errors", async () => {
    expect((await gafol(["nope"])).code).toBe(64);
    await gafol(["init", "--title", "x"]);
    expect((await gafol(["status", "--bogus"])).code).toBe(64);
  });
});

describe("session flow", () => {
  it("init → topics/options/evidence → status", async () => {
    await setupBoard();
    const s = await gafol(["status"]);
    expect(s.code).toBe(0);
    expect(s.json.board.topics.map((t: any) => [t.id, t.parent_id])).toEqual([
      ["T1", null],
      ["T1.1", "T1"],
    ]);
    expect(s.json.board.topics[0].options.map((o: any) => o.id)).toEqual(["A", "B"]);
    expect(s.json).toMatchObject({ open_count: 2, unverified_count: 1, agent_waiting: false });
  });

  it("fails without an active session and lists candidates when ambiguous", async () => {
    expect((await gafol(["status"])).json.error.kind).toBe("no_active_session");
    await gafol(["init", "--title", "one"]);
    await gafol(["init", "--title", "two"]);
    const r = await gafol(["status"]);
    expect(r.code).toBe(1);
    expect(r.json.error.kind).toBe("ambiguous_session");
    expect(r.json.error.candidates).toHaveLength(2);
    const id = r.json.error.candidates.find((c: any) => c.title === "one").session_id;
    expect((await gafol(["status", "--session", id])).json.board.title).toBe("one");
  });

  it("rejects duplicate option ids without touching existing options", async () => {
    await setupBoard();
    const r = await gafol(["option", "add", "--topic", "T1", "--id", "A", "--label", "evil"]);
    expect(r.code).not.toBe(0);
    expect(r.json.error.code).toBe("option_duplicate");
    const s = await gafol(["status"]);
    expect(s.json.board.topics[0].options.map((o: any) => [o.id, o.label])).toEqual([
      ["A", "Inside"],
      ["B", "Public"],
    ]);
  });

  it("accepts multi-line input from stdin and mermaid files", async () => {
    await gafol(["init", "--title", "x"]);
    writeFileSync(path.join(cwd, "d.mmd"), "flowchart LR\n  A --> B\n");
    const r = await gafol(["topic", "upsert", "--file", "-", "--mermaid-file", path.join(cwd, "d.mmd")], JSON.stringify({ title: "T", summary: "line1\nline2" }));
    expect(r.code).toBe(0);
    expect(r.json.topic).toMatchObject({ id: "T1", summary: "line1\nline2", mermaid: "flowchart LR\n  A --> B\n" });
  });

  it("topic status decided requires a valid option", async () => {
    await setupBoard();
    expect((await gafol(["topic", "status", "--topic", "T1", "--status", "decided"])).json.error.code).toBe("option_required");
    const ok = await gafol(["topic", "status", "--topic", "T1", "--status", "decided", "--option", "B", "--reason", "agreed"]);
    expect(ok.json.topic).toMatchObject({ status: "decided", decided_option: "B", decided_reason: "agreed", actor: "agent" });
  });
});

describe("input validation", () => {
  it("rejects a --timeout that setTimeout cannot represent", async () => {
    await gafol(["init", "--title", "x"]);
    expect((await gafol(["wait", "--timeout", "3000000"])).code).toBe(64);
    expect((await gafol(["wait", "--timeout", "Infinity"])).code).toBe(64);
  });

  it("rejects unknown keys in --file input instead of ignoring them", async () => {
    await setupBoard();
    const r = await gafol(["topic", "upsert", "--file", "-"], JSON.stringify({ topic_id: "T1", title: "x" }));
    expect(r.code).toBe(64);
    expect((await gafol(["status"])).json.board.topics).toHaveLength(2);
    const e = await gafol(["evidence", "add", "--topic", "T1", "--file", "-"], JSON.stringify({ evidence_id: "E1", level: "docs", text: "t" }));
    expect(e.code).toBe(64);
  });

  it("refuses to read stdin for both --file and --mermaid-file", async () => {
    await gafol(["init", "--title", "x"]);
    expect((await gafol(["topic", "upsert", "--file", "-", "--mermaid-file", "-"], "{}")).code).toBe(64);
  });
});

describe("serve", () => {
  it("reports a port that cannot be bound as a CLI error", async () => {
    await gafol(["init", "--title", "x"]);
    const { createServer } = await import("node:net");
    const blocker = createServer();
    const port = await new Promise<number>((resolve, reject) => {
      blocker.once("error", reject);
      blocker.listen(0, "127.0.0.1", () => resolve((blocker.address() as { port: number }).port));
    }).catch(() => 1); // where listening is not allowed at all, port 1 also fails to bind
    const r = await gafol(["serve", "--no-open", "--port", String(port)]);
    blocker.close();
    expect(r.code).toBe(1);
    expect(r.err).toContain('"kind": "listen_error"');
  });
});

describe("close", () => {
  it("is blocked by the gate (exit 2), passes after settling, and --defer-open defers the rest", async () => {
    await setupBoard();
    const blocked = await gafol(["close"]);
    expect(blocked.code).toBe(2);
    expect(blocked.json.closed).toBe(false);
    expect(blocked.json.open_topics.map((t: any) => t.topic_id)).toEqual(["T1", "T1.1"]);
    expect(blocked.json.unverified_evidence.map((e: any) => e.evidence_id)).toEqual(["E1"]);

    await gafol(["evidence", "update", "--topic", "T1", "--id", "E1", "--level", "primary"]);
    expect((await gafol(["close"])).json.unverified_evidence).toEqual([]);

    const closed = await gafol(["close", "--defer-open"]);
    expect(closed.code).toBe(0);
    expect(closed.json).toEqual({ closed: true, deferred_ids: ["T1", "T1.1"] });
  });
});

describe("list --unresolved", () => {
  it("shows deferred topics of past sessions; new sessions start empty", async () => {
    await setupBoard();
    const first = (await gafol(["status"])).json.board.session_id;
    await gafol(["close", "--defer-open"]);
    await gafol(["init", "--title", "another"]);
    const list = await gafol(["list", "--unresolved"]);
    expect(list.json.topics.map((r: any) => [r.session.session_id, r.topic.id, r.topic.status])).toEqual([
      [first, "T1", "deferred"],
      [first, "T1.1", "deferred"],
    ]);
    expect((await gafol(["status"])).json.board.topics).toEqual([]);
    expect((await gafol(["list"])).json.sessions).toHaveLength(2);
  });
});

describe("wait", () => {
  it("returns a submission written by another process, and shows as waiting meanwhile", async () => {
    await setupBoard();
    const w = spawnWait(["--timeout", "20"]);
    await waitUntil(async () => (await gafol(["status"])).json.agent_waiting === true);
    // Simulate the Web UI by appending a human_submit through the server route module.
    const { createApp } = await import("../server/app.ts");
    const { createBoardHub } = await import("../server/hub.ts");
    const { readLog } = await import("../store/event-log.ts");
    const s = await gafol(["status"]);
    const { sessionPaths } = await import("../store/paths.ts");
    const paths = sessionPaths(path.join(env.GAFOL_STATE_DIR!, s.json.board.repo_slug, s.json.board.session_id));
    const app = createApp({ paths, hub: createBoardHub(paths) });
    const res = await app.request("/api/submit", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        responses: [
          { topic_id: "T1.1", action: "investigate", comment: "measure first" },
          { topic_id: "T1", action: "decide", chosen_option: "A" },
        ],
      }),
    });
    expect(res.status).toBe(200);
    const result = await w.done;
    expect(result.code).toBe(0);
    expect(result.json.status).toBe("event");
    expect(result.json.events).toHaveLength(1);
    expect(result.json.events[0].responses).toHaveLength(2);
    expect(readLog(paths).events.at(-1)?.event).toBe("human_submit");
    expect((await gafol(["status"])).json.agent_waiting).toBe(false);
  }, 20_000);

  it("delivers an event to only one of two concurrent waits", async () => {
    await setupBoard();
    const s = await gafol(["status"]);
    const { sessionPaths } = await import("../store/paths.ts");
    const { commit } = await import("../store/event-log.ts");
    const { decideSubmit } = await import("../features/review/commands.ts");
    const paths = sessionPaths(path.join(env.GAFOL_STATE_DIR!, s.json.board.repo_slug, s.json.board.session_id));
    const w1 = spawnWait(["--timeout", "3"]);
    const w2 = spawnWait(["--timeout", "3"]);
    await waitUntil(async () => (await gafol(["status"])).json.agent_waiting === true);
    await new Promise((r) => setTimeout(r, 300));
    commit(paths, () => decideSubmit([{ topic_id: "T1" as never, action: "defer" }]));
    const results = await Promise.all([w1.done, w2.done]);
    expect(results.map((r) => r.code).sort()).toEqual([0, 124]);
  }, 20_000);

  it("delivers events that arrived while nobody waited, exactly once; times out with 124", async () => {
    await setupBoard();
    const s = await gafol(["status"]);
    const { sessionPaths } = await import("../store/paths.ts");
    const { commit } = await import("../store/event-log.ts");
    const { decideRelease } = await import("../features/review/commands.ts");
    const paths = sessionPaths(path.join(env.GAFOL_STATE_DIR!, s.json.board.repo_slug, s.json.board.session_id));
    commit(paths, () => decideRelease(true));
    commit(paths, () => decideRelease(true));
    const first = await spawnWait(["--timeout", "5"]).done;
    expect(first.code).toBe(0);
    expect(first.json.events.map((e: any) => e.event)).toEqual(["wait_release", "wait_release"]);
    const second = await spawnWait(["--timeout", "0.5"]).done;
    expect(second.code).toBe(124);
    expect(second.json).toEqual({ status: "timeout" });
  }, 20_000);
});
