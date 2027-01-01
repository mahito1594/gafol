/** Dispatch `gafol <command> [<subcommand>] ...` to the feature that owns it. */
import { closeCommand } from "../features/closing/cli.ts";
import { evidenceAddCommand, evidenceUpdateCommand } from "../features/evidence/cli.ts";
import { optionAddCommand } from "../features/option/cli.ts";
import { initCommand, statusCommand } from "../features/session/cli.ts";
import { topicReplyCommand, topicStatusCommand, topicUpsertCommand } from "../features/topic/cli.ts";
import { listCommand } from "../features/unresolved/cli.ts";
import { waitCommand } from "../features/waiting/cli.ts";
import { serveCommand } from "../server/serve.ts";
import { groupHelp, topLevelHelp } from "./help.ts";
import { EXIT, failWith, wantsHelp, type CliCommand, type CliContext } from "./runtime.ts";

export const COMMANDS: readonly CliCommand[] = [
  initCommand,
  statusCommand,
  listCommand,
  topicUpsertCommand,
  topicStatusCommand,
  topicReplyCommand,
  optionAddCommand,
  evidenceAddCommand,
  evidenceUpdateCommand,
  waitCommand,
  closeCommand,
  serveCommand,
];

const VERSION = "0.1.0";

export const runCli = async (argv: string[], ctx: CliContext): Promise<number> => {
  const [first, second] = argv;
  if (first === undefined || first === "--help" || first === "-h" || first === "help") {
    ctx.stdout(`${topLevelHelp(COMMANDS)}\n`);
    return first === undefined ? EXIT.usage : EXIT.ok;
  }
  if (first === "--version" || first === "-v") {
    ctx.stdout(`${VERSION}\n`);
    return EXIT.ok;
  }

  const command =
    COMMANDS.find((c) => c.path.length === 2 && c.path[0] === first && c.path[1] === second) ??
    COMMANDS.find((c) => c.path.length === 1 && c.path[0] === first);
  if (!command) {
    const group = COMMANDS.filter((c) => c.path[0] === first);
    if (group.length > 0) {
      ctx.stdout(`${groupHelp(first, group)}\n`);
      return second === undefined || second === "--help" || second === "-h" ? EXIT.ok : EXIT.usage;
    }
    return failWith(ctx, EXIT.usage, {
      kind: "usage_error",
      message: `unknown command "${first}" (see \`gafol --help\`)`,
    });
  }
  const rest = argv.slice(command.path.length);
  if (wantsHelp(rest)) {
    ctx.stdout(`${command.help}\n`);
    return EXIT.ok;
  }
  try {
    return await command.run(rest, ctx);
  } catch (e) {
    return failWith(ctx, EXIT.error, {
      kind: "internal_error",
      message: e instanceof Error ? e.message : String(e),
    });
  }
};
