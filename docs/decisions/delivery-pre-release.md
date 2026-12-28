# Released and pre-release version on one site

- Status: Proposed
- Date: 2026-12-28
- Owner: Project owner
- Related requirements: REQ-102, REQ-033, REQ-093
- Related plan: [Delivery](../plans/README.md)
- Approval evidence: The owner asked for a pre-release version on the site
  on 2026-12-28; the way of releasing below is a proposal, accepted when the
  owner merges its pull request.
- Supersedes / superseded by: None

## Context

Every merge to `main` went straight to all players. GitHub Pages has one
site per repository and each deployment replaces all of it.

## Options

1. **`main` is the pre-release version, a tag is the released one
   (chosen).** Each deployment builds both and publishes them together.
   Needs one extra step to release.
2. **A long-lived `release` or `develop` branch.** The same result with a
   second branch to keep in step; rejected.
3. **A preview of every open pull request.** Shows unreviewed work to
   anyone with the address, and several at once; rejected for now.
4. **A second site on another host or repository.** Another account or
   repository to look after; rejected.

## Consequences

- Nothing reaches everyone until a release is made.
- A deployment builds twice and takes a few minutes longer.
- One game server serves both versions. It follows `main`, so its messages
  have to stay compatible with the released game.
- Reversible: delete the build of `preview/` and publish `main` again.

## Open questions

- A second game server only for the pre-release version, if a change ever
  has to break the messages.
