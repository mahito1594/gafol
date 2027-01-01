/** `gafol option add`. */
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
import { decideOptionAdd, OptionFileSchema, OptionInputSchema } from "./commands.ts";

export const optionAddCommand: CliCommand = {
  path: ["option", "add"],
  summary: "Append options (comparison table rows) to a topic",
  help: `Usage: gafol option add --topic <id> --id <A> --label <text> --gain <text> --lose <text>
                       --break-cond <text> --reversibility <text> [--recommended]
                       [--session <id>]
       gafol option add --topic <id> --file <json|-> [--session <id>]

Append one or more options to the comparison table of a topic. Options are
append-only: ids are fixed once registered, rows are never reordered (the
table always shows registration order, regardless of --recommended), and an
id that already exists makes the whole command fail without changing anything.

Options:
  --topic <id>            Topic id (required)
  --id <id>               Option id: uppercase, e.g. A, B, C
  --label <text>          What the option is (table column "概要")
  --gain <text>           What we gain (得るもの)
  --lose <text>           What we give up (失うもの)
  --break-cond <text>     When this option breaks down (破綻条件)
  --reversibility <text>  How easy it is to undo (可逆性), e.g. 高 / 中 / 低
  --recommended           Recommend this option (★ AI推奨). A topic has a single
                          recommendation, so it moves here from any other option.
                          To move it between registered options or withdraw it,
                          use \`gafol topic upsert --recommended | --clear-recommended\`
  --file <path|->         JSON instead of the flags above: one option object, an
                          array of them, or { "options": [...] }; "-" = stdin.
                          At most one of them may have "recommended": true
  --session <id>          Target session

File example:
  [
    { "id": "A", "recommended": true, "label": "Keep it inside AuthGate",
      "gain": "smallest change", "lose": "no anonymous access",
      "break_cond": "anonymous viewing becomes a requirement", "reversibility": "中" },
    { "id": "B", "label": "Public route", "gain": "...", "lose": "...",
      "break_cond": "...", "reversibility": "中" }
  ]

Output (stdout, JSON): { "topic_id": "T1", "recommended_option": "A" | null,
                          "options": [ ...all options of the topic... ] }
Exit codes: 0 ok, 1 duplicate id / unknown topic, 64 invalid input.`,
  run: (argv, ctx) => {
    const flags = parseFlags(argv, {
      topic: { type: "string" },
      id: { type: "string" },
      label: { type: "string" },
      gain: { type: "string" },
      lose: { type: "string" },
      "break-cond": { type: "string" },
      reversibility: { type: "string" },
      recommended: { type: "boolean" },
      file: { type: "string" },
      session: { type: "string" },
    });
    if (!flags.ok) return usageError(ctx, flags.error.message, "option add");
    const f = flags.value.values;
    const topic = parseWith(TopicIdSchema, f.topic ?? "", "--topic");
    if (!topic.ok) return usageError(ctx, topic.error.message, "option add");

    const options = f.file
      ? readJsonInput(ctx, f.file, OptionFileSchema)
      : parseWith(OptionInputSchema, {
          id: f.id,
          recommended: f.recommended ?? false,
          label: f.label,
          gain: f.gain ?? "",
          lose: f.lose ?? "",
          break_cond: f["break-cond"] ?? "",
          reversibility: f.reversibility ?? "",
        });
    if (!options.ok) return usageError(ctx, options.error.message, "option add");
    const list = Array.isArray(options.value) ? options.value : [options.value];

    const target = targetSession(ctx, f.session);
    if (!target.ok) return target.error;
    const r = commit(target.value.paths, () => decideOptionAdd({ topic: topic.value, options: list }));
    if (!r.ok) return reportError(ctx, r.error);
    const t = r.value.board.topics.find((x) => x.id === topic.value);
    printJson(ctx, {
      topic_id: topic.value,
      recommended_option: t?.recommended_option ?? null,
      options: t?.options ?? [],
    });
    return EXIT.ok;
  },
};
