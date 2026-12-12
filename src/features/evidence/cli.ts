/** `gafol evidence add` and `gafol evidence update`. */
import { TopicIdSchema } from "../../board/model.ts";
import {
  EXIT,
  parseFlags,
  printJson,
  readJsonInput,
  reportError,
  targetSession,
  usageError,
  type CliCommand,
} from "../../cli/runtime.ts";
import { parseWith } from "../../shared/parse.ts";
import { commit } from "../../store/event-log.ts";
import {
  decideEvidenceAdd,
  decideEvidenceUpdate,
  EvidenceDraftSchema,
  EvidenceFileSchema,
  EvidenceUpdateInputSchema,
} from "./commands.ts";

const LEVELS = `primary     verified first-hand (ran it, read the code)   → 実測済
  docs        backed by official documentation            → 公式docs
  unverified  an assumption nobody has checked yet        → 未確認 ⚠ (blocks closing)`;

export const evidenceAddCommand: CliCommand = {
  path: ["evidence", "add"],
  summary: "Add assumptions / grounds to a topic",
  help: `Usage: gafol evidence add --topic <id> --level <level> --text <text> [--ref <text>] [--id <E1>]
                         [--session <id>]
       gafol evidence add --topic <id> --file <json|-> [--session <id>]

Record what a topic rests on, with how well it is verified. Unverified items
are highlighted in the Web UI and block \`gafol close\` until upgraded with
\`gafol evidence update\` (or the topic is deferred/rejected).

Levels:
  ${LEVELS}

Options:
  --topic <id>     Topic id (required)
  --level <level>  primary | docs | unverified
  --text <text>    The statement
  --ref <text>     Where it comes from (file:line, URL, commit...), shown right-aligned
  --id <id>        Evidence id (default: next E<n> in the topic)
  --file <path|->  JSON: one item, an array, or { "evidence": [...] } of
                   { "level", "text", "ref"?, "id"? }; "-" = stdin
  --session <id>   Target session

Output (stdout, JSON): { "topic_id": "T1", "evidence": [ ...all evidence of the topic... ] }

Example:
  gafol evidence add --topic T1 --level unverified \\
    --text "<Show> is not disposed on logout" --ref "needs a repro"`,
  run: (argv, ctx) => {
    const flags = parseFlags(argv, {
      topic: { type: "string" },
      level: { type: "string" },
      text: { type: "string" },
      ref: { type: "string" },
      id: { type: "string" },
      file: { type: "string" },
      session: { type: "string" },
    });
    if (!flags.ok) return usageError(ctx, flags.error.message, "evidence add");
    const f = flags.value.values;
    const topic = parseWith(TopicIdSchema, f.topic ?? "", "--topic");
    if (!topic.ok) return usageError(ctx, topic.error.message, "evidence add");
    const items = f.file
      ? readJsonInput(ctx, f.file, EvidenceFileSchema)
      : parseWith(EvidenceDraftSchema, {
          level: f.level,
          text: f.text,
          ...(f.ref !== undefined ? { ref: f.ref } : {}),
          ...(f.id !== undefined ? { id: f.id } : {}),
        });
    if (!items.ok) return usageError(ctx, items.error.message, "evidence add");
    const list = Array.isArray(items.value) ? items.value : [items.value];

    const target = targetSession(ctx, f.session);
    if (!target.ok) return target.error;
    const r = commit(target.value.paths, (board) => decideEvidenceAdd(board, { topic: topic.value, items: list }));
    if (!r.ok) return reportError(ctx, r.error);
    const t = r.value.board.topics.find((x) => x.id === topic.value);
    printJson(ctx, { topic_id: topic.value, evidence: t?.evidence ?? [] });
    return EXIT.ok;
  },
};

export const evidenceUpdateCommand: CliCommand = {
  path: ["evidence", "update"],
  summary: "Update an evidence item (e.g. unverified → primary after checking)",
  help: `Usage: gafol evidence update --topic <id> --id <E1> [--level <level>] [--text <text>]
                            [--ref <text>] [--session <id>]

Change the level, text or ref of an existing evidence item. Typical use:
after verifying an assumption, upgrade it so the closing gate passes.

Levels:
  ${LEVELS}

Output (stdout, JSON): { "topic_id": "T1", "evidence": [ ...all evidence of the topic... ] }

Example:
  gafol evidence update --topic T1 --id E2 --level primary --ref "repro in test/auth.test.ts"`,
  run: (argv, ctx) => {
    const flags = parseFlags(argv, {
      topic: { type: "string" },
      id: { type: "string" },
      level: { type: "string" },
      text: { type: "string" },
      ref: { type: "string" },
      session: { type: "string" },
    });
    if (!flags.ok) return usageError(ctx, flags.error.message, "evidence update");
    const f = flags.value.values;
    const input = parseWith(EvidenceUpdateInputSchema, {
      topic: f.topic,
      id: f.id,
      ...(f.level !== undefined ? { level: f.level } : {}),
      ...(f.text !== undefined ? { text: f.text } : {}),
      ...(f.ref !== undefined ? { ref: f.ref } : {}),
    });
    if (!input.ok) return usageError(ctx, input.error.message, "evidence update");
    const target = targetSession(ctx, f.session);
    if (!target.ok) return target.error;
    const r = commit(target.value.paths, () => decideEvidenceUpdate(input.value));
    if (!r.ok) return reportError(ctx, r.error);
    const t = r.value.board.topics.find((x) => x.id === input.value.topic);
    printJson(ctx, { topic_id: input.value.topic, evidence: t?.evidence ?? [] });
    return EXIT.ok;
  },
};
