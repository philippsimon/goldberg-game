# Second iteration: gravity, jumping, and block breaking

- Status: Accepted
- Date: 2026-12-12
- Owner: Project owner
- Related requirements: REQ-023, REQ-024, REQ-025, REQ-030
- Related plan: [Product evaluation](../plans/product.md)
- Approval evidence: On 2026-12-12 the owner was offered five next steps with
  the recommendation "gravity and jumping, then breaking blocks" and replied
  "continue as recommended". This authorizes implementation of exactly that
  scope.
- Supersedes / superseded by: Extends
  [First-version implementation](first-version-implementation.md); the
  first-version scope is unchanged otherwise.

## Context

The first version keeps the player at constant height and draws the world
once with thin-instanced boxes that cannot be updated cheaply. REQ-023
prepared the voxel grid for Minecraft-style destruction "in a later
version". Destruction only makes sense with gravity, so both were
recommended together.

## Options

- **Physics and breaking with chunked meshes (selected):** pure, tested
  player physics and ray casting; the world is split into 16×16 column
  chunks, each one mesh of exposed faces with a single generated texture
  atlas, rebuilt only when a block in or next to it changes.
- **Keep thin instances and rebuild everything per change:** least code,
  but rebuilds the whole world on every click and still draws hidden faces
  of exposed blocks.
- **A physics engine (Havok, Cannon, Ammo):** adds a large dependency for
  axis-aligned box-versus-grid collision that is a few dozen lines.

## Decision and rationale

Implement player physics and ray casting as small pure TypeScript modules
with unit tests, and replace thin instances with chunk meshes built from
exposed faces. No new dependencies. Block changes stay in memory only.

## Consequences

- No persistence, multiplayer sync, block placement, or inventory; those
  remain unapproved.
- The bottom layer is unbreakable to keep the player inside the world.
- Keyboard and mouse only; touch controls for tablets (REQ-016) remain
  planned.

## Verification and review

- `npm run typecheck`, `npm test`, `npm run map:check`, and `npm run build`
  must pass.
- Browser smoke test: the scene renders, the player stands on the ground,
  jumps, a click removes the targeted block, and the player falls into a
  dug hole.
- No tablet or performance claims are made from this iteration.

## Update 2026-12-12: placing pieces

After block placement was proposed as the next step, the owner asked to
"continue with the development" (2026-12-12). Placement is implemented as
[REQ-030](../requirements/REQ-030.md) with the same in-memory-only rule: a
piece picker for material, size, and rotation instead of an inventory with
counts, which stays unapproved.

## Open questions

- Should placing use a limited inventory (counts gathered by breaking)
  instead of the free piece picker of REQ-030?
- Should changes be saved (depends on Q-008)?
