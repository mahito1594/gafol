#!/usr/bin/env node
/** Entry point of the `gafol` executable. */
import { readFileSync } from "node:fs";
import { runCli } from "./router.ts";

const code = await runCli(process.argv.slice(2), {
  env: process.env,
  cwd: process.cwd(),
  stdout: (t) => process.stdout.write(t),
  stderr: (t) => process.stderr.write(t),
  readStdin: () => readFileSync(0, "utf8"),
});
process.exitCode = code;
