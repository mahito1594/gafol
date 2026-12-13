#!/usr/bin/env node
/** Entry point of the `gafol` executable. */
import { readFileSync } from "node:fs";
import { runCli } from "./router.ts";

// A write error (e.g. EPIPE when the reader went away) is reported through
// the promise returned by `stdout` below, not as an uncaught stream error.
process.stdout.on("error", () => {});

const writeStdout = (text: string): Promise<void> => {
  const written = new Promise<void>((resolve, reject) =>
    process.stdout.write(text, (e) => (e ? reject(e) : resolve())),
  );
  // Most commands do not await their output; only those that must act after
  // it was written (gafol wait) see the rejection.
  written.catch(() => {});
  return written;
};

const code = await runCli(process.argv.slice(2), {
  env: process.env,
  cwd: process.cwd(),
  stdout: writeStdout,
  stderr: (t) => process.stderr.write(t),
  readStdin: () => readFileSync(0, "utf8"),
});
process.exitCode = code;
