/** `gafol list`: sessions and unresolved topics across sessions (CLI only, no Web UI). */
import { RepoSlugSchema } from "../../board/model.ts";
import { EXIT, parseFlags, printJson, usageError, type CliCommand } from "../../cli/runtime.ts";
import { parseWith } from "../../shared/parse.ts";
import { identifyRepo, resolveStateDir } from "../../store/paths.ts";
import { listAllSessions, listSessions } from "../../store/sessions.ts";
import { sessionRow, unresolvedTopics } from "./core.ts";

export const listCommand: CliCommand = {
  path: ["list"],
  summary: "List sessions, or topics that still need attention across sessions",
  help: `Usage: gafol list [--unresolved] [--repo <slug|current> | --all-repos]

Without --unresolved: list the sessions of the repository.
With --unresolved: list, from every session (including closed ones), each
topic that still needs attention, with its session and a reason:
  undecided            the topic is open, proposed, investigating or deferred
  unverified_evidence  the topic is settled (decided, resolved) but has
                       evidence still at level unverified
Rejected topics are never listed. Each row carries the topic's unverified
evidence (empty when there is none). Use it at the start of a new discussion
to pick up what earlier sessions left behind; unresolved_count in the session
list counts the same topics.

Options:
  --unresolved   List unresolved topics instead of sessions
  --repo <slug>  Repository slug as printed by \`gafol init\` (default: current)
  --all-repos    Every repository under the state directory

Output (stdout, JSON):
  { "sessions": [{ "session_id": "...", "repo_slug": "...", "repo_name": "...", "title": "...",
                   "state": "active|closed", "created_at": "...", "closed_at": null,
                   "topic_count": 4, "unresolved_count": 1 }] }
  --unresolved:
  { "topics": [{ "session": { "session_id": "...", "title": "...", "state": "closed", ... },
                 "topic": { "id": "T4", "parent_id": null, "title": "...", "summary": "...",
                            "status": "deferred", "actor": "human", "updated_at": "...",
                            "reason": "undecided", "unverified_evidence": [] } },
               { "session": { ... },
                 "topic": { "id": "T2", ..., "status": "decided", "actor": "human",
                            "reason": "unverified_evidence",
                            "unverified_evidence": [{ "id": "E1", "text": "...", "ref": "..." }] } }] }`,
  run: (argv, ctx) => {
    const flags = parseFlags(argv, {
      unresolved: { type: "boolean" },
      repo: { type: "string" },
      "all-repos": { type: "boolean" },
    });
    if (!flags.ok) return usageError(ctx, flags.error.message, "list");
    const f = flags.value.values;
    if (f.repo !== undefined && f["all-repos"]) {
      return usageError(ctx, "pass either --repo or --all-repos", "list");
    }
    const stateDir = resolveStateDir(ctx.env);
    let sessions;
    if (f["all-repos"]) {
      sessions = listAllSessions(stateDir);
    } else if (f.repo === undefined || f.repo === "current") {
      sessions = listSessions(stateDir, identifyRepo(ctx.cwd).repo_slug);
    } else {
      const slug = parseWith(RepoSlugSchema, f.repo, "--repo");
      if (!slug.ok) return usageError(ctx, slug.error.message, "list");
      sessions = listSessions(stateDir, slug.value);
    }
    const boards = sessions.map((s) => s.board);
    printJson(ctx, f.unresolved ? { topics: unresolvedTopics(boards) } : { sessions: boards.map(sessionRow) });
    return EXIT.ok;
  },
};
