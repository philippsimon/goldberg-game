# Feature planning guide

The initial [product plan and 3D evaluation](product.md) is documented and awaits
owner decisions and external verification. Specialist feature plans have not run.
This guide defines their outputs, not an approved game design.

The [multiplayer product requirements document](multiplayer-prd.md)
(REQ-058, draft) uses the Plannotator PRD template the owner chose on
2026-12-12 and lists the decisions needed before a server is chosen.

## Ownership and outputs

| Agent | Owned output | Initial focus |
| --- | --- | --- |
| Product Planner | `product.md` in this directory, [requirement files](../requirements), and [open questions](../open-questions.md) | MVP options, stakeholder questions, scope, dependencies, and approval checklist |
| Gameplay Planner | `gameplay.md` in this directory | Compare genre options before choosing mechanics |
| Multiplayer Architect | `multiplayer.md` in this directory | Private sessions, synchronization, failure recovery, architecture alternatives, and operations |
| Experience Planner | `experience.md` in this directory | Player journeys, device/input options, localization, and accessibility |
| Safety and Privacy Planner | `safety-privacy.md` in this directory | Child safety, data lifecycle, asset permissions, and human review gates |
| Delivery Planner | `delivery.md` in this directory | Testable milestones, dependency order, verification, and release readiness |

The product plan exists; other filenames are future outputs created when assigned.
Specialists may also create proposed decision records using their area prefix:
`gameplay-`, `multiplayer-`, `experience-`, `safety-privacy-`, or `delivery-`.
Product Planner uses `product-` and maintains shared registers.
Its [Babylon.js selection](../decisions/product-rendering-framework.md) is
owner-approved. Modern-tablet scope and export-only planning are also confirmed;
export remains unimplemented. The [Bedrock subset](../decisions/product-bedrock-subset.md)
and [target-version](../decisions/product-bedrock-version.md) details remain
proposals for specialist verification.

## Required feature-plan format

1. **Status and scope:** Draft / Awaiting owner decision / Approved, authoring
   role, date, in scope, out of scope, and explicit approval evidence if approved.
2. **Inputs:** confirmed requirement IDs, applicable decisions, evidence,
   assumptions, and unresolved questions.
3. **Player or operator stories:** who needs what, why, and relevant misuse or
   failure cases. Use synthetic examples.
4. **Options and recommendation:** viable alternatives, trade-offs, complexity,
   risks, and a clearly unapproved recommendation where no decision exists.
5. **Requirement candidates:** statement, proposed priority, rationale, source,
   and observable acceptance criteria. Do not assign final IDs as a specialist.
6. **Behavior and boundaries:** happy path, errors, edge cases, privacy/safety,
   accessibility, and interfaces with other feature areas.
7. **Verification:** scenarios tied to requirement IDs or candidates; specify
   setup, observable expected results, and evidence to collect. Label all new
   performance/capacity targets proposed until approved.
8. **Dependencies and risks:** actual prerequisites, responsible role,
   mitigation, unresolved conflicts, and blockers.
9. **Decision proposals and questions:** links to proposed decision records
   and the specific choices the owner must make.
10. **Handoff:** smallest next task, readiness criteria, and validation performed.

Keep plans proportional to the MVP. Use tables or concise scenarios rather than
speculative implementation detail. A plan may be useful while blocked: explain
conditional paths instead of silently deciding for the owner.

## Coordination and approval

Product discovery precedes an approved gameplay direction. Multiplayer,
experience, and safety/privacy exploration can proceed conditionally, but their
final recommendations must reconcile the selected gameplay and one another.
Delivery planning depends on the feature plans and approved measurable targets.

Default to sequential agent runs. If work is parallelized, assign disjoint
feature-plan files and decision filenames in advance. Only Product Planner edits
shared requirements. Specialists record cross-area issues in their own plans.
Use [the generated index](../requirements.md) to select requirements, then read
their individual files. Follow [the authoring guide](../requirements-guide.md);
the coordinator regenerates the index before committing requirement changes.

Agents never approve their own proposals. Approval needs an explicit owner
instruction with date and reference; record additional qualified
reviewer approval where applicable. No implementation begins until scope,
material architecture decisions, and safety/privacy blockers have been reviewed.

## Done for planning

- Confirmed requirements are traceable; proposed additions are clearly labeled.
- Alternatives, scope exclusions, and unanswered questions are visible.
- Acceptance criteria are observable, with measurable targets either approved
  or explicitly pending.
- Dependencies and review responsibilities are assigned.
- Material choices have decision records and approval status.
- There are no secrets, real player data, fabricated real-world facts, or claims
  of implementation/testing that did not occur.
