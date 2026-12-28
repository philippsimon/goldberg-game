# Workflow: milestones, tickets, pull requests

Owner request on 2026-12-28 ([REQ-100](requirements/REQ-100.md)), modelled
on the ai-disco repository.

## Tickets

Every feature, task and bug, also a new idea of the owner, is a GitHub
issue with a story, acceptance criteria and these labels:

- `status:backlog`, `status:ready`, `status:in-progress`,
  `status:in-review`; a closed issue is done. The label is the source of
  truth, the board follows it.
- `priority:P0` (essential) to `priority:P3` (nice to have).
- `type:story`, `type:task` or `type:bug`, and an `area:` label.

`Blocked by: #1, #2` in the text names what has to come first.

## Milestones

A milestone is a version, `vX.Y.Z`, with one or two sentences on what
players get. Every ticket belongs to one. When all its tickets are closed
the version is finished.

## Pull requests

1. Set the ticket to `status:in-progress` and write or change its
   requirement in [docs/requirements](requirements).
2. Work on a branch, never on `main`. Raise the version before pushing.
3. Open a pull request that says `Closes #<ticket>` and set the ticket to
   `status:in-review`.
4. The [CI workflow](../.github/workflows/ci.yml) checks types, tests,
   requirements and the build, and plays the game in a browser. Merge
   only when **CI OK** is green ([REQ-099](requirements/REQ-099.md)).
5. A merge to `main` publishes the game and, if needed, the server.

## Project board: set up once (owner)

Agent sessions can use issues, labels and milestones, but not GitHub
Projects. The [Project sync](../.github/workflows/project-sync.yml)
workflow puts the tickets on the board; until it is set up it only leaves
a notice.

1. GitHub → your profile → Projects → New project → **Board**, name
   "Goldberg game". Its number is at the end of the address.
2. Status field: Backlog, Ready, In progress, In review, Done. Add a
   single-select field **Priority** with P0, P1, P2, P3.
3. In this repository under Settings → Secrets and variables → Actions:
   secret `PROJECT_TOKEN` (a classic token with the scopes `repo` and
   `project`, the one of ai-disco works too) and variable
   `PROJECT_NUMBER`.
4. Actions → Project sync → Run workflow puts all tickets on the board.

Also useful: Settings → Branches → protect `main` and require the check
**CI OK**.
