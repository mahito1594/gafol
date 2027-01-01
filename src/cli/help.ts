/** Top-level and group help. Each command's own help lives next to its implementation. */
import type { CliCommand } from "./runtime.ts";

const table = (commands: readonly CliCommand[]): string => {
  const names = commands.map((c) => `gafol ${c.path.join(" ")}`);
  const width = Math.max(...names.map((n) => n.length));
  return commands.map((c, i) => `  ${names[i]!.padEnd(width)}  ${c.summary}`).join("\n");
};

export const topLevelHelp = (commands: readonly CliCommand[]): string => `gafol — a local decision board for design discussions with a coding agent

Chat is one-dimensional: several open questions, comparison tables, diagrams,
how sure each assumption is, and what was actually decided drift and get lost.
gafol keeps them on a board. The agent writes topics with the CLI; the human
reviews them in a browser and sends reactions for several topics at once.
The CLI and the Web UI talk only through an append-only event log on disk, so
the agent needs no network access.

Commands:
${table(commands)}

Typical workflow (agent):
  1. gafol list --unresolved            # anything left over from earlier sessions?
  2. gafol init --title "Thread view design"
  3. gafol topic upsert --title "Where does /statuses/:id live?" --status proposed \\
       --summary "Inside AuthGate or a public route?" --mermaid-file routes.mmd
     gafol option add --topic T1 --file options.json     # comparison table rows A, B, ...
     gafol evidence add --topic T1 --level unverified --text "..." --ref "..."
  4. Ask the human to run \`gafol serve\` in a host terminal of this repository.
  5. gafol wait                          # run in the background; returns the
                                         # human's responses as JSON
  6. React: research topics marked "investigate", then answer them and every
     "question" with \`gafol topic reply\` (never by rewriting the summary);
     update options/evidence as needed, then \`gafol wait\` again.
  7. gafol close                         # exit 2 lists what is still unsettled;
     gafol close --defer-open            # or defer the rest and close

Concepts:
  topic     one discussion point: T1, T1.1 (child of T1), T2, ...
            status: open | investigating | proposed | decided | deferred | resolved | rejected
  thread    the topic's conversation: the human's reactions and the agent's
            replies, oldest first. The summary only defines the question.
  option    a row of the topic's comparison table (A, B, ...); append-only,
            shown in registration order, ids never change
  roles     the human decides; the agent proposes. Only the human sets
            "decided", and a topic the human decided or deferred keeps its
            status (the agent can still edit its content).
  evidence  an assumption or ground with a level: primary (verified) |
            docs (official docs) | unverified (blocks closing)
  session   one board; disposable. Sessions are grouped per repository.

Conventions:
  - Data commands print JSON to stdout; errors print { "error": {...} } to stderr.
  - The target session is --session <id>, else GAFOL_SESSION, else the single
    active session of the current repository.
  - Text with newlines or quotes: use --file <path> or --file - (stdin JSON),
    or --mermaid-file for diagrams.
  - State lives in $GAFOL_STATE_DIR, else $XDG_STATE_HOME/gafol, else
    ~/.local/state/gafol. The sandbox must allow writing there.

Exit codes: 0 ok, 1 error, 2 close blocked by the gate, 64 usage error, 124 wait timeout.

Run \`gafol <command> --help\` for options, JSON input/output and examples.`;

export const groupHelp = (group: string, commands: readonly CliCommand[]): string =>
  `Usage: gafol ${group} <subcommand> [options]

Subcommands:
${table(commands)}

Run \`gafol ${group} <subcommand> --help\` for details.`;
