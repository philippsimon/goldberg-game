# Plan before implementing the game

- Status: Accepted
- Date: 2026-12-12
- Owner: Project owner
- Related requirements: REQ-005, REQ-006
- Related plan: [Planning guide](../plans/README.md)
- Approval evidence: The owner's initial request explicitly asks for a README
  first, followed by agents for feature planning, decisions, and requirements.
  The clarification selects English documentation.
- Supersedes / superseded by: None

## Context

The repository started empty. The browser multiplayer school setting and private
student audience are known, but genre, technology, and release constraints are
not. Coding immediately would turn assumptions into costly commitments.

## Options

- Start application scaffolding immediately: faster visible code, but premature
  genre, stack, and privacy choices.
- Establish documentation and focused planning agents first: supports explicit
  scope, traceability, and informed approval before implementation.

## Decision and rationale

Create the README first, then reusable, documentation-only Copilot planning
agents with shared requirements and decision-record conventions. Record
unanswered questions rather than selecting the game genre or stack.

This follows the owner's requested order and keeps subsequent choices reviewable.
Individual agent names and responsibilities are working organizational choices,
not separately approved gameplay or architecture decisions.

## Consequences

There is no runnable game in this phase. Plans and material recommendations
require owner review before implementation. Agents have reading, searching, and
editing tools only; they do not need execution, deployment, or delegation tools.

## Verification and review

Check documentation links, agent frontmatter, ownership rules, and requirement
traceability. Confirm agent discovery in VS Code before using the profiles.
Owner approval is still required for the MVP, genre, stack, and material
safety/privacy decisions.

## Open questions

See [the requirements register](../requirements.md).
