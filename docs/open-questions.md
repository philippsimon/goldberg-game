# Open questions

Product Planner maintains these discovery questions separately from the
[generated requirements index](requirements.md). They are not requirements.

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
| Q-010 | Does the map request mean playable Bedrock worlds rather than map-item image data? | Product Planner | Compatibility interpretation |
| Q-011 | Export-only is confirmed; should output be a packaged `.mcworld` file or a raw world folder? | Multiplayer Architect | Packaging and fixture scope |
| Q-012 | Which exact stable Bedrock release has verified writer support and adoption evidence, if available? Which dimension and conversion location are required? | Multiplayer Architect | Target-version evaluation, records, and privacy boundary |
| Q-013 | Which exact blocks/states are required? Are roof stairs/slabs, door interaction, and separate grass plants needed? | Gameplay Planner | Palette and geometry scope |
| Q-014 | Within the approved modern-tablet scope, which iPad/Android models and browser/OS versions can be tested? What performance targets are acceptable? | Experience Planner | Graphics baseline and certification |

## Resolved choices

- Q-011 direction: owner confirmed export-only planning on 2026-12-12; import is
  out of scope. Packaging remains open under the same question ID.
- Q-015: owner approved Babylon.js on 2026-12-12. No additional framework
  selection is needed; package release and actual device verification are pending.
- Q-014 scope: owner specified modern tablets; exact models and budgets remain open.
