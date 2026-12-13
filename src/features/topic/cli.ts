/** `gafol topic upsert` and `gafol topic status`. */
import * as v from "valibot";
import {
  EXIT,
  parseFlags,
  printJson,
  readInputFile,
  readJsonInput,
  reportError,
  targetSession,
  usageError,
  type CliCommand,
} from "../../cli/runtime.ts";
import { parseWith } from "../../shared/parse.ts";
import { commit } from "../../store/event-log.ts";
import {
  decideTopicStatus,
  decideTopicUpsert,
  TopicStatusInputSchema,
  TopicUpsertInputSchema,
} from "./commands.ts";

const topicOf = (board: { topics: readonly { id: string }[] }, id: string) =>
  board.topics.find((t) => t.id === id);

export const topicUpsertCommand: CliCommand = {
  path: ["topic", "upsert"],
  summary: "Create a topic or update some of its fields",
  help: `Usage: gafol topic upsert [--id <T1>] [--parent <T1>] --title <text>
                         [--summary <text>] [--status <status>]
                         [--mermaid <src> | --mermaid-file <path>]
                         [--file <json|->] [--session <id>]

Create a topic (one discussion point) or update an existing one. Only the
fields you pass change; options, evidence and human responses are kept.

Options:
  --id <id>             Topic id ("T1", "T1.2"). Omit to create a new topic with
                        the next id: T<n> at top level, <parent>.<n> under --parent
  --parent <id>         Parent topic (must exist; cycles are rejected)
  --title <text>        Title (required when creating)
  --summary <text>      One-paragraph summary of what is being decided
  --status <status>     New topic: open (default) | proposed | investigating |
                        resolved | rejected | deferred.
                        Existing topic: proposed | investigating | resolved |
                        rejected | deferred, or the status it already has
                        (no change; never "decided", which is always refused).
                        "decided" is set only by the human (Web UI); a topic
                        the human decided or deferred keeps its status, but its
                        other fields can still be edited.
  --mermaid <src>       Mermaid source of a 2D diagram shown under the topic
  --mermaid-file <path> Read the Mermaid source from a file ("-" = stdin)
  --file <path|->       JSON with any of: id, parent, title, summary, status, mermaid
                        (flags override file values; "-" = stdin)
  --session <id>        Target session

Output (stdout, JSON): the topic after the change, e.g.
  { "topic": { "id": "T1.1", "parent_id": "T1", "title": "...", "status": "open", ... } }

Examples:
  gafol topic upsert --title "Where does /statuses/:id live?" --status proposed \\
    --summary "Inside AuthGate or as a public route?"
  gafol topic upsert --parent T1 --title "Split out the reactions list"
  gafol topic upsert --id T1 --mermaid-file diagram.mmd
  echo '{"id":"T2","summary":"updated"}' | gafol topic upsert --file -`,
  run: (argv, ctx) => {
    const flags = parseFlags(argv, {
      id: { type: "string" },
      parent: { type: "string" },
      title: { type: "string" },
      summary: { type: "string" },
      status: { type: "string" },
      mermaid: { type: "string" },
      "mermaid-file": { type: "string" },
      file: { type: "string" },
      session: { type: "string" },
    });
    if (!flags.ok) return usageError(ctx, flags.error.message, "topic upsert");
    const f = flags.value.values;
    if (f.mermaid !== undefined && f["mermaid-file"] !== undefined) {
      return usageError(ctx, "pass either --mermaid or --mermaid-file, not both", "topic upsert");
    }
    if (f.file === "-" && f["mermaid-file"] === "-") {
      return usageError(ctx, "stdin can feed only one of --file and --mermaid-file", "topic upsert");
    }
    const fromFile = f.file ? readJsonInput(ctx, f.file, v.record(v.string(), v.unknown())) : null;
    if (fromFile && !fromFile.ok) return reportError(ctx, fromFile.error, EXIT.usage);
    const mermaidFile = f["mermaid-file"] ? readInputFile(ctx, f["mermaid-file"]) : null;
    if (mermaidFile && !mermaidFile.ok) return reportError(ctx, mermaidFile.error, EXIT.usage);

    const input = parseWith(TopicUpsertInputSchema, {
      ...(fromFile?.value ?? {}),
      ...(f.id !== undefined ? { id: f.id } : {}),
      ...(f.parent !== undefined ? { parent: f.parent } : {}),
      ...(f.title !== undefined ? { title: f.title } : {}),
      ...(f.summary !== undefined ? { summary: f.summary } : {}),
      ...(f.status !== undefined ? { status: f.status } : {}),
      ...(f.mermaid !== undefined ? { mermaid: f.mermaid } : {}),
      ...(mermaidFile ? { mermaid: mermaidFile.value } : {}),
    });
    if (!input.ok) return usageError(ctx, input.error.message, "topic upsert");

    const target = targetSession(ctx, f.session);
    if (!target.ok) return target.error;
    const r = commit(target.value.paths, (board) => decideTopicUpsert(board, input.value));
    if (!r.ok) return reportError(ctx, r.error);
    const e = r.value.appended[0];
    printJson(ctx, { topic: e && "topic_id" in e ? topicOf(r.value.board, e.topic_id) : null });
    return EXIT.ok;
  },
};

export const topicStatusCommand: CliCommand = {
  path: ["topic", "status"],
  summary: "Change a topic's status (the human alone decides)",
  help: `Usage: gafol topic status --topic <id> --status <status> [--option <A>] [--reason <text>]
                         [--session <id>]

Set the status of a topic as the agent. Use it to propose (proposed), mark
that research is under way (investigating), mark a question answered
(resolved), drop a topic (rejected), or set it aside (deferred).

Only the human decides: "decided" is set from the Web UI and reaches the
agent via \`gafol wait\`. When the human agreed in chat, set the topic to
proposed and ask them to decide it on the board. A topic the human decided
or deferred keeps its status; the agent can still edit its summary, diagram,
options and evidence.

Options:
  --topic <id>      Topic id (required)
  --status <status> proposed | investigating | resolved | rejected | deferred
  --reason <text>   Why (kept in the event log; not shown on the board)
  --option <id>     Not used by the agent (only valid with "decided")
  --session <id>    Target session

Output (stdout, JSON): { "topic": { ...topic after the change... } }

Errors (stderr, JSON, exit 1):
  { "error": { "kind": "domain_error", "code": "human_only_status", ... } }
      the status was "decided"
  { "error": { "kind": "domain_error", "code": "human_decision_locked", ... } }
      the human decided or deferred this topic
  { "error": { "kind": "domain_error", "code": "agent_status_not_allowed", ... } }
      the status is not one of the five above (e.g. open)

Example:
  gafol topic status --topic T2 --status proposed`,
  run: (argv, ctx) => {
    const flags = parseFlags(argv, {
      topic: { type: "string" },
      status: { type: "string" },
      option: { type: "string" },
      reason: { type: "string" },
      session: { type: "string" },
    });
    if (!flags.ok) return usageError(ctx, flags.error.message, "topic status");
    const f = flags.value.values;
    const input = parseWith(TopicStatusInputSchema, {
      topic: f.topic,
      status: f.status,
      ...(f.option !== undefined ? { option: f.option } : {}),
      ...(f.reason !== undefined ? { reason: f.reason } : {}),
    });
    if (!input.ok) return usageError(ctx, input.error.message, "topic status");
    const target = targetSession(ctx, f.session);
    if (!target.ok) return target.error;
    const r = commit(target.value.paths, () => decideTopicStatus(input.value));
    if (!r.ok) return reportError(ctx, r.error);
    printJson(ctx, { topic: topicOf(r.value.board, input.value.topic) });
    return EXIT.ok;
  },
};
