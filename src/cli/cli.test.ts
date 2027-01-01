/**
 * CLI integration tests. Each test gets its own state directory
 * (GAFOL_STATE_DIR) and a non-git working directory. Most commands run
 * in-process; `gafol wait` runs as a real child process.
 */
import { spawn } from "node:child_process";
import { mkdtempSync, statSync, writeFileSync } from "node:fs";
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

const gafol = async (
  args: string[],
  stdin = "",
  opts: { failStdout?: boolean } = {},
): Promise<Run> => {
  let out = "";
  let err = "";
  const code = await runCli(args, {
    env,
    cwd,
    stdout: async (t) => {
      if (opts.failStdout) throw new Error("EPIPE: the reader went away");
      out += t;
    },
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
  let err = "";
  child.stdout.on("data", (d) => (out += d));
  child.stderr.on("data", (d) => (err += d));
  const done = new Promise<{ code: number | null; json: any }>((resolve) =>
    child.on("close", (code) => {
      let json: unknown = null;
      try {
        json = JSON.parse(out || err);
      } catch {
        json = { unparsable: out || err };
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

/** Paths of the single session in the test's state directory. */
const sessionPathsOf = async () => {
  const s = await gafol(["status"]);
  const { sessionPaths } = await import("../store/paths.ts");
  return sessionPaths(path.join(env.GAFOL_STATE_DIR!, s.json.board.repo_slug, s.json.board.session_id));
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
    for (const c of ["init", "status", "list", "topic upsert", "topic status", "topic reply", "option add", "evidence add", "evidence update", "wait", "close", "serve"]) {
      expect(r.out).toContain(`gafol ${c}`);
    }
    const sub = await gafol(["option", "add", "--help"]);
    expect(sub.out).toContain('"break_cond"');
  });

  it("tells the agent to answer with replies, also on decided topics, and shows the thread format", async () => {
    for (const command of [["wait"], ["topic", "reply"]]) {
      const { out } = await gafol([...command, "--help"]);
      const text = out.replace(/\s+/g, " ");
      expect(text).toContain("Do not overwrite the topic's summary");
      expect(text).toMatch(/question can (come|arrive) together with a deci(de|sion)/);
    }
    const status = (await gafol(["status", "--help"])).out;
    expect(status).toContain('"thread"');
    expect(status).toContain('"agent_reply"');
    expect(status).not.toContain('"responses"');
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

  it("refuses decided from the agent and leaves the board unchanged", async () => {
    await setupBoard();
    const before = (await gafol(["status"])).json.board;
    const r = await gafol(["topic", "status", "--topic", "T1", "--status", "decided", "--option", "B", "--reason", "agreed"]);
    expect(r.code).toBe(1);
    expect(r.json.error.code).toBe("human_only_status");
    expect(r.json.error.message).toContain("proposed");
    expect((await gafol(["status"])).json.board).toEqual(before);
  });

  it("keeps a human decision's status, and lets the agent defer undecided topics and close", async () => {
    await setupBoard();
    const paths = await sessionPathsOf();
    const { commit } = await import("../store/event-log.ts");
    const { decideSubmit } = await import("../features/review/commands.ts");
    commit(paths, () => decideSubmit([{ topic_id: "T1" as never, action: "decide", chosen_option: "A" as never }]));

    const locked = await gafol(["topic", "status", "--topic", "T1", "--status", "proposed"]);
    expect([locked.code, locked.json.error.code]).toEqual([1, "human_decision_locked"]);
    const lockedUpsert = await gafol(["topic", "upsert", "--id", "T1", "--status", "rejected"]);
    expect([lockedUpsert.code, lockedUpsert.json.error.code]).toEqual([1, "human_decision_locked"]);
    const edited = await gafol(["topic", "upsert", "--id", "T1", "--summary", "clarified"]);
    expect(edited.json.topic).toMatchObject({ status: "decided", decided_option: "A", actor: "human", summary: "clarified" });

    const deferred = await gafol(["topic", "status", "--topic", "T1.1", "--status", "deferred"]);
    expect(deferred.json.topic).toMatchObject({ status: "deferred", actor: "agent" });
    const reopen = await gafol(["topic", "status", "--topic", "T1.1", "--status", "open"]);
    expect([reopen.code, reopen.json.error.code]).toEqual([1, "agent_status_not_allowed"]);

    await gafol(["topic", "upsert", "--title", "Another"]);
    const closed = await gafol(["close", "--defer-open"]);
    expect(closed.json).toEqual({ closed: true, deferred_ids: ["T2"] });
  });
});

describe("recommendation", () => {
  const recommended = async () => (await gafol(["status"])).json.board.topics[0].recommended_option;

  it("moves between registered options, to a new option, and away", async () => {
    await setupBoard();
    expect(await recommended()).toBe("B");
    const moved = await gafol(["topic", "upsert", "--id", "T1", "--recommended", "A"]);
    expect(moved.json.topic).toMatchObject({ recommended_option: "A", status: "proposed" });
    const added = await gafol(["option", "add", "--topic", "T1", "--id", "D", "--label", "New", "--recommended"]);
    expect(added.json.recommended_option).toBe("D");
    await gafol(["topic", "upsert", "--id", "T1", "--clear-recommended"]);
    expect(await recommended()).toBeNull();
    await gafol(["topic", "upsert", "--file", "-"], JSON.stringify({ id: "T1", recommended: "B" }));
    expect(await recommended()).toBe("B");
    await gafol(["topic", "upsert", "--file", "-"], JSON.stringify({ id: "T1", recommended: null }));
    expect(await recommended()).toBeNull();
  });

  it("appends nothing when the recommendation is invalid", async () => {
    await setupBoard();
    const { readFileSync } = await import("node:fs");
    const { events: log } = await sessionPathsOf();
    const before = readFileSync(log, "utf8");

    const unknown = await gafol(["topic", "upsert", "--id", "T1", "--title", "x", "--recommended", "Z"]);
    expect([unknown.code, unknown.json.error.code]).toEqual([1, "option_not_found"]);
    const both = await gafol(["topic", "upsert", "--id", "T1", "--recommended", "A", "--clear-recommended"]);
    expect([both.code, both.json.error.kind]).toEqual([64, "usage_error"]);
    const row = { label: "x", gain: "", lose: "", break_cond: "", reversibility: "", recommended: true };
    const rows = [{ ...row, id: "C" }, { ...row, id: "D" }];
    for (const file of [rows, { options: rows }]) {
      const two = await gafol(["option", "add", "--topic", "T1", "--file", "-"], JSON.stringify(file));
      expect(two.code).toBe(64);
      expect(two.json.error.message).toContain("only one option can be recommended");
    }

    expect(readFileSync(log, "utf8")).toBe(before);
  });
});

describe("topic reply", () => {
  const threads = async () =>
    (await gafol(["status"])).json.board.topics.map((t: any) => [t.id, t.thread.map((e: any) => e.body)]);

  it("posts one reply from flags, with a diagram, and keeps the summary", async () => {
    await setupBoard();
    await gafol(["topic", "upsert", "--id", "T1", "--summary", "the question"]);
    const r = await gafol(["topic", "reply", "--topic", "T1", "--body", "answer", "--mermaid-file", "-"], "flowchart LR\n  A --> B\n");
    expect(r.code).toBe(0);
    expect(r.json).toEqual({
      replies: [{ seq: expect.any(Number), topic_id: "T1", body: "answer", mermaid: "flowchart LR\n  A --> B\n" }],
    });
    const t1 = (await gafol(["status"])).json.board.topics[0];
    expect(t1).toMatchObject({ summary: "the question", status: "proposed", mermaid: null });
    expect(t1.thread).toEqual([
      expect.objectContaining({ kind: "agent_reply", actor: "agent", body: "answer", mermaid: "flowchart LR\n  A --> B\n" }),
    ]);
  });

  it("posts replies to several topics from --file, one event each", async () => {
    await setupBoard();
    const items = [
      { topic: "T1", body: "one" },
      { topic: "T1.1", body: "two", mermaid: "flowchart LR" },
      { topic: "T1", body: "three" },
    ];
    const r = await gafol(["topic", "reply", "--file", "-"], JSON.stringify(items));
    expect(r.code).toBe(0);
    const [first, ...rest] = r.json.replies.map((x: any) => x.seq);
    expect(rest).toEqual([first + 1, first + 2]);
    expect(await threads()).toEqual([
      ["T1", ["one", "three"]],
      ["T1.1", ["two"]],
    ]);
    expect((await gafol(["topic", "reply", "--file", "-"], JSON.stringify({ topic: "T1", body: "four" }))).code).toBe(0);
  });

  it("posts nothing when one of the replies cannot be posted", async () => {
    await setupBoard();
    const { readFileSync } = await import("node:fs");
    const { events: log } = await sessionPathsOf();
    const before = readFileSync(log, "utf8");
    const file = (...items: unknown[]) => gafol(["topic", "reply", "--file", "-"], JSON.stringify(items));

    const unknown = await file({ topic: "T1", body: "ok" }, { topic: "T9", body: "lost" });
    expect([unknown.code, unknown.json.error.code]).toEqual([1, "topic_not_found"]);
    const blank = await file({ topic: "T1", body: "ok" }, { topic: "T1.1", body: "  " });
    expect([blank.code, blank.json.error.kind]).toEqual([64, "usage_error"]);
    expect(blank.json.error.message).toContain("1.body: must not be empty");
    expect((await file()).code).toBe(64);
    expect((await file({ topic_id: "T1", body: "wrong key" })).code).toBe(64);
    expect((await gafol(["topic", "reply", "--topic", "T1", "--body", ""])).code).toBe(64);
    expect((await gafol(["topic", "reply", "--topic", "T1"])).code).toBe(64);
    expect((await gafol(["topic", "reply", "--topic", "T1", "--body", "x", "--file", "-"], "[]")).code).toBe(64);

    expect(readFileSync(log, "utf8")).toBe(before);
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
    expect(list.json.topics.map((r: any) => [r.session.session_id, r.topic.id, r.topic.status, r.topic.reason])).toEqual([
      [first, "T1", "deferred", "undecided"],
      [first, "T1.1", "deferred", "undecided"],
    ]);
    expect(list.json.topics[0].topic.unverified_evidence).toEqual([{ id: "E1", text: "not measured", ref: "" }]);
    expect(list.json.topics[1].topic.unverified_evidence).toEqual([]);
    expect((await gafol(["status"])).json.board.topics).toEqual([]);
    expect((await gafol(["list"])).json.sessions).toHaveLength(2);
  });

  it("lists settled topics that kept unverified evidence after close, but not rejected ones", async () => {
    await setupBoard();
    const paths = await sessionPathsOf();
    await gafol(["topic", "upsert", "--title", "Dropped"]);
    await gafol(["evidence", "add", "--topic", "T2", "--level", "unverified", "--text", "irrelevant now"]);
    await gafol(["topic", "status", "--topic", "T2", "--status", "rejected"]);
    const { commit } = await import("../store/event-log.ts");
    const { decideSubmit } = await import("../features/review/commands.ts");
    commit(paths, () => decideSubmit([{ topic_id: "T1" as never, action: "decide", chosen_option: "B" as never }]));

    const closed = await gafol(["close", "--defer-open"]);
    expect(closed.json).toEqual({ closed: true, deferred_ids: ["T1.1"] });
    const list = await gafol(["list", "--unresolved"]);
    expect(list.json.topics.map((r: any) => [r.topic.id, r.topic.status, r.topic.reason, r.topic.unverified_evidence])).toEqual([
      ["T1", "decided", "unverified_evidence", [{ id: "E1", text: "not measured", ref: "" }]],
      ["T1.1", "deferred", "undecided", []],
    ]);
    expect((await gafol(["list"])).json.sessions[0]).toMatchObject({ topic_count: 3, unresolved_count: 2 });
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

  it("refuses a second wait on the same session, naming the running one; the first keeps waiting", async () => {
    await setupBoard();
    const paths = await sessionPathsOf();
    const w1 = spawnWait(["--timeout", "10"]);
    await waitUntil(async () => (await gafol(["status"])).json.agent_waiting === true);
    const w2 = await spawnWait(["--timeout", "10"]).done;
    expect(w2.code).toBe(1);
    expect(w2.json.error).toMatchObject({ kind: "already_waiting", pid: w1.child.pid, timeout_at: expect.any(String) });
    expect(w2.json.error.message).toContain(`kill ${w1.child.pid}`);
    expect((await gafol(["status"])).json.agent_waiting).toBe(true);
    const { commit } = await import("../store/event-log.ts");
    const { decideSubmit } = await import("../features/review/commands.ts");
    commit(paths, () => decideSubmit([{ topic_id: "T1" as never, action: "defer" }]));
    const first = await w1.done;
    expect(first.code).toBe(0);
    expect(first.json.events.map((e: any) => e.event)).toEqual(["human_submit"]);
  }, 20_000);

  it("is not blocked by a waiter file whose process has exited", async () => {
    await setupBoard();
    const paths = await sessionPathsOf();
    const dead = spawn(process.execPath, ["-e", ""]);
    await new Promise((r) => dead.on("close", r));
    writeFileSync(paths.waiter, JSON.stringify({ pid: dead.pid, started_at: "2026-12-12T00:00:00Z" }));
    const w = await spawnWait(["--timeout", "0.5"]).done;
    expect(w.code).toBe(124);
  }, 20_000);

  it("delivers again when writing the output failed, and only once after it succeeded", async () => {
    await setupBoard();
    const paths = await sessionPathsOf();
    const { commit } = await import("../store/event-log.ts");
    const { decideRelease } = await import("../features/review/commands.ts");
    const released = commit(paths, () => decideRelease(true));
    const seq = released.ok ? released.value.appended[0]!.seq : -1;
    const failed = await gafol(["wait", "--timeout", "5"], "", { failStdout: true });
    expect(failed.code).toBe(1);
    const again = await gafol(["wait", "--timeout", "5"]);
    expect(again.code).toBe(0);
    expect(again.json.events.map((e: any) => e.seq)).toEqual([seq]);
    const third = await gafol(["wait", "--timeout", "0.3"]);
    expect(third.code).toBe(124);
  }, 20_000);

  it("reports a corrupt cursor instead of delivering everything again", async () => {
    await setupBoard();
    const paths = await sessionPathsOf();
    writeFileSync(paths.cursor, "{not json");
    const r = await gafol(["wait", "--timeout", "1"]);
    expect(r.code).toBe(1);
    expect(r.json.error).toMatchObject({ kind: "cursor_corrupt", path: paths.cursor });
    expect(r.json.error.message).toContain("Delete the file");
  });

  it("creates no lock while idle, so it does not wake itself up", async () => {
    await setupBoard();
    const paths = await sessionPathsOf();
    const w = spawnWait(["--timeout", "5"]);
    await waitUntil(async () => (await gafol(["status"])).json.agent_waiting === true);
    // Creating or removing .lock changes the directory's mtime; nothing else
    // in the directory changes while nobody acts. (fs.watch would be more
    // direct but fails with EMFILE inside some sandboxes.)
    const mtime = () => statSync(paths.dir, { bigint: true }).mtimeNs;
    const before = mtime();
    await new Promise((r) => setTimeout(r, 1000));
    expect(mtime()).toBe(before);
    w.child.kill("SIGTERM");
    await w.done;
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
