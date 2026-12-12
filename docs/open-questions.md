# Open questions

Product Planner maintains these discovery questions separately from the
[generated requirements index](requirements.md). They are not requirements.

| ID | Question | Lead | Blocks |
| --- | --- | --- | --- |
| Q-001 | Multiplayer with teddy-like characters is decided (2026-12-12); what do players do together, and are learning goals required? | Gameplay Planner | Gameplay approval and dependent feature scope |
| Q-002 | What player age range, group size, session length, and supervision model are intended? | Product Planner | Capacity, safety, and session design |
| Q-003 | Who can authorize real-world assets, and how fictionalized should the environment be? | Safety and Privacy Planner | Real-world asset use and release |
| Q-004 | Who creates rooms and issues invitations? How are invitations expired, revoked, and protected from sharing? | Multiplayer Architect | Session and identity design |
| Q-005 | Are any communication features needed? Who handles abuse reports and moderation? | Safety and Privacy Planner | Interaction scope and pilot readiness |
| Q-006 | Which browsers, devices, inputs, and accessibility standard should be supported? | Experience Planner | UI design and acceptance matrix |
| Q-007 | What budget, hosting constraints, operator, and maintenance capacity exist? | Multiplayer Architect | Stack and hosting decision |
| Q-008 | Is progress saved across sessions? What data, retention, and deletion rules are justified? | Safety and Privacy Planner | Persistence design |
| Q-009 | What constitutes a successful supervised pilot, and who approves release? | Delivery Planner | Milestones and release criteria |
| Q-014 | Within the approved modern-tablet scope, which iPad/Android models and browser/OS versions can be tested? What performance targets are acceptable? | Experience Planner | Graphics baseline and certification |

## Resolved choices

- Q-010 to Q-013: the owner dropped the Minecraft Bedrock export on
  2026-12-12; the game stays with toy bricks
  ([decision](decisions/product-no-minecraft-export.md)).
- Q-001 direction: the owner wants a multiplayer game with characters of
  minifigure size that look like teddies, animated, and a switchable
  camera behind the character (2026-12-12).
- Q-015: owner approved Babylon.js on 2026-12-12. No additional framework
  selection is needed; package release and actual device verification are pending.
- Q-014 scope: owner specified modern tablets; exact models and budgets remain open.
