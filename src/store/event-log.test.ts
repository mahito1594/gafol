import { spawn } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmdirSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { events, INIT, newEvents, option, topic } from "../board/test-support.ts";
import { ok } from "../shared/result.ts";
import { commit, decodeLog, encodeEvents, readLog } from "./event-log.ts";
import { sessionPaths } from "./paths.ts";

const tempSession = () => sessionPaths(mkdtempSync(path.join(tmpdir(), "gafol-log-")));

describe("decodeLog", () => {
  it("ignores an unfinished last line and reports malformed lines", () => {
    const good = encodeEvents(events(INIT, topic("T1")));
    const decoded = decodeLog(`${good}not json\n{"seq":3,"event":"topic_upsert"`);
    expect(decoded.events.map((e) => e.seq)).toEqual([1, 2]);
    expect(decoded.malformed).toHaveLength(1);
    expect(decoded.malformed[0]!.line).toBe(3);
    expect(decoded.max_seq).toBe(2);
  });
});

describe("commit", () => {
  it("stamps consecutive seq numbers and appends", () => {
    const paths = tempSession();
    expect(commit(paths, () => ok(newEvents(INIT))).ok).toBe(true);
    const r = commit(paths, () => ok(newEvents(topic("T1"), topic("T2"))));
    expect(r.ok && r.value.appended.map((e) => e.seq)).toEqual([2, 3]);
    expect(readLog(paths).projection.board?.topics.map((t) => t.id)).toEqual(["T1", "T2"]);
  });

  it("writes nothing when any new event is rejected", () => {
    const paths = tempSession();
    writeFileSync(paths.events, encodeEvents(events(INIT, topic("T1"), option("T1", "A"))));
    const before = readFileSync(paths.events, "utf8");
    const r = commit(paths, () => ok(newEvents(option("T1", "B"), option("T1", "A"))));
    expect(!r.ok && r.error).toMatchObject({ code: "option_duplicate" });
    expect(readFileSync(paths.events, "utf8")).toBe(before);
  });

  it("keeps a complete last line that lost its newline, and appends after it", () => {
    const paths = tempSession();
    writeFileSync(paths.events, encodeEvents(events(INIT, topic("T1"))).replace(/\n$/, ""));
    const r = commit(paths, () => ok(newEvents(topic("T2"))));
    expect(r.ok && r.value.appended.map((e) => e.seq)).toEqual([3]);
    const log = readLog(paths);
    expect(log.malformed).toEqual([]);
    expect(log.projection.board?.topics.map((t) => t.id)).toEqual(["T1", "T2"]);
  });

  it("terminates an unfinished last line before appending", () => {
    const paths = tempSession();
    writeFileSync(paths.events, encodeEvents(events(INIT)) + '{"seq":2,"ev');
    expect(commit(paths, () => ok(newEvents(topic("T1")))).ok).toBe(true);
    const log = readLog(paths);
    expect(log.projection.board?.topics.map((t) => t.id)).toEqual(["T1"]);
    expect(log.malformed).toHaveLength(1);
  });

  it("takes over a stale lock left by a crashed writer", () => {
    const paths = tempSession();
    writeFileSync(paths.events, encodeEvents(events(INIT)));
    mkdirSync(paths.lock);
    const old = new Date(Date.now() - 60_000);
    utimesSync(paths.lock, old, old);
    expect(commit(paths, () => ok(newEvents(topic("T1")))).ok).toBe(true);
  });

  it("takes over a lock left by a crash moments ago, within one wait", () => {
    const paths = tempSession();
    writeFileSync(paths.events, encodeEvents(events(INIT)));
    mkdirSync(paths.lock);
    const r = commit(paths, () => ok(newEvents(topic("T1"))), undefined, { staleMs: 200, timeoutMs: 2_000 });
    expect(r.ok).toBe(true);
  });

  it("fails with lock_timeout instead of throwing when the lock stays busy", () => {
    const paths = tempSession();
    writeFileSync(paths.events, encodeEvents(events(INIT)));
    mkdirSync(paths.lock);
    const r = commit(paths, () => ok(newEvents(topic("T1"))), undefined, { staleMs: 60_000, timeoutMs: 100 });
    expect(r).toMatchObject({ ok: false, error: { kind: "lock_timeout" } });
  });

  it("writes nothing and keeps the new holder's lock when its lock was taken over", () => {
    const paths = tempSession();
    writeFileSync(paths.events, encodeEvents(events(INIT)));
    const before = readFileSync(paths.events, "utf8");
    const r = commit(paths, () => {
      // Simulate a takeover while this writer was suspended past the stale threshold.
      rmdirSync(paths.lock);
      mkdirSync(paths.lock);
      return ok(newEvents(topic("T1")));
    });
    expect(r).toMatchObject({ ok: false, error: { kind: "lock_lost" } });
    expect(readFileSync(paths.events, "utf8")).toBe(before);
    expect(existsSync(paths.lock)).toBe(true);
  });

  it("numbers events from concurrent processes without gaps or duplicates", async () => {
    const paths = tempSession();
    writeFileSync(paths.events, encodeEvents(events(INIT)));
    const WORKERS = 8;
    const EACH = 20;
    const worker = path.resolve(import.meta.dirname, "commit-worker.test-fixture.ts");
    const codes = await Promise.all(
      Array.from({ length: WORKERS }, (_, w) =>
        new Promise<number | null>((resolve) =>
          spawn(process.execPath, [worker, paths.dir, String(w + 1), String(EACH)], { stdio: "inherit" }).on(
            "close",
            resolve,
          ),
        ),
      ),
    );
    expect(codes).toEqual(Array(WORKERS).fill(0));
    const log = readLog(paths);
    expect(log.malformed).toEqual([]);
    expect(log.projection.rejected).toEqual([]);
    expect(log.events.map((e) => e.seq)).toEqual(Array.from({ length: 1 + WORKERS * EACH }, (_, i) => i + 1));
    expect(log.projection.board?.topics).toHaveLength(WORKERS * EACH);
  }, 30_000);

  it("continues numbering after a partially written trailing line", () => {
    const paths = tempSession();
    writeFileSync(paths.events, encodeEvents(events(INIT)));
    appendFileSync(paths.events, '{"seq":2,"ev');
    expect(readLog(paths).max_seq).toBe(1);
  });
});
