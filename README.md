# Goldberg Multiplayer Game

A planned browser-based multiplayer brick-world game: the Goldberg game.

**Status:** first playable version implemented ([REQ-019](docs/requirements/REQ-019.md)):
a single-player voxel walkabout with WASD movement and mouse look, extended with
gravity and jumping ([REQ-024](docs/requirements/REQ-024.md)) and in-session
block breaking ([REQ-025](docs/requirements/REQ-025.md)).
TypeScript and browser rendering are required, and Babylon.js is approved.
Group games for 2 to 8 players run on a local test server
([REQ-058](docs/requirements/REQ-058.md) to
[REQ-065](docs/requirements/REQ-065.md),
[the multiplayer PRD](docs/plans/multiplayer-prd.md)); hosting for real
use remains open. Players are animated teddy characters
([REQ-056](docs/requirements/REQ-056.md)), seen from behind after pressing V
([REQ-057](docs/requirements/REQ-057.md)). The Minecraft Bedrock export was
dropped on 2026-12-12.

## Run the first version

```sh
npm ci
npm run dev      # local dev server
npm run build    # production build in dist/
```

Open the printed local URL, click the scene, then walk with `W` `A` `S` `D`,
jump with `Space`, and look around with the mouse (`Esc` releases the
pointer). A left click breaks the piece under the crosshair, which is shown in a
lighter tint; a right
click places the piece shown in the picker bar
([REQ-030](docs/requirements/REQ-030.md)): `1`–`7` choose the size (1×1 to
2×4; `8` and `9` are 2×2 and 2×4 Duplo bricks; `0` steps through the
real slope bricks of 45°, 25° and 18° and the ridge bricks of the
[parts list](docs/parts.md), which fall towards you),
`Q`/`E` or the mouse wheel the material, and `R` rotates it. A white line frame previews where it will go.
Studs are drawn only near the player; the graphics quality follows the
average frame rate of the last minute, going to a low level without studs
on slow devices and back up when there is room
([REQ-070](docs/requirements/REQ-070.md)), and `G` (or `?quality=low` in the
address) switches it by hand ([REQ-031](docs/requirements/REQ-031.md)).
On phones and tablets a touch overlay appears instead
([REQ-034](docs/requirements/REQ-034.md)): the stick at the bottom left
walks, dragging anywhere else turns the view, the round buttons place,
break and jump, and the buttons under the piece bar change material, size
and rotation.
The button in the top left corner (or `F`) switches to fullscreen
([REQ-035](docs/requirements/REQ-035.md)). iPhone Safari cannot show web
pages in fullscreen; add the game to the home screen instead (Share → Add
to Home Screen), and it then opens without Safari's bars.
The house button beside it goes back to the main menu. The main menu
shows the version and build date and offers a newer version when one is
published; group games need the same version for everyone
([REQ-074](docs/requirements/REQ-074.md)). Raise `version` in
`package.json` before every push (`npm version patch
--no-git-tag-version`).
`V` (or the camera button on touch screens) switches between first person
and the camera behind your teddy ([REQ-057](docs/requirements/REQ-057.md)).
Phones start with the low graphics quality
([REQ-054](docs/requirements/REQ-054.md)).
`F3` (or `?debug=1`) shows a debug overlay with the frame rate, the
lowest frame rate of the last 60 seconds and the slowest frame with what
took the time in it ([REQ-032](docs/requirements/REQ-032.md)). Building
the world while walking is spread over frames so new areas do not make
the frame rate drop ([REQ-068](docs/requirements/REQ-068.md)).
`T`, the middle mouse button or the blue touch button throws a snowball or
a water bomb, as chosen in the start menu
([REQ-062](docs/requirements/REQ-062.md),
[REQ-063](docs/requirements/REQ-063.md)); where it lands a snow or water
tile stays ([REQ-066](docs/requirements/REQ-066.md)). In winter white snow plates lie
on lawns, trees and flat roofs ([REQ-064](docs/requirements/REQ-064.md));
you wade through them, slower than through water
([REQ-078](docs/requirements/REQ-078.md));
`?snow=` sets how much (0 to 3: a share of the studs, above 1 stacked
plates; default 1/6), and in group games the server sets it for everyone,
for example `SNOW=1.5 npm run server`
([REQ-071](docs/requirements/REQ-071.md)).
Walking on a named street shows its name at the bottom of the screen
until you leave it ([REQ-072](docs/requirements/REQ-072.md)).
The Goldberg water tower can be entered from the canopy in the south-west: a spiral
staircase of 106 steps leads to the windowed floor and the terrace on
top ([REQ-075](docs/requirements/REQ-075.md)).
`?season=summer` or `?season=winter` picks the season by hand (winter
also preselects the snowball battle).

Six gingerbread men roam the school yard
([REQ-087](docs/requirements/REQ-087.md)): they walk to the nearest
player, hold them for five seconds and then go for the next one. Five
hits with snowballs or water bombs break one; a new one comes after 30
seconds. In group games the host runs them for everyone.
Every game mode shows points ([REQ-091](docs/requirements/REQ-091.md)):
two for each hit on a player, one for each hit on a gingerbread man, a bonus point for
breaking a gingerbread man, and two points less when one holds you.
`?gingerbread=0` turns them off.

Toy cars stand at the school and along the streets
([REQ-094](docs/requirements/REQ-094.md)): `C` (or the car button, or Y on
a gamepad) gets in and out, and while driving you see everything from
above. `W`/`S` drive and reverse, `A`/`D` steer, the space bar is the
handbrake. There are twelve kinds of vehicles, from the small car to the
fire engine and the tank, and horses, cows and chickens to ride
([REQ-098](docs/requirements/REQ-098.md)). With `T` the tank shoots holes,
the fire engine sprays water and the police car throws
([REQ-101](docs/requirements/REQ-101.md)). Fast ones break walls, trees
and gingerbread men and fall apart after too many crashes
([REQ-096](docs/requirements/REQ-096.md),
[REQ-097](docs/requirements/REQ-097.md)); who drives slowly is pulled out
by the gingerbread men.

The game makes sounds ([REQ-106](docs/requirements/REQ-106.md)): `H`, or
the 📣 button on touch screens, is the horn of a car, the siren or the
animal's voice. The loudspeaker button at the top left, or `M`, mutes
everything and is remembered on the device. All sounds are calculated in
[src/sound/effects.ts](src/sound/effects.ts); there are no sound files.

The gear button in the start menu opens the settings
([REQ-067](docs/requirements/REQ-067.md)): language (German or English),
the debug display with the frame rate, the graphics quality
(automatic, high, low), and two sliders for the corner shading and the
sun shadows (high graphics only) from off to full
([REQ-077](docs/requirements/REQ-077.md),
[REQ-080](docs/requirements/REQ-080.md)). They are kept in the browser
on this device.

### Group games (test server)

After loading, a menu offers single player, creating a group game or
joining one with a six-digit code ([REQ-059](docs/requirements/REQ-059.md),
[REQ-061](docs/requirements/REQ-061.md)). Group games need the local test
server ([REQ-060](docs/requirements/REQ-060.md),
[decision](docs/decisions/multiplayer-local-test-server.md)):

```sh
npm run server   # ws://localhost:8787, games in memory only
```

The creator picks 2 to 8 players and 5 to 10 minutes and shares the code;
others type it in, or open the link from the waiting room's share
button ([REQ-085](docs/requirements/REQ-085.md)). The creator starts the
round with Start. A dropped connection, for example after switching apps
to share the link, reconnects on its own; the server keeps the player's
place for two minutes ([REQ-086](docs/requirements/REQ-086.md)). Everyone sees
the others as teddies in their own colour and the bricks they build and
break. Every hit on a player with a snowball or water bomb gives the
thrower two points; there are no lives, everyone plays until the time is up. Then a
ranking shows each player's points ([REQ-065](docs/requirements/REQ-065.md)).
There is no chat. A tablet in the same network can join a test server on
the developer's computer through the game's address there, or with
`?server=ws://<address>:8787`.

For tests over the internet the server can run on Render's free plan
([REQ-084](docs/requirements/REQ-084.md),
[decision](docs/decisions/multiplayer-render-test-hosting.md)):

1. In the Render dashboard choose **New → Blueprint** and this
   repository; [render.yaml](render.yaml) sets up the free web service
   (only the GitHub Pages copy may connect, `ALLOWED_ORIGINS`).
2. Copy the service's address and enter it as `wss://<name>.onrender.com`
   in the GitHub repository under Settings → Secrets and variables →
   Actions → **Variables** as `GAME_SERVER`.
3. Push or rerun the Pages workflow. The Pages copy then connects to that
   server; `?server=` still overrides it. A sleeping free server takes
   about a minute to wake, and the game says so.

When the game needs a newer server, the waiting room says so
([REQ-092](docs/requirements/REQ-092.md)). Server changes on `main`
redeploy it on their own ([REQ-093](docs/requirements/REQ-093.md),
[workflow](.github/workflows/server-deploy.yml)) once the service's
deploy hook (Render: Settings → Deploy Hook) is stored as the
repository secret `RENDER_DEPLOY_HOOK_URL` (Settings → Secrets and
variables → Actions → Secrets). By hand:

```sh
npm run server:deploy   # hook from RENDER_DEPLOY_HOOK_URL or .env.local
```

Pull requests are checked by [the CI workflow](.github/workflows/ci.yml)
([REQ-099](docs/requirements/REQ-099.md)), which also plays the built game
in a browser (`npm run smoke` after `npm run build`). Tickets, milestones
and the way to a merge are in [docs/workflow.md](docs/workflow.md).

A GitHub Actions workflow ([.github/workflows/pages.yml](.github/workflows/pages.yml),
[REQ-033](docs/requirements/REQ-033.md)) runs all checks and publishes the
GitHub Pages site on every push to `main`. The site always holds two
versions ([REQ-102](docs/requirements/REQ-102.md)): the last release at its
address, and the newest `main` as the pre-release version under
`/preview/`. The start menu switches between them;
[docs/workflow.md](docs/workflow.md#releases) says how to release. To turn it on,
choose **GitHub Actions** under the repository's Settings → Pages → Source.
The page is public to anyone with its address, so check first that the map
may be shown publicly. To try the same build locally:
`npm run build -- --base=./ && npm run preview`.
Changes are not saved; reloading restores
the map. The lowest brick cannot be broken. The world is built from toy-brick voxels at the scale of a figure
4 bricks tall ([REQ-026](docs/requirements/REQ-026.md)): 1×1 bricks
(8 × 8 × 9.6 mm proportions) and 1×1 plates a third as high
([REQ-028](docs/requirements/REQ-028.md)), each with a stud on top. Grass,
streets, and the yard are plates on two gravel-grey or earth plates. Pieces
come in 1×1 to 2×4 studs ([REQ-029](docs/requirements/REQ-029.md)), and a
click removes the whole piece.

The game opens the real Goldberg area
([REQ-036](docs/requirements/REQ-036.md)): the whole Goldberg, the land
enclosed by the A81, Böblinger Straße, Neckarstraße and Mahdentalstraße
(about 1.9 km²), is built in toy bricks with every building of the
state's 3D building model, the terrain heights and the streets, paths,
grass, sports pitches, playgrounds and sand of the open data
([REQ-047](docs/requirements/REQ-047.md)). The game starts at the school;
the toy-brick tiles around the player load while walking.
Each building part keeps its own heights, pitched roofs follow the roof
surfaces of the data in courses of real slope bricks, and wall and roof colours
show the building's use ([REQ-041](docs/requirements/REQ-041.md)). Around it the surroundings
continue to about 4 km in each direction in Duplo bricks: terrain, streets,
fields, forests, water and every building as a solid block, loaded as you
approach and climbed one Duplo brick at a time
([REQ-038](docs/requirements/REQ-038.md)). These are 2 × 2 and 2 × 4 Duplo
bricks of the usual Duplo size (each Duplo stud covers 2 × 2 toy studs, a
Duplo brick is two toy bricks high). Near the player you can take them out
and put new ones in with keys 8 and 9, and stack toy bricks of at least
2 × 2 studs on their studs; changes are not saved between visits
([REQ-040](docs/requirements/REQ-040.md)). Both parts
show more landscape types from the same data
([REQ-039](docs/requirements/REQ-039.md)): streets, paving, sports
surfaces, water and rails are flat tiles without studs; ponds, pools and
streams are water one brick deep that you can wade through slowly;
forests, parks, orchards, tree rows and single trees grow trees of trunk
and crown that you can walk under, scrub and allotments grow bushes; and
meadows, garden beds, flower beds, building sites and railway tracks
have their own plates. Trees inside areas stand on an approximate grid,
not at their surveyed places. There are 10 m of ground below the lowest point to dig into
([REQ-023](docs/requirements/REQ-023.md)). Near the player everything is
made of pieces; farther away the world is drawn as Duplo blocks and
then as big boxes, which keeps large maps fast
([REQ-037](docs/requirements/REQ-037.md)). The earlier hand-made map with
two buildings ([REQ-020](docs/requirements/REQ-020.md),
[REQ-021](docs/requirements/REQ-021.md)) is still available with
`?map=goldberg`.

### Map data

The Goldberg area is built from open data, not from Google or Bing maps,
whose terms forbid deriving data from their imagery:

- terrain heights: digital terrain model DGM1, © LGL, www.lgl-bw.de
  (Datenlizenz Deutschland);
- buildings: 3D building model LoD2, © LGL, www.lgl-bw.de (Datenlizenz
  Deutschland);
- ground features: © OpenStreetMap contributors (ODbL).

[scripts/import-area.ts](scripts/import-area.ts) turns the downloads into
[maps/goldberg-area/](maps/goldberg-area) and
[scripts/import-surroundings.ts](scripts/import-surroundings.ts) into
[maps/goldberg-surroundings/](maps/goldberg-surroundings) (see their
READMEs for the licences);
[scripts/import-region.ts](scripts/import-region.ts) derives the
toy-brick region from the boundary roads.
[maps/goldberg-area.yaml](maps/goldberg-area.yaml) records the centre, the
import options and the building details. `npm run map:generate` writes
the toy-brick tiles and the surroundings tiles (each about 1 minute,
skipped while their sources are unchanged). The game shows the attribution in the bottom
corner.

### Editing the map

Every `maps/*.yaml` file is compiled to a compact, gzip-compressed binary
the game loads ([REQ-022](docs/requirements/REQ-022.md)):

```sh
npm run map:generate   # compile maps/*.yaml -> public/maps/ (area map in tiles)
npm run map:check      # verify the compiled maps are up to date
```

The hand-made map in [maps/goldberg.yaml](maps/goldberg.yaml) works as
follows.
Coordinates in the YAML are real-world meters; the compiler converts them to
studs and plate layers (1 stud ≈ 0.365 m, 1 brick ≈ 0.44 m = 3 plates). The
`ground.underlay` table sets which plate lies under each surface type, and
the `pieces` table sets how each material is split into pieces: `large`
(2×4 first, used for streets and the sports field), `single` (1×1, used for
gravel), or `mixed` (a staggered mix of all sizes, the default). The layout
is deterministic, so the same YAML always gives the same pieces. Buildings are declared
with a footprint and floor count (7 bricks per floor); the compiler generates
walls, window ribbons, and roofs. `npm run dev` and `npm run build`
compile the map automatically.

## Project brief

The intended players are young people, possibly minors, playing in private,
invite-only groups. The game is the Goldberg game; it references no real
institution and does not reproduce real branding or real people.

Documentation is in English. A German-first game interface is a proposal to
evaluate during planning, not an approved requirement.

The visual direction is a brick-toy (LEGO-like) world with toy-brick voxel
dimensions; later characters get minifigure dimensions with an original design
([REQ-026](docs/requirements/REQ-026.md), [REQ-027](docs/requirements/REQ-027.md)).
It replaced the earlier Minecraft-like look on 2026-12-12. It uses a small
initial material set for walls, windows, doors, roofs, trees, and grass, and
does not authorize LEGO or Minecraft names, logos, assets, or the trademarked
minifigure shape.

A Minecraft Bedrock export was planned earlier and dropped by the owner on
2026-12-12; the game stays with toy bricks
([decision](docs/decisions/product-no-minecraft-export.md)).

Use fictional characters and placeholder locations. Do not collect player
information or publish real floor plans as part of discovery.

## What is decided, and what is open?

Confirmed:

- A web multiplayer game.
- Named the Goldberg game; no real institution is referenced (REQ-003).
- Young players (possibly minors) in private, invite-only groups.
- English project documentation.
- Documentation and planning agents before application implementation.
- Brick-toy look with toy-brick voxel dimensions and minifigure-scale
  characters, with a small building/landscape material set.
- A TypeScript application rendered in the browser.
- A 3D-framework evaluation prioritizing broad tablet compatibility.
- Babylon.js as the rendering framework, targeting modern tablets.
- Animated teddy characters of minifigure size and a camera behind them.
- Group games with a six-digit code, no chat, rounds of 5 to 10 minutes
  with water bombs (snowballs in winter) and a hit ranking.
- German-first interface (REQ-007) and data minimisation (REQ-008).

Open:

- Hosting for group games beyond the local test server, learning goals.
- Age range, group size, session length, and supervision arrangements.
- Fidelity of the map and permission to use any real-world assets.
- Identity, invitations, moderation, communication, and data retention.
- Supported devices, accessibility targets, architecture, budget, and hosting.
- Exact material palette, Babylon.js package release, and tablet model matrix.

Use [the generated requirements index](docs/requirements.md) to select relevant
[individual requirements](docs/requirements) with metadata and acceptance
criteria. See [open questions](docs/open-questions.md) for discovery blockers and
[decision records](docs/decisions/README.md) for proposals
and approved decisions.

## Preliminary 3D-framework evaluation

[The product plan](docs/plans/product.md) compares **Babylon.js**, **Three.js**,
and **PlayCanvas**. The owner has approved **Babylon.js**. A WebGL2 baseline
rather than mandatory WebGPU remains a recommendation, not an approved device
certification. The comparison remains documented as selection rationale.

The framework is **approved but not benchmarked or installed**. Current releases and
source documentation still need verification, followed by tests on actual
iPadOS/Safari and Android/Chrome tablets.

## Planning agents

Workspace custom agents live in [.github/agents](.github/agents). They plan and
write documentation; they do not implement the game or provision services.

| Agent | Responsibility | Main output |
| --- | --- | --- |
| [Product Planner](.github/agents/product-planner.agent.md) | Scope, requirements, dependencies, and approval gates | Requirements and planning overview |
| [Gameplay Planner](.github/agents/gameplay-planner.agent.md) | Genre options, core loop, Goldberg setting, and progression | Gameplay feature plan |
| [Multiplayer Architect](.github/agents/multiplayer-architect.agent.md) | Rooms, invitations, synchronization, persistence, and operations | Multiplayer feature plan |
| [Experience Planner](.github/agents/experience-planner.agent.md) | Player journeys, German UI proposal, devices, and accessibility | Experience feature plan |
| [Safety and Privacy Planner](.github/agents/safety-privacy-planner.agent.md) | Child safety, abuse prevention, data minimization, and permissions | Safety and privacy feature plan |
| [Delivery Planner](.github/agents/delivery-planner.agent.md) | Milestones, acceptance tests, release gates, and risks | Delivery feature plan |

### Use in VS Code

1. Open this repository with GitHub Copilot enabled and the Copilot chat harness.
2. Open **Chat: Open Customizations**, then **Agents**, and confirm the six
   workspace agents are listed. Select one in the chat agent selector.
3. Start with **Product Planner**:
   > Review the project brief and open questions. Propose a bounded MVP and
   > document requirements. Keep unapproved choices proposed; do not write code.
4. Run **Gameplay Planner** next to compare game directions. Ask the project
   owner to approve a direction before dependent plans assume it.
5. Use the multiplayer, experience, and safety/privacy agents for their plans.
   Early exploration can happen before genre approval, but dependent conclusions
   must stay conditional. Run agents sequentially when their decisions depend
   on one another.
6. Use **Delivery Planner** to connect the plans to testable milestones. Return
   to **Product Planner** to reconcile requirements and request owner approval.

Example specialist prompt:

> Plan your feature area using AGENTS.md and docs/plans/README.md. Write your
> assigned feature plan and proposed decision records. Include alternatives,
> requirement candidates, acceptance tests, dependencies, and unresolved questions.
> Stop before implementation.

Agent files are reusable configurations, not evidence that the plans have
already been executed. If an agent is not listed, check the file errors in the
customization editor and that the active harness supports Copilot custom agents.

## AI-assisted development workflow

1. **Discover:** establish user needs and constraints; record uncertainties.
2. **Propose:** compare viable options and document trade-offs.
3. **Approve:** the project owner approves scope and material decisions. Obtain
   qualified legal/privacy review where applicable.
4. **Implement later:** work in small, reviewable changes against approved
   requirements, with tests and documentation updated together.
5. **Verify:** demonstrate acceptance criteria, multiplayer failure handling,
   accessibility, and safety before a supervised pilot or release.
6. **Commit each completed task:** review and validate changes, then create a
   focused local commit with a fitting summary and the requirement IDs delivered.
   Split a request with several tasks into one commit per task.
   Distinguish planning work from implemented game behavior. Documentation-only
   agents hand off to an execution-capable coordinator for committing; run their
   tasks sequentially. Do not push without explicit authorization.

Shared agent rules are in [AGENTS.md](AGENTS.md). Feature-plan ownership and
the output format are in [the planning guide](docs/plans/README.md).

## Requirements tooling

Requirements live in separate Markdown files with YAML frontmatter. Their compact
index is generated by a TypeScript script running through tsx.

With Node.js 22 or newer and npm:

```sh
npm ci
npm run requirements:generate
npm run requirements:check
npm run typecheck
npm test
```

Follow [the requirement authoring guide](docs/requirements-guide.md) when adding
or changing requirements. Commit source files and regenerated output together;
do not edit the index manually.

These commands validate documentation tooling, not a game application. The
architecture plan will define application commands once the remaining stack
choices are approved.
No live services, accounts, secrets, or paid resources are needed for planning.

## License

The code is released under the [MIT License](LICENSE). The map data in
[maps/goldberg-area/](maps/goldberg-area) and
[maps/goldberg-surroundings/](maps/goldberg-surroundings) keeps its own licences (LGL
Datenlizenz Deutschland and OpenStreetMap ODbL). The MIT License does not grant
rights to any third-party names, logos or assets
(LEGO, Minecraft), which the project does not include.
