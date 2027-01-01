/** `gafol topic upsert`, `gafol topic status` and `gafol topic reply`. */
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
import { all } from "../../shared/result.ts";
import { commit } from "../../store/event-log.ts";
import {
  decideTopicReply,
  decideTopicStatus,
  decideTopicUpsert,
  TopicReplyFileSchema,
  TopicReplyInputSchema,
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
                         [--recommended <A> | --clear-recommended]
                         [--file <json|->] [--session <id>]

Create a topic (one discussion point) or update an existing one. Only the
fields you pass change; options, evidence and the conversation thread are kept.

The summary defines the question: the background and what has to be decided.
Once the discussion has started, leave it as it is. Do not write answers,
research results or corrections into it, because that erases the question the
human is looking at; post them with \`gafol topic reply\`.

Options:
  --id <id>             Topic id ("T1", "T1.2"). Omit to create a new topic with
                        the next id: T<n> at top level, <parent>.<n> under --parent
  --parent <id>         Parent topic (must exist; cycles are rejected)
  --title <text>        Title (required when creating)
  --summary <text>      The question: background and what is being decided, in
                        one paragraph (answers go to \`gafol topic reply\`)
  --status <status>     New topic: open (default) | proposed | investigating |
                        resolved | rejected | deferred.
                        Existing topic: proposed | investigating | resolved |
                        rejected | deferred, or the status it already has
                        (no change; never "decided", which is always refused).
                        "decided" is set only by the human (Web UI); a topic
                        the human decided or deferred keeps its status, but its
                        other fields can still be edited.
  --mermaid <src>       Mermaid source of the topic's diagram, used to judge it
                        (a diagram explaining one answer goes with the reply)
  --mermaid-file <path> Read the Mermaid source from a file ("-" = stdin)
  --recommended <id>    Move the AI recommendation (★ AI推奨) to this registered
                        option. A topic has a single recommendation: when your
                        opinion changes, move it, and say why with
                        \`gafol topic reply\`. It never changes the status or
                        the human's decision
  --clear-recommended   Withdraw the recommendation
  --file <path|->       JSON with any of: id, parent, title, summary, status,
                        mermaid, recommended (an option id, or null to withdraw)
                        (flags override file values; "-" = stdin)
  --session <id>        Target session

Output (stdout, JSON): the topic after the change, e.g.
  { "topic": { "id": "T1.1", "parent_id": "T1", "title": "...", "status": "open", ... } }

Examples:
  gafol topic upsert --title "Where does /statuses/:id live?" --status proposed \\
    --summary "Inside AuthGate or as a public route?"
  gafol topic upsert --parent T1 --title "Split out the reactions list"
  gafol topic upsert --id T1 --mermaid-file diagram.mmd
  gafol topic upsert --id T1 --recommended B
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
      recommended: { type: "string" },
      "clear-recommended": { type: "boolean" },
      file: { type: "string" },
      session: { type: "string" },
    });
    if (!flags.ok) return usageError(ctx, flags.error.message, "topic upsert");
    const f = flags.value.values;
    if (f.recommended !== undefined && f["clear-recommended"]) {
      return usageError(ctx, "pass either --recommended or --clear-recommended, not both", "topic upsert");
    }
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
      ...(f.recommended !== undefined ? { recommended: f.recommended } : {}),
      ...(f["clear-recommended"] ? { recommended: null } : {}),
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

export const topicReplyCommand: CliCommand = {
  path: ["topic", "reply"],
  summary: "Answer in a topic's conversation thread",
  help: `Usage: gafol topic reply --topic <id> --body <text>
                         [--mermaid <src> | --mermaid-file <path>] [--session <id>]
       gafol topic reply --file <json|-> [--session <id>]

Post the agent's answer or research report to the conversation thread of a
topic. The human reads the thread in the Web UI, oldest entry first.

Use it to answer every "question" and to report on every "investigate" that
\`gafol wait\` returns. Do not overwrite the topic's summary with the answer:
the summary defines the question and stays as it is. When the answer changes
the material for the decision, also update it with \`option add\`,
\`evidence add\`, \`evidence update\` or \`topic upsert --mermaid\`, and move
your recommendation with \`topic upsert --recommended\` if it changed.

A question can arrive together with a decision on the same topic. Answer it
too, even though the topic is already decided; a reply never changes the
status, and it does not wake \`gafol wait\`.

Options:
  --topic <id>          Topic id (required without --file)
  --body <text>         The reply (required without --file; must not be empty)
  --mermaid <src>       Mermaid source of a diagram shown inside this reply. The
                        topic's own diagram (\`topic upsert --mermaid\`) is kept
  --mermaid-file <path> Read the Mermaid source from a file ("-" = stdin)
  --file <path|->       JSON instead of the flags above: one reply object or an
                        array of them, for one or more topics; "-" = stdin
  --session <id>        Target session

File example:
  [
    { "topic": "T1", "body": "Yes, measured: 40 ms at p95." },
    { "topic": "T2", "body": "The flow is as follows.", "mermaid": "flowchart LR\\n  A --> B" }
  ]
All replies are posted, or none: if one of them is invalid or names a topic
that does not exist, the command fails without posting anything.

Output (stdout, JSON): the posted replies, in input order
  { "replies": [{ "seq": 12, "topic_id": "T1", "body": "...", "mermaid": null }] }
Exit codes: 0 ok, 1 unknown topic / closed session, 64 invalid input.

Example:
  gafol topic reply --topic T1 --body "Anonymous access works because ..."`,
  run: (argv, ctx) => {
    const flags = parseFlags(argv, {
      topic: { type: "string" },
      body: { type: "string" },
      mermaid: { type: "string" },
      "mermaid-file": { type: "string" },
      file: { type: "string" },
      session: { type: "string" },
    });
    if (!flags.ok) return usageError(ctx, flags.error.message, "topic reply");
    const f = flags.value.values;
    if (f.mermaid !== undefined && f["mermaid-file"] !== undefined) {
      return usageError(ctx, "pass either --mermaid or --mermaid-file, not both", "topic reply");
    }
    const single = [f.topic, f.body, f.mermaid, f["mermaid-file"]].some((x) => x !== undefined);
    if (f.file !== undefined && single) {
      return usageError(ctx, "--file replaces --topic, --body, --mermaid and --mermaid-file", "topic reply");
    }
    const mermaidFile = f["mermaid-file"] !== undefined ? readInputFile(ctx, f["mermaid-file"]) : null;
    if (mermaidFile && !mermaidFile.ok) return reportError(ctx, mermaidFile.error, EXIT.usage);
    const mermaid = mermaidFile ? mermaidFile.value : f.mermaid;

    const replies =
      f.file !== undefined
        ? readJsonInput(ctx, f.file, TopicReplyFileSchema)
        : all([
            parseWith(TopicReplyInputSchema, {
              topic: f.topic,
              body: f.body,
              ...(mermaid !== undefined ? { mermaid } : {}),
            }),
          ]);
    if (!replies.ok) return usageError(ctx, replies.error.message, "topic reply");

    const target = targetSession(ctx, f.session);
    if (!target.ok) return target.error;
    const r = commit(target.value.paths, () => decideTopicReply(replies.value));
    if (!r.ok) return reportError(ctx, r.error);
    printJson(ctx, {
      replies: r.value.appended.flatMap((e) =>
        e.event === "agent_reply"
          ? [{ seq: e.seq, topic_id: e.topic_id, body: e.body, mermaid: e.mermaid ?? null }]
          : [],
      ),
    });
    return EXIT.ok;
  },
};
