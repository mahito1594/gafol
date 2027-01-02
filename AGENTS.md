# AGENTS.md

gafol is a local decision board for design discussions between a human and a
coding agent. Development setup: [README.md](README.md). How an agent uses
gafol: `gafol --help` and each command's `--help`.

## Where things get written down

| Kind | Place |
| --- | --- |
| Plans, bugs, open questions, and what was agreed about them | [GitHub issues](https://github.com/mahito1594/gafol/issues) |
| Why a change was made, and what was rejected | Commit message |
| A decision local to one module | That module's leading comment |
| How the UI looks and behaves, across screens | [docs/design.md](docs/design.md) |
| How to use the CLI | The command's `--help` |
| Rules for working in this repository | This file |

There is no roadmap file: the open issues are the plan. Issues and pull
requests are written in Japanese, and so is README.md; code, comments, commit
messages and the other files in the repository are in English.

## Issues

- `ready`: agreed, and work can start. `needs-decision`: something must be
  decided first; the issue says what.
- An issue starts with its state, then covers the problem, the current
  behavior, the approach, acceptance criteria, what is out of scope, and what
  is still to be decided. Leave out the parts that have nothing to say.
- Keep what was agreed apart from what is only proposed. A proposal stays a
  proposal until the maintainer agrees to it. Once it is agreed, update the
  issue's body, so that nobody has to read the comments to learn the outcome.
- An issue that changes how the UI looks or behaves is `ready` only after its
  look was agreed on a mock. Describe the agreed result in words as well, for
  readers who cannot open the mock.

## Workflow

1. Pick a `ready` issue. Check that `main` still matches what it describes.
2. Normally one issue is one pull request. Write `Closes #N`, or `Refs #N`
   when part of the issue remains.
3. In the pull request, list what was not verified, with the steps and the
   expected result.
4. Work that will remain after the merge becomes an issue as soon as it is
   found, linked from the pull request. The same goes for checks still open at
   the merge.

Commit messages follow
[Contextual Commits](https://raw.githubusercontent.com/berserkdisruptors/contextual-commits/refs/heads/main/skills/contextual-commit/SKILL.md):
a Conventional Commits subject, then lines such as `decision(scope): ...` and
`rejected(scope): ...`. To find out why something is the way it is, search
them: `git log --grep='(wait'`.

## Design rules

- Only the human decides. The agent proposes, and no CLI command may set a
  topic to `decided`.

## Checking a change

- `pnpm typecheck`, `pnpm test` and `pnpm build` are what CI runs.
- To look at the UI, `gafol serve` needs an active session. Build first, then
  create a sample session in a temporary state directory, never in your real
  one:

  ```sh
  pnpm build
  export GAFOL_STATE_DIR="$(mktemp -d)"
  node dist/cli.js init --title "Sample"
  node dist/cli.js topic upsert --title "Sample topic" --status proposed
  node dist/cli.js serve --no-open
  ```

- No test draws a Mermaid diagram. After a change to diagram rendering or to
  the `mermaid` version, look at real diagrams in a browser, in both themes.
