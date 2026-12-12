# Goldberg game setting without a school reference

- Status: Accepted
- Date: 2026-12-12
- Owner: Project owner
- Related requirements: REQ-003, REQ-004, REQ-020, REQ-021
- Related plan: [Product](../plans/product.md)
- Approval evidence: Owner request in the project thread on 2026-12-12:
  remove all references to the school; it should be only the Goldberg game.
- Supersedes / superseded by: Replaces the school setting of the initial
  REQ-003.

## Context

The project started as a game set at a named school. The owner decided
that the game should only be the Goldberg game, without references to that
school.

## Decision

- REQ-003 now defines the Goldberg game setting without any school.
- The audience in REQ-004 is described as young players (possibly minors)
  in private, invite-only groups; child-safety and privacy rules stay in
  force.
- Names, comments, the page title, the home screen name, the map source and
  documentation were changed to neutral "Goldberg" wording.

## Consequences

- Git history still contains the earlier wording. Rewriting published
  history would need a force push, which the project rules forbid; the
  owner can decide that separately.
- The map geometry is unchanged; publishing real-world layouts still
  needs the permission review in REQ-003.

## Open questions

- Should the existing history be rewritten? (Owner)
