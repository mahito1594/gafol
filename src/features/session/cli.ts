/** `gafol init` and `gafol status`. */
import { mkdirSync } from "node:fs";
import path from "node:path";
import { NonEmptyTextSchema } from "../../board/model.ts";
import {
  EXIT,
  parseFlags,
  printJson,
  reportError,
  targetSession,
  usageError,
  type CliCommand,
} from "../../cli/runtime.ts";
import { parseWith } from "../../shared/parse.ts";
import { commit } from "../../store/event-log.ts";
import { identifyRepo, newSessionId, resolveStateDir, sessionPaths } from "../../store/paths.ts";
import { agentWaiting } from "../waiting/files.ts";
import { decideInit } from "./init.ts";
import { snapshotOf } from "./summary.ts";

export const initCommand: CliCommand = {
  path: ["init"],
  summary: "Create a new discussion session for the current repository",
  help: `Usage: gafol init --title <text>

Create a new, empty decision board (session) for the repository that
contains the current directory. Sessions are disposable: topics of earlier
sessions never appear on the new board (query them with \`gafol list\`).

Options:
  --title <text>   Session title shown in the Web UI header (required)

Output (stdout, JSON):
  {
    "session_id": "20261212-153000-k7m2",
    "repo_slug": "gafol-1a2b3c4d",
    "repo_name": "gafol",
    "title": "Thread view design",
    "state_dir": "/home/me/.local/state/gafol",
    "events_path": "/home/me/.local/state/gafol/gafol-1a2b3c4d/20261212-153000-k7m2/events.jsonl"
  }

Later commands pick this session automatically while it is the only active
session of the repository; otherwise pass --session <id> or set GAFOL_SESSION.

Example:
  gafol init --title "Thread view design"`,
  run: (argv, ctx) => {
    const flags = parseFlags(argv, { title: { type: "string" } });
    if (!flags.ok) return usageError(ctx, flags.error.message, "init");
    const title = parseWith(NonEmptyTextSchema, flags.value.values.title ?? "", "--title");
    if (!title.ok) return usageError(ctx, title.error.message, "init");

    const stateDir = resolveStateDir(ctx.env);
    const repo = identifyRepo(ctx.cwd);
    const session_id = newSessionId();
    const paths = sessionPaths(path.join(stateDir, repo.repo_slug, session_id));
    mkdirSync(paths.dir, { recursive: true });
    const r = commit(paths, () => decideInit({ session_id, ...repo, title: title.value }));
    if (!r.ok) return reportError(ctx, r.error);
    printJson(ctx, {
      session_id,
      repo_slug: repo.repo_slug,
      repo_name: repo.repo_name,
      title: title.value,
      state_dir: stateDir,
      events_path: paths.events,
    });
    return EXIT.ok;
  },
};

export const statusCommand: CliCommand = {
  path: ["status"],
  summary: "Print the current board state as JSON",
  help: `Usage: gafol status [--session <id>]

Print the projected board of the session together with summary counts.

Options:
  --session <id>   Target session (default: GAFOL_SESSION, else the single
                   active session of this repository)

Output (stdout, JSON):
  {
    "board": {
      "session_id": "...", "repo_slug": "...", "repo_name": "...", "title": "...",
      "state": "active" | "closed", "created_at": "...", "closed_at": null,
      "last_seq": 12,
      "topics": [{
        "id": "T1", "parent_id": null, "title": "...", "summary": "...",
        "status": "open|investigating|proposed|decided|deferred|resolved|rejected",
        "decided_option": "A" | null, "decided_reason": "..." | null,
        "actor": "agent" | "human", "status_seq": 8, "mermaid": "flowchart LR ..." | null,
        "options": [{ "id": "A", "label": "...", "gain": "...", "lose": "...",
                      "break_cond": "...", "reversibility": "..." }],
        "recommended_option": "A" | null,
        "evidence": [{ "id": "E1", "level": "primary|docs|unverified", "text": "...", "ref": "..." }],
        "thread": [
          { "kind": "human_action", "seq": 9, "timestamp": "...", "actor": "human",
            "action": "decide|investigate|defer|question",
            "chosen_option": "A", "comment": "..." },
          { "kind": "agent_reply", "seq": 12, "timestamp": "...", "actor": "agent",
            "body": "...", "mermaid": "flowchart LR ..." | null }
        ],
        "updated_at": "..."
      }]
    },
    "agent_waiting": false,
    "gate": { "passable": false, "open_topics": [...], "unverified_evidence": [...] },
    "open_count": 1,
    "unverified_count": 0
  }

"thread" is the topic's conversation, oldest first. Reactions sent in one
submission share the same seq; their order in the array is the order sent.`,
  run: (argv, ctx) => {
    const flags = parseFlags(argv, { session: { type: "string" } });
    if (!flags.ok) return usageError(ctx, flags.error.message, "status");
    const target = targetSession(ctx, flags.value.values.session);
    if (!target.ok) return target.error;
    printJson(ctx, snapshotOf(target.value.board, agentWaiting(target.value.paths)));
    return EXIT.ok;
  },
};
