# Workflow: milestones, tickets, pull requests

Owner request on 2026-12-28 ([REQ-100](requirements/REQ-100.md)), modelled
on the ai-disco repository.

## Tickets

Every feature, task and bug, also a new idea of the owner, is a GitHub
issue with a story, acceptance criteria and these labels:

- `status:backlog`, `status:ready`, `status:in-progress`,
  `status:in-review`; a closed issue is done. Keep
  the label up to date.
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
   requirements and the build, and plays the game in a browser, as far as
   the changes need it ([REQ-105](requirements/REQ-105.md)). Merge
   only when **CI OK** is green ([REQ-099](requirements/REQ-099.md)).
5. A merge to `main` publishes the pre-release version and, if needed, the
   server. Everyone else keeps the released version.

## Releases

The site holds two versions ([REQ-102](requirements/REQ-102.md)): the last
release at the normal address and the newest `main` under `/preview/`.

To release what is in the pre-release version: GitHub → Actions → **Deploy
site to GitHub Pages** → **Run workflow**, tick **release**. That
publishes it for everyone and creates the tag and GitHub release
`vX.Y.Z` from the version in `package.json`. The very first run without
any release makes the first one by itself.

Both versions use the one game server, which follows `main`. A change to
the server must therefore keep working with the released game: add
messages and optional fields, do not change or remove what it uses.

## Settings (owner)

Useful once: Settings → Branches → protect `main` and require the check
**CI OK**.

There is no GitHub Project board (owner, 2026-12-28): tickets and
milestones are enough.
