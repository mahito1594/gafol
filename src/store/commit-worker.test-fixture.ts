/**
 * Child process for the multi-process test in event-log.test.ts: appends
 * `count` topics to one session, one commit each, as fast as it can.
 *
 * Usage: node commit-worker.test-fixture.ts <sessionDir> <workerIndex> <count>
 */
import { newEvents, topic } from "../board/test-support.ts";
import { ok } from "../shared/result.ts";
import { commit } from "./event-log.ts";
import { sessionPaths } from "./paths.ts";

const [dir, worker, count] = process.argv.slice(2);
const paths = sessionPaths(dir!);
for (let i = 1; i <= Number(count); i++) {
  const r = commit(paths, () => ok(newEvents(topic(`T${Number(worker) * 1000 + i}`,{ title: `w${worker} #${i}` }))));
  if (!r.ok) {
    process.stderr.write(`${JSON.stringify(r.error)}\n`);
    process.exit(1);
  }
}
