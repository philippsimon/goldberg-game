# Product scope and browser 3D evaluation

## 1. Status and scope

- Status: Awaiting owner decision.
- Authoring role: Product Planner / requirements coordinator.
- Date: 2026-12-12.
- Approval evidence: The owner's current request confirms Minecraft-like
  appearance, a Bedrock LevelDB map subset, initial material categories, a
  TypeScript application rendered in the browser, and a tablet-focused evaluation.
- Follow-up approval: the owner accepts Babylon.js, targets modern tablets,
  and requests export-only planning as a new, unimplemented requirement.
- Genre, exact Bedrock release, device models, and implementation start remain open.

In scope: a preliminary framework evaluation, map-compatibility boundaries,
material proposals, testable validation activities, and specialist handoffs.
Out of scope: application scaffolding, copied Minecraft assets, a full Minecraft
clone, public matchmaking, Java Edition compatibility, application world import,
and implementing codecs or export.
This is the initial product plan; no specialist plans have run.

## 2. Inputs and evidence

Confirmed inputs: [REQ-001](../requirements/REQ-001.md),
[REQ-002](../requirements/REQ-002.md), [REQ-003](../requirements/REQ-003.md),
[REQ-004](../requirements/REQ-004.md), and
[REQ-012](../requirements/REQ-012.md) through
[REQ-018](../requirements/REQ-018.md).
Privacy/accessibility proposals [REQ-008](../requirements/REQ-008.md) and
[REQ-009](../requirements/REQ-009.md) remain proposed.
[Planning before implementation](../decisions/planning-first.md) remains accepted.
[Babylon.js selection](../decisions/product-rendering-framework.md) is accepted
from the owner's follow-up, not from agent self-approval.

**Evidence status (updated 2026-12-12):** the original evaluation was written by
a planner without web access, so every reference was a verification target only.
On 2026-12-12 the execution-capable coordinator fetched the sources below and
recorded per-reference findings. Items not actually accessed remain marked
unverified. A verified current version or license is dated evidence, not a
pinned-release decision; release pinning and the broader stack remain
provisional pending owner approval.

| Reference | Purpose | Verification status (2026-12-12) |
| --- | --- | --- |
| [Owner-supplied Map item format](https://minecraft.wiki/w/Map_item_format) | Separate map-item data from playable world data | Verified: map items store their data outside the item, as numbered entries inside the world's LevelDB in Bedrock. Confirms map-item data is not the 3D world format. |
| [Bedrock level format](https://minecraft.wiki/w/Bedrock_Edition_level_format) | Verify world metadata, LevelDB variant, chunk/subchunk records, and block palettes | Verified: Bedrock worlds use a Mojang-modified Google LevelDB with zlib support; `level.dat` is little-endian NBT behind an 8-byte header; chunk keys combine little-endian x/z, an optional dimension, a record-tag byte, and a signed subchunk Y index; blocks and biomes use palettes. The wiki page is itself flagged "needs update", so record details must be re-confirmed against the pinned release. |
| [Babylon.js documentation](https://doc.babylonjs.com/) | Verify typed engine APIs, graphics backends, meshes, picking, cameras, and touch input | Partially verified: the official WebGL2 support page states the engine requests a WebGL2 context and transparently falls back to WebGL1 (`engine.webGLVersion`). Mesh/picking/touch API details were not exhaustively re-checked. |
| [Babylon.js engine repository](https://github.com/BabylonJS/Babylon.js) | Verify selected release, package layout, and Apache-2.0 licensing | Partially verified via the npm registry: `@babylonjs/core` 9.39.0 current, Apache-2.0, bundles TypeScript declarations. The repository itself was not opened (GitHub API unavailable from the verification environment). |
| [Three.js documentation](https://threejs.org/docs/) | Verify current WebGLRenderer requirements, geometry, instancing, and controls | Not verified: the docs site was not fetched; current `WebGLRenderer` WebGL requirements remain to confirm before any reconsideration. |
| [Three.js repository](https://github.com/mrdoob/three.js) | Verify release-specific WebGL support, TypeScript declarations, and MIT licensing | Partially verified via the npm registry: `three` 0.187.0 current, MIT, with no bundled type declarations (typings ship separately as `@types/three`, unverified). |
| [PlayCanvas engine documentation](https://developer.playcanvas.com/user-manual/engine/) | Verify TypeScript use, render backends, batching, and input | Not verified: the engine user manual was not fetched. |
| [PlayCanvas engine repository](https://github.com/playcanvas/engine) | Verify selected release and MIT licensing separately from hosted editor terms | Partially verified via the npm registry: `playcanvas` 2.24.4 current, MIT, bundles TypeScript declarations. |
| [WebGL2 browser compatibility](https://developer.mozilla.org/en-US/docs/Web/API/WebGL2RenderingContext#browser_compatibility) | Inform a real-device matrix; not a performance guarantee | Verified: MDN lists `WebGL2RenderingContext` as Baseline "Widely available" across browsers since September 2021. Still not a device performance guarantee. |

Known architecture distinctions: Babylon.js is a TypeScript game-oriented engine;
Three.js is a lower-level rendering library commonly used from TypeScript;
PlayCanvas is a game engine usable without its hosted editor. These are suitable
shortlist candidates, not three Minecraft world importers.

## 3. Player and operator stories

- A student explores a block-based school environment in a browser using touch
  or keyboard controls and recognizes walls, windows, doors, roofs, and greenery.
- A room operator uses an authorized, synthetic or permission-reviewed school
  world without revealing it to uninvited players.
- A map author exports an application-world snapshot to the approved Bedrock
  subset without silent material substitutions or modifications to the source.
- A player on a less capable modern tablet gets an understandable unsupported-device
  or recovery message rather than a frozen or empty scene.

Appearance does not choose the genre. Keep cooperative exploration/puzzles,
mini-games, and school-life role play as conditional MVP directions. Building,
survival, inventory, crafting, and combat are not implied by "looks like Minecraft."

## 4. Options and recommendation

### Framework comparison

| Criterion | Babylon.js | Three.js | PlayCanvas engine |
| --- | --- | --- | --- |
| TypeScript fit | Strong: TypeScript engine; `@babylonjs/core` bundles declarations (verified 2026-12-12) | Strong application fit; npm package bundles no declarations, so `@types/three` must match the pinned release (metadata verified 2026-12-12) | Suitable; npm package bundles declarations (verified 2026-12-12) |
| Tablet graphics route | WebGL2 requested with a documented transparent WebGL1 fallback (docs verified 2026-12-12); real-device behavior still needs testing | Modern WebGLRenderer uses WebGL2 (unverified); do not assume older WebGL1-only devices work | Verify current WebGL2 baseline and any legacy fallback; mobile focus is not certification |
| Voxel geometry | Custom meshes and instancing; game-oriented scene facilities reduce integration work | Excellent direct BufferGeometry/instancing control; more game facilities must be assembled | Meshes, batching/instancing, and entity/component facilities; custom voxel meshing still needed |
| Cameras, picking, input | Useful built-in facilities; touch UX still requires design and testing | Raycasting and controls are available; integrate collision and touch gameplay explicitly | Game-oriented input/entity facilities; integrate the required touch gameplay |
| Simple materials | Suitable for opaque blocks, glass, cutout foliage, and simple lighting | Suitable, with direct low-level material control | Suitable; verify material/pass choices on target devices |
| Delivery trade-off | Best starting fit when building a small game with limited integration capacity; avoid importing unused features | Best alternative when a lean custom renderer and existing Three.js expertise matter most | Credible alternative for a team comfortable with its engine/workflow; no hosted editor required |
| Licensing (npm metadata verified 2026-12-12) | Apache-2.0 engine; assets and extensions checked separately | MIT library; assets and add-ons checked separately | MIT engine; hosted editor/service terms are separate |
| Bedrock compatibility | No automatic Bedrock LevelDB compatibility | No automatic Bedrock LevelDB compatibility | No automatic Bedrock LevelDB compatibility |

**Selected framework: Babylon.js**, approved by the owner on 2026-12-12.
Modular TypeScript packages and a WebGL2 baseline remain recommendations.
`@babylonjs/core` 9.39.0 (Apache-2.0) was the current release on 2026-12-12;
this is dated evidence, not a pinned release. The release pin and the broader
stack (packaging, codec placement, server/hosting) remain provisional pending
an owner stack decision.
It offers a favorable balance of typed APIs,
custom geometry, scene/camera/input facilities, and game integration effort.
This is a fit recommendation, not evidence that it is faster than the alternatives
or runs on more tablets. Owner approval is not device certification.

Three.js and PlayCanvas remain documented alternatives, not competing approved
frameworks. Comparative benchmarking is optional unless Babylon.js fails the
agreed device gates; measure rather than assume performance or download-size claims.

Do not require WebGPU for the MVP: its availability must not exclude tablets that
can run an adequate WebGL scene. A later WebGPU path is optional. If owner-selected
tablets require WebGL1, reopen the baseline and verify the chosen framework release;
do not quietly promise a fallback or freeze on an obsolete engine.

### Material proposal, not an approved block palette

| Category | Small initial proposal | Required mapping/design review |
| --- | --- | --- |
| Walls | One masonry block and one wooden block | Exact Bedrock IDs and appearance |
| Windows | One glass block | Transparency, visible faces, sorting, collision |
| Doors | One wooden door family | Orientation, upper/lower halves, open/closed state; interaction is separate |
| Roofs | One full block initially | Whether stairs/slabs and their state combinations are actually needed |
| Trees | One log and one leaf family | Log axis, foliage visibility, static construction versus generation |
| Grass | One grass-covered ground block | Whether separate grass plants are also required |

Original low-resolution textures, flat/simple lighting, and block geometry are
the proposed visual approach. Exact colors, IDs, state mappings, and asset
licenses require review. This does not approve a specific material count.

## 5. Priorities and requirement candidates

| Priority | Item | Source/status | Observable proposed acceptance |
| --- | --- | --- | --- |
| P0 | Define export compatibility contract and target release | REQ-013/017/018 confirmed; export only, not implemented | Named release, subset, packaging, and fixture oracle are approved |
| P0 | Confirm modern-tablet matrix and rendering baseline | REQ-016 confirmed; exact matrix pending | Named devices/browsers and measurable acceptance targets are approved |
| P0 | Pin Babylon.js release and approve palette | Framework accepted; release and material mapping pending | Current release/license verified and material mapping approved |
| P1 | Chunked, bounded rendering | Candidate from this assessment | Fixture renders without one mesh/draw call per block and without loading an unbounded world |
| P1 | Robust touch and graphics recovery | Candidate from this assessment | Approved devices support required gestures and recover from pause/context loss or display an explicit error |
| P1 | Export diagnostics | REQ-013/017 confirmed; mechanisms pending | Unsupported snapshot materials/states fail explicitly and leave source data unchanged |

P0/P1 are proposed ordering, not owner-approved delivery commitments. No new
performance requirement has been promoted to Confirmed.

## 6. Behavior and boundaries

### Bedrock compatibility boundary

The linked map-item format is not a complete 3D world format (verified against
the wiki on 2026-12-12: map items are stored as separate numbered LevelDB
entries, not as the playable world). Bedrock world
compatibility requires a release-specific contract for world metadata, its
LevelDB variant, relevant chunk/subchunk records, and block palettes/states.
A standard LevelDB library or browser IndexedDB database is not automatically
binary-compatible with Bedrock's modified database implementation (verified:
Bedrock uses a Mojang-modified LevelDB with zlib compression support).

Keep three layers separate:

1. **Export interchange:** write approved Bedrock records using a verified codec
   and required world metadata. A packaged world and a raw database directory
   are different input/output choices; neither is approved yet.
2. **Runtime world:** bounded coordinates, material identifiers, relevant states,
   and session permissions. A normalized runtime view may help rendering but
   does not replace the required LevelDB interchange contract.
3. **Renderer:** chunk meshes, textures, visibility, and input. Neither a Babylon
   scene file, glTF export, nor custom JSON alone meets REQ-013.

A browser cannot simply use a native Node LevelDB binding or assume direct access
to a live Minecraft database. Compare a browser-compatible/WASM codec with an
offline or server-side conversion boundary. TypeScript remains the application
language; conversion placement, codec dependencies, and data movement need owner
approval. Avoid server upload by default until school-world privacy is reviewed.

**Proposed subset:** one approved dimension; static block geometry; approved
materials and necessary states. Entities, inventories, commands, redstone,
biomes, world generation, other dimensions, lighting simulation, and behavior
packs are not supported gameplay features in this proposal. Some metadata may
still be required for a valid Bedrock world; exclusion from gameplay is not
permission to omit records required by the selected compatibility contract.

The owner has settled direction: **export only**, planned under
[REQ-017](../requirements/REQ-017.md), **not implemented**. There is no planned
application importer. Opening the exported result in Minecraft for independent
verification is not importing it into this application.

### Export-only plan, not implemented

| Stage | Planned behavior | Dependencies / observable result |
| --- | --- | --- |
| Snapshot | An authorized user requests a consistent bounded application-world snapshot | World model and room permissions; source remains unchanged |
| Validate | Check extents, material IDs, states, and output limits before encoding | Approved palette/budgets; errors identify the offending data without private-data leakage |
| Map | Map application materials and states to the selected Bedrock palette | Exact release and state mapping; preserve door halves/orientation and log axis |
| Encode | Write required world metadata and supported chunk/subchunk records using a verified Bedrock-compatible LevelDB writer | Codec and conversion placement; generic database success is insufficient |
| Package | Assemble a new valid world; propose a downloadable `.mcworld` package | Packaging specification, filenames, archive limits, and temporary-output cleanup; packaging remains proposed |
| Deliver | Complete the export and hand the new file to the requesting user | Modern-tablet download/open behavior, cancellation/error UX; no overwritten world or partial success |
| Verify | Open independent output in the pinned Bedrock release and inspect supported geometry and states | Synthetic fixture oracle and test installation; not an application import feature |

Minimum future verification scenarios: every palette category; a chunk boundary;
negative coordinates if supported; paired doors and oriented logs; empty space;
unsupported state; excessive world extent; writer failure; canceled or interrupted
export; unauthorized request. Define consistent snapshot timing while other
players act. Do not silently drop unsupported data or announce compatibility
before encoding and packaging finish.

No exporter, download UI, codec, or Minecraft compatibility test exists yet.
Export is a planned later deliverable, not a prerequisite to implementing the
first browser scene unless the owner subsequently makes it one.

### Bedrock target-version evaluation

**Proposed default: one current stable Bedrock release when export implementation
is authorized. No exact version is selected or claimed most used.**

| Candidate | Adoption evidence available here | Export effort / fit |
| --- | --- | --- |
| Current stable | No current release-level usage dataset; newest does not establish highest adoption | Leading relevance-based proposal if a maintained writer and independent fixture are available |
| Maintained older stable | No evidence that intended users need it | Consider only if verified tooling materially simplifies export and current installations accept the output as tested |
| Legacy format chosen for simplicity | No modern-user requirement for it | Avoid solely to reduce record complexity; introduces version/upgrade compatibility risks |
| Preview/beta | Not a stable adoption baseline | Exclude from initial recommendation because target formats and availability may change |

The easiest defensible implementation is a **single verified release plus a
small palette and required records**, not speculative support for many versions.
Required metadata and block/state encoding cannot be skipped to simplify export.
Restricting initial world extent may reduce work, but arbitrary old-version
metadata is not a compatibility strategy.

Architecture verification must check exact official stable release information,
maintained writer support/licensing, required world records, and an independently
loadable synthetic fixture. If popularity data is unavailable, state that and
justify the exact version through stable availability and demonstrated feasibility.
Record the exact release in [the version decision](../decisions/product-bedrock-version.md)
only after verification and owner approval.

### Rendering proposal

- Chunk the world and cull interior opaque faces. Consider greedy meshing after a
  simple visible-face baseline; reserve instancing for suitable repeated objects.
- Separate opaque, transparent glass, and cutout foliage geometry. Face visibility
  must account for transparent neighbors; alpha ordering needs device validation.
- Use a small texture atlas or equivalent batching strategy and nearest-style
  filtering where appropriate. Include atlas padding to avoid texture bleeding.
- Bound draw distance and loaded chunks; limit pixel ratio and disable expensive
  shadows/postprocessing on the low-quality preset.
- Keep world decoding/meshing off the main thread where benchmarks justify it.
  Do not add a worker/WASM architecture before proving its need and feasibility.
- Treat touch navigation, UI focus, collision, resizing, pause/resume, and graphics
  context loss as game requirements to design, not automatic framework behavior.
- Room isolation must apply to world/chunk delivery as well as player actions.
  Do not publicly expose a school world because its renderer runs locally.

## 7. Verification proposal

No runtime, real-device, codec, or benchmark test has been run. All numeric
targets below are **proposed**, pending owner approval.

| Check | Setup and observable evidence | Requirement |
| --- | --- | --- |
| Visual review | Synthetic school-like scene contains every palette category; owner reviews block style and original assets | REQ-012/014 |
| Export fidelity, future implementation | Export an application snapshot to a new world, open in selected Bedrock release, inspect supported positions/states; verify source unchanged | REQ-013/017 |
| Invalid snapshot/export failure | Unsupported materials/states, oversized snapshots, encoding/packaging failure, and cancellation yield explicit diagnostics and no partial success claim | REQ-013/017 |
| Target-version evidence | Verify exact stable release and maintained writer support; use independent output/fixture checks rather than assume newest means most used | REQ-018 |
| Modern-tablet correctness | Lower-capability modern and current iPad on Safari; lower-capability modern and current Android tablet on Chrome; record model, OS, browser, GPU/backend, and input results | REQ-015/016 |
| Babylon.js benchmark | Record assets, chunk meshing, camera path, draw distance, resolution, material passes, bytes, frame distribution, and memory where measurable; compare alternatives only if needed | REQ-016 |
| Touch and recovery | No keyboard/mouse assumed; test multi-touch navigation, UI focus, resize, background/resume, and context loss where reproducible | REQ-016 |
| Private multiplayer | Two browser clients use the same permitted world; an uninvited client cannot fetch its session chunks | REQ-002/004 |

Proposed benchmark fixture: **128 x 128 x 64 possible block positions** with
synthetic buildings, grass, trees, and glass; document occupancy and visible-face
count so results are reproducible. Proposed chunk edge: **16 blocks**; compare
**32- and 64-block draw distances**, with a low-quality pixel-ratio cap of **1.5**.
These are benchmark settings, not approved map limits or actual school dimensions.

Proposed performance gate on every selected device: average **at least 30 FPS**
and **p95 frame interval no more than 33.3 ms** over a **120-second** scripted
traversal after warm-up, plus a **10-minute** sustained-use check for crashes and
thermal degradation. Record which preset passes. A device with graphics API
support but failing this gate is not certified. Capacity, memory, and initial
load budgets remain unapproved rather than guessed.

## 8. Dependencies, risks, and accountable roles

| Dependency/blocker | Responsible role | Mitigation / gate |
| --- | --- | --- |
| World packaging interpretation | Owner, coordinated by Product Planner | Export-only is confirmed; resolve Q-010/Q-011 packaging details before codec design |
| Bedrock release, required metadata, and supported block/state list | Multiplayer Architect + Gameplay Planner | Verify sources and create an independent synthetic fixture before compatibility claims |
| Tablet models, browser versions, and available test equipment | Experience Planner + owner | Resolve Q-006/Q-014 before compatibility commitments |
| Babylon.js release and license verification | Multiplayer Architect | Framework accepted; verify and pin the release separately |
| Palette and genre | Gameplay Planner + owner | Separate visual approval from gameplay-mechanics approval |
| School representation and asset/data rights | Safety and Privacy Planner | Use synthetic worlds and original assets until permission gates clear |
| Codec location and conversion privacy | Multiplayer Architect + Safety and Privacy Planner | Compare local/offline/server options without assuming upload permission |
| Test acceptance and pilot evidence | Delivery Planner | Integrate approved device and interchange gates into milestones |

No specialist conclusion is being replaced: their feature plans do not yet exist.
The Bedrock codec risk is independent of the rendering-engine choice and may
dominate technical feasibility.

## 9. Decisions and owner questions

- [Framework selection](../decisions/product-rendering-framework.md): Babylon.js
  accepted by the owner; release, graphics baseline, and benchmarks remain pending.
- [Bedrock subset proposal](../decisions/product-bedrock-subset.md): confirm
  packaging, release, and codec boundary; export-only direction is confirmed.
- [Target-version proposal](../decisions/product-bedrock-version.md): prefer one
  verified current stable release; no usage or ease-of-implementation claim is proven.
- [Open questions](../open-questions.md): Q-015 framework selection is resolved;
  Q-011 direction is resolved with packaging still open, and Q-014 is narrowed to
  modern tablets. No school/device/genre facts are invented.

## 10. Handoff and validation performed

Next bounded specialist assignment: **Multiplayer Architect** verifies the
Bedrock export-format interpretation, exact stable-release candidates, and
feasible writer boundaries, then writes its assigned plan with export stages
and an independent fixture specification. Do not implement export, an importer,
a codec, or services. Experience Planner specifies a modern-tablet matrix.
Babylon.js is already accepted; release/device verification is still required.

Execution-capable coordinator handoff:

1. Review requirements REQ-012 through REQ-018, export-only clarification, and
   explicit Babylon.js approval evidence.
2. Run `npm run requirements:generate` and `npm run requirements:check`.
3. Check relative documentation links and changed-file whitespace.
4. Commit the task with REQ-017 as planned/unimplemented export, REQ-018 as
   preliminary target-version evaluation, and REQ-013/016 clarification and
   framework approval. Include REQ-010 and distinguish prior pending work.

The generated requirements index currently does not include the seven new source
files; do not hand-edit it. This task's regeneration, executable validation, and
commit are pending coordinator action.

Suggested follow-up summary: `docs: approve Babylon.js and plan export-only Bedrock worlds`.
List REQ-013/016/017/018 as requirement clarification, approval, and planning,
record actual validation and evidence limitations, and include the required
Copilot co-author trailer. Prior documentation work is also still uncommitted;
the coordinator must review task boundaries before staging.

Validation performed here: read the project instructions, source requirements,
planning/decision conventions, and agent ownership; checked that all recommendations
and numeric targets remain proposed except for explicit owner-approved choices.
No sources were fetched and no commands,
regeneration, benchmarks, or commit were performed by this restricted agent.

Coordinator verification (2026-12-12): the execution-capable coordinator granted
`fetch` to the product, multiplayer, experience, and safety/privacy planner
configs; regenerated and checked the requirements index; and fetched the
external references recorded in section 2 (minecraft.wiki level/map formats,
the MDN WebGL2 baseline, the Babylon.js WebGL2 support page, and npm registry
metadata for all three engines). The sub-agent harness did not expose `fetch`
to the re-run Product Planner, so these fetches were performed by the
coordinator session and the planner's provisional framing is preserved. No
benchmarks, devices, codecs, or releases were tested or pinned.
