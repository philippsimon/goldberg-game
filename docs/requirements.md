# Requirements

## Status and ownership

Product Planner maintains this register. `Confirmed` means explicitly requested
or approved by the project owner; it does not mean implemented. `Proposed`
requires approval. `Deferred` is intentionally outside the current scope.
`Rejected` records an option the owner declined.

Keep IDs stable. Add source and approval evidence when a status changes.
Acceptance criteria below describe eventual evidence, not completed tests.

## Confirmed requirements

| ID | Requirement | Source | Acceptance criteria |
| --- | --- | --- | --- |
| REQ-001 | Deliver a browser-based game. | Owner's initial request, 2026-12-12. | A player can enter and play from a supported browser without installing a native game; supported browsers remain to be agreed. |
| REQ-002 | Support multiplayer gameplay. | Owner's initial request, 2026-12-12. | At least two separate browser clients can participate in the same session and observe consistent shared gameplay; capacity and synchronization targets remain to be agreed. |
| REQ-003 | Set the game at Gemeinschaftsschule Goldberg in Sindelfingen, Germany. | Owner's initial request, 2026-12-12. | The approved game concept clearly establishes this setting, with school-related representations reviewed for permission and safety before release. |
| REQ-004 | Target school students playing in private, invite-only groups. | Owner's clarification, 2026-12-12. | A valid invitation admits an eligible player; a player without one cannot join or access private session state. Exact eligibility and invitation rules remain to be agreed. |
| REQ-005 | Create the README first and reusable agents for feature planning, requirements, and decisions before implementation. | Owner's initial request, 2026-12-12. | The repository contains a project README, discoverable Copilot custom-agent definitions, shared planning instructions, a requirements register, and a decision-record convention. |
| REQ-006 | Write project documentation in English. | Owner's clarification, 2026-12-12. | Project briefs, plans, requirements, and decision records use English; German proper names are preserved. |
| REQ-010 | Create a focused local commit after each completed task that changes repository files, with a fitting summary and the requirements delivered. | Owner's follow-up request, 2026-12-12. | Each file-changing task ends with a verified commit whose message summarizes the changes and lists the requirement IDs delivered, distinguishing planning from implemented game behavior. Documentation-only agents hand off to a coordinator for committing; no-change tasks do not require empty commits. |

## Proposed requirements

| ID | Proposal | Source | Proposed acceptance criteria |
| --- | --- | --- | --- |
| REQ-007 | Provide a German-first player interface. | Owner selected "English, with German-first game UI proposed", 2026-12-12. | All player-facing flows, validation messages, and recovery messages are available in German; additional languages remain an open decision. |
| REQ-008 | Minimize personal data and default to pseudonymous play. | Initial planning recommendation, not owner-approved. | The approved data inventory justifies every collected field and defines retention/deletion; joining does not require a student's real name unless separately justified and approved. |
| REQ-009 | Include child-safety and accessibility release gates. | Initial planning recommendation, not owner-approved. | The owner approves named safety and accessibility checks, responsible reviewers, and required evidence before a student pilot. |

## Open questions

| ID | Question | Lead | Blocks |
| --- | --- | --- | --- |
| Q-001 | Which genre and core loop should the MVP use? Are learning goals required? | Gameplay Planner | Gameplay approval and dependent feature scope |
| Q-002 | What student age range, group size, session length, and supervision model are intended? | Product Planner | Capacity, safety, and session design |
| Q-003 | Who can authorize the school setting and assets, and how fictionalized should the environment be? | Safety and Privacy Planner | Real school asset use and release |
| Q-004 | Who creates rooms and issues invitations? How are invitations expired, revoked, and protected from sharing? | Multiplayer Architect | Session and identity design |
| Q-005 | Are any communication features needed? Who handles abuse reports and moderation? | Safety and Privacy Planner | Interaction scope and pilot readiness |
| Q-006 | Which browsers, devices, inputs, and accessibility standard should be supported? | Experience Planner | UI design and acceptance matrix |
| Q-007 | What budget, hosting constraints, operator, and maintenance capacity exist? | Multiplayer Architect | Stack and hosting decision |
| Q-008 | Is progress saved across sessions? What data, retention, and deletion rules are justified? | Safety and Privacy Planner | Persistence design |
| Q-009 | What constitutes a successful supervised pilot, and who approves release? | Delivery Planner | Milestones and release criteria |

## Traceability

Specialists list existing IDs and new requirement candidates in their feature
plans. Product Planner assigns new stable IDs, reconciles contradictions, and
links each requirement to its plan, decision records, and eventual verification
evidence. Do not promote proposals merely because a plan depends on them.
