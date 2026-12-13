/** `gafol close`. */
import { EXIT, parseFlags, printJson, reportError, targetSession, usageError, type CliCommand } from "../../cli/runtime.ts";
import { err, ok } from "../../shared/result.ts";
import { commit } from "../../store/event-log.ts";
import { decideClose } from "./gate.ts";

export const closeCommand: CliCommand = {
  path: ["close"],
  summary: "Close the session (blocked while topics or assumptions are unsettled)",
  help: `Usage: gafol close [--session <id>] [--defer-open]

Close the session. The closing gate blocks an unconditional close while
  - any topic is open, proposed or investigating, or
  - any topic that is not deferred/rejected has evidence at level unverified.

Options:
  --session <id>  Target session
  --defer-open    Close anyway: every open, proposed or investigating topic
                  becomes deferred (it shows up later in \`gafol list --unresolved\`).
                  Decided/resolved topics keep their decision; their unverified
                  evidence stays unverified and is listed later by
                  \`gafol list --unresolved\` (reason "unverified_evidence").

Output (stdout, JSON):
  blocked (exit 2):
    { "closed": false,
      "open_topics": [{ "topic_id": "T1", "title": "...", "status": "open" }],
      "unverified_evidence": [{ "topic_id": "T2", "evidence_id": "E1", "text": "..." }] }
  closed (exit 0):
    { "closed": true, "deferred_ids": ["T1", "T2"] }

To pass the gate without deferring: have the human decide topics in the Web
UI, settle the rest with \`gafol topic status --status resolved|rejected\`,
and verify assumptions with \`gafol evidence update --level primary|docs\`.`,
  run: (argv, ctx) => {
    const flags = parseFlags(argv, { session: { type: "string" }, "defer-open": { type: "boolean" } });
    if (!flags.ok) return usageError(ctx, flags.error.message, "close");
    const f = flags.value.values;
    const target = targetSession(ctx, f.session);
    if (!target.ok) return target.error;

    const r = commit(target.value.paths, (board) => {
      if (!board) return ok([]);
      const d = decideClose(board, { deferOpen: f["defer-open"] ?? false, actor: "agent" });
      return d.kind === "blocked"
        ? err({ kind: "gate_blocked" as const, message: "closing gate blocked", gate: d.gate })
        : ok([d.event]);
    });
    if (!r.ok && r.error.kind === "gate_blocked") {
      const { gate } = r.error;
      printJson(ctx, { closed: false, open_topics: gate.open_topics, unverified_evidence: gate.unverified_evidence });
      return EXIT.gateBlocked;
    }
    if (!r.ok) return reportError(ctx, r.error);
    const e = r.value.appended[0];
    printJson(ctx, { closed: true, deferred_ids: e?.event === "session_close" ? e.deferred_ids : [] });
    return EXIT.ok;
  },
};
