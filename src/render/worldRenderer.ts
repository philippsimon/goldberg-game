/**
 * World renderer with distance levels and streaming (REQ-025, REQ-031,
 * REQ-037).
 *
 * - near chunks: full piece faces, plus studs within `studDistance`;
 * - mid tiles: Duplo-size boxes, leaving out chunks drawn near;
 * - far tiles: big boxes, leaving out mid tiles that are drawn.
 *
 * Meshes are built a few per frame, nearest first. A finer mesh is built
 * before the coarser one leaves its area out, and removed only after the
 * coarser one covers it again, so no holes open while walking.
 */

import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';

import { chunkAt, CHUNK_SIZE, isLegoChunk, type VoxelWorld } from '../map/model.ts';
import { TOWER_REACH } from '../map/waterTower.ts';
import {
  affectedChunks,
  buildChunkGeometry,
  buildStudGeometry,
  type ChunkGeometry,
  pushStud,
} from './chunkMesh.ts';
import { BLOCK_IDS, hasStuds } from '../map/blocks.ts';
import {
  DUPLO_PLATES,
  DUPLO_STUD_PITCH,
  DUPLO_STUDS,
  duploTreeLevels,
} from '../map/surroundings.ts';
import { PLATE_HEIGHT } from '../map/scale.ts';
import type { SurroundingsWorld } from '../map/surroundingsWorld.ts';
import {
  addChunkTops,
  buildCoarseGeometry,
  type CoarseSource,
  type ColumnTops,
  columnSource,
  createColumnTops,
  pushBox,
  updateColumnTops,
} from './coarseMesh.ts';
import {
  FAR_FACTOR,
  FAR_TILE,
  HORIZON_FACTOR,
  HORIZON_TILE,
  type LevelDistances,
  MID_FACTOR,
  MID_TILE,
  type Square,
  squaresWithin,
} from './levels.ts';
import { combinedSource } from './surroundingsSource.ts';
import { AtlasPlugin, STUD_LIFT_ATTRIBUTE } from './atlasPlugin.ts';
import { createAtlasMaterial } from './textures.ts';
import { createTowerModel } from './towerModel.ts';

/**
 * Half see-through blue water (REQ-083), drawn from both sides so it
 * also shows from under the surface.
 */
export function createWaterMaterial(scene: Scene): StandardMaterial {
  const m = new StandardMaterial('waterMat', scene);
  m.diffuseColor = new Color3(0.2, 0.5, 0.9);
  m.emissiveColor = new Color3(0.03, 0.08, 0.16);
  m.specularColor = new Color3(0.5, 0.5, 0.5);
  m.specularPower = 64;
  m.alpha = 0.55;
  m.backFaceCulling = false;
  m.freeze();
  return m;
}

/**
 * Upload geometry into a new mesh, or return null if empty. Water faces
 * (REQ-083) go into a child mesh with `waterMaterial`.
 */
export function meshFrom(
  name: string,
  geo: ChunkGeometry,
  material: StandardMaterial,
  scene: Scene,
  waterMaterial?: StandardMaterial,
): Mesh | null {
  const water = geo.water && geo.water.indices.length > 0 && waterMaterial ? geo.water : null;
  if (geo.indices.length === 0) return water ? plainMeshFrom(`${name}_water`, water, waterMaterial!, scene) : null;
  const mesh = plainMeshFrom(name, geo, material, scene);
  if (water) plainMeshFrom(`${name}_water`, water, waterMaterial!, scene).parent = mesh;
  return mesh;
}

function plainMeshFrom(name: string, geo: ChunkGeometry, material: StandardMaterial, scene: Scene): Mesh {
  const mesh = new Mesh(name, scene);
  const data = new VertexData();
  // Typed arrays: half the memory of number arrays (REQ-089).
  data.positions = new Float32Array(geo.positions);
  data.normals = new Float32Array(geo.normals);
  data.uvs = new Float32Array(geo.uvs);
  data.indices = geo.positions.length / 3 < 65536 ? new Uint16Array(geo.indices) : new Uint32Array(geo.indices);
  // Corner shading (REQ-077) as vertex colours.
  if (geo.colors) data.colors = new Float32Array(geo.colors);
  data.applyToMesh(mesh);
  if (geo.lift) mesh.setVerticesData(STUD_LIFT_ATTRIBUTE, new Float32Array(geo.lift), false, 1);
  // The graphics card holds the vertices; no copy stays in memory
  // (REQ-089). After a lost graphics context, rebuildAll() makes them anew.
  mesh.geometry?.clearCachedData();
  mesh.material = material;
  mesh.isPickable = false;
  mesh.doNotSyncBoundingInfo = true;
  mesh.freezeWorldMatrix();
  return mesh;
}

/** A built coarse tile: its mesh and the finer parts it leaves out. */
interface CoarseTile {
  mesh: Mesh | null;
  /** Sorted keys of the finer squares left out, joined. */
  signature: string;
  skipped: Set<string>;
}

/** One coarse distance level: square tiles of boxes `factor` studs wide. */
interface CoarseLevel {
  name: string;
  tile: number;
  factor: number;
  /** Studs within which its tiles are drawn (Infinity: everywhere). */
  radius: () => number;
  tiles: Map<string, CoarseTile>;
  dirty: Set<string>;
}

/** Proposed per-frame build budgets that keep walking smooth. */
const NEAR_BUILDS_PER_FRAME = 2;
const STUD_BUILDS_PER_FRAME = 2;
const COARSE_BUILDS_PER_FRAME = 1;
/**
 * Proposed time per frame for building meshes and column tops, ms: work
 * past it waits for the next frame, so chunks arriving together while
 * walking no longer stall one frame (slow devices take several times
 * longer per piece of work). The first near chunk of a frame is always
 * built, and the coarse levels get a turn at least every few frames.
 */
export const FRAME_BUILD_MS = 4;
/** Frames the coarse levels may wait behind near chunks at most. */
const COARSE_MAX_WAIT = 6;
/**
 * Proposed (REQ-082): while a chunk within URGENT_DISTANCE studs (about
 * 23 m) still shows coarse, near chunks get URGENT_BUILD_MS per frame and
 * up to URGENT_BUILDS, so the player's surroundings fill in quickly.
 */
export const URGENT_DISTANCE = 64;
export const URGENT_BUILD_MS = 12;
const URGENT_BUILDS = 4;
/** Seconds of movement the near chunk order looks ahead (REQ-082). */
export const LOOK_AHEAD_S = 1.5;
/** Look-ahead at most this far, studs. */
const LOOK_AHEAD_MAX = 48;

/**
 * Order of near chunks to build (REQ-082): by distance to the point the
 * player reaches in LOOK_AHEAD_S at velocity (vx, vz), so chunks ahead
 * come before those behind. `centre` gives a chunk's centre.
 */
export function buildOrder<T extends Square>(
  squares: T[],
  x: number,
  z: number,
  vx: number,
  vz: number,
  centre: (s: T) => [number, number],
): T[] {
  let ax = vx * LOOK_AHEAD_S;
  let az = vz * LOOK_AHEAD_S;
  const len = Math.hypot(ax, az);
  if (len > LOOK_AHEAD_MAX) {
    ax *= LOOK_AHEAD_MAX / len;
    az *= LOOK_AHEAD_MAX / len;
  }
  if (len < 1) return squares;
  const tx = x + ax;
  const tz = z + az;
  const d = new Map(squares.map((s) => {
    const [cx, cz] = centre(s);
    return [s, Math.hypot(cx - tx, cz - tz)] as const;
  }));
  return [...squares].sort((a, b) => d.get(a)! - d.get(b)!);
}

/** Proposed distances of the surroundings levels (REQ-038), studs. */
export interface SurroundingsDistances {
  /** Big boxes (FAR_FACTOR) within this distance. */
  far: number;
  /** Horizon boxes (HORIZON_FACTOR) up to the view distance. */
  view: number;
}

export class WorldRenderer {
  private readonly near = new Map<string, Mesh | null>();
  /** The water tower's model from afar and its chunks (REQ-079). */
  private readonly tower: { model: TransformNode; keys: Square[]; x: number; z: number } | null;
  private readonly studs = new Map<string, Mesh | null>();
  /** Duplo studs on surroundings cells near the player, per mid tile. */
  private readonly duploStuds = new Map<string, { mesh: Mesh | null; signature: string }>();
  private readonly surroundings: SurroundingsWorld | null;
  private readonly levels: CoarseLevel[];
  private readonly tops: ColumnTops;
  private readonly source: CoarseSource & {
    ready?: (gx: number, gz: number, size: number, factor: number) => boolean;
  };
  /** Near chunks to build again in place (shading changed, REQ-080). */
  private restyle: string[] = [];
  /** Last position and smoothed velocity, for the build order (REQ-082). */
  private motion = { x: NaN, z: NaN, t: 0, vx: 0, vz: 0 };
  /** Arrived toy-brick chunks whose column tops are still to be added. */
  private readonly pendingTops = new Map<string, [number, number]>();
  /** Frames the coarse levels waited for time (see FRAME_BUILD_MS). */
  private coarseWait = 0;
  /** Clock for the frame budget (replaceable in tests). */
  now: () => number = () => performance.now();
  /** Side of the whole map (with surroundings), studs. */
  private readonly extent: number;
  /** Offset of the voxel world in the map grid, studs. */
  private readonly offset: number;
  private readonly material: StandardMaterial;
  /** Half see-through water of near chunks (REQ-083). */
  private readonly waterMaterial: StandardMaterial;
  /** Plain colours without seam lines, for the coarse levels. */
  private readonly plainMaterial: StandardMaterial;
  /** Studs that sink into their top faces with distance (REQ-031). */
  private readonly studMaterial: StandardMaterial;
  private readonly studPlugin: AtlasPlugin;
  /**
   * Horizontal distance (studs) within which chunks show studs; they
   * sink smoothly over its outer half.
   */
  studDistance: number;
  /** False on the low quality level: no studs at all. */
  studsEnabled = true;
  distances: LevelDistances;
  surroundingsDistances: SurroundingsDistances;

  constructor(
    private readonly scene: Scene,
    private readonly world: VoxelWorld,
    options: {
      studDistance: number;
      distances: LevelDistances;
      surroundings?: SurroundingsWorld;
      surroundingsDistances?: SurroundingsDistances;
    },
  ) {
    this.studDistance = options.studDistance;
    this.distances = options.distances;
    this.surroundingsDistances = options.surroundingsDistances ?? { far: 900, view: 2600 };
    this.material = createAtlasMaterial(scene).material;
    // The atlas material never changes: skip per-frame shader checks.
    this.material.freeze();
    this.waterMaterial = createWaterMaterial(scene);
    this.plainMaterial = createAtlasMaterial(scene, true).material;
    this.plainMaterial.freeze();
    // Not frozen: the stud fade follows the player every frame.
    const studs = createAtlasMaterial(scene, false, true);
    this.studMaterial = studs.material;
    this.studPlugin = studs.plugin;
    this.tops = createColumnTops(world);
    const t = world.waterTower;
    if (t) {
      const keys: Square[] = [];
      const ci = (x: number) => Math.floor((x + world.sizeX / 2) / CHUNK_SIZE);
      const cj = (z: number) => Math.floor((z + world.sizeZ / 2) / CHUNK_SIZE);
      for (let j = cj(t.z - TOWER_REACH); j <= cj(t.z + TOWER_REACH); j++) {
        for (let i = ci(t.x - TOWER_REACH); i <= ci(t.x + TOWER_REACH); i++) keys.push({ i, j, key: `${i},${j}`, distance: 0 });
      }
      this.tower = { model: createTowerModel(scene, t), keys, x: t.x, z: t.z };
    } else {
      this.tower = null;
    }
    const sur = options.surroundings;
    this.surroundings = sur ?? null;
    this.source = sur ? combinedSource(this.tops, sur, world) : columnSource(this.tops, world);
    this.extent = sur ? sur.size : world.sizeX;
    this.offset = (this.extent - world.sizeX) / 2;
    const level = (name: string, tile: number, factor: number, radius: () => number) => ({
      name,
      tile,
      factor,
      radius,
      tiles: new Map<string, CoarseTile>(),
      dirty: new Set<string>(),
    });
    const mid = () => Math.max(this.distances.mid, this.distances.near);
    this.levels = sur
      ? [
          level('mid', MID_TILE, MID_FACTOR, mid),
          level('far', FAR_TILE, FAR_FACTOR, () => this.surroundingsDistances.far),
          level('horizon', HORIZON_TILE, HORIZON_FACTOR, () => this.surroundingsDistances.view),
        ]
      : [
          level('mid', MID_TILE, MID_FACTOR, mid),
          // Without surroundings the far level covers the whole map.
          level('far', FAR_TILE, FAR_FACTOR, () => Infinity),
        ];
  }

  /**
   * Chunks within `radius` studs of (x, z), nearest first: the grid's,
   * plus those of the Duplo surroundings (REQ-040) in the same numbering.
   */
  private chunksWithin(x: number, z: number, radius: number): Square[] {
    const { world } = this;
    if (!this.surroundings) return squaresWithin(world.sizeX, world.sizeZ, CHUNK_SIZE, x, z, radius);
    const shift = this.offset / CHUNK_SIZE;
    return squaresWithin(this.extent, this.extent, CHUNK_SIZE, x, z, radius).map((s) => {
      const i = s.i - shift;
      const j = s.j - shift;
      return { i, j, key: `${i},${j}`, distance: s.distance };
    });
  }

  /** Key of the near chunk holding map grid column gx, gz. */
  private chunkKeyOf(gx: number, gz: number): string {
    return `${Math.floor((gx - this.offset) / CHUNK_SIZE)},${Math.floor((gz - this.offset) / CHUNK_SIZE)}`;
  }

  /** Key of the level-k square holding a finer square (k - 1; -1 = chunk). */
  private parentKey(k: number, key: string): string {
    const [i, j] = key.split(',').map(Number) as [number, number];
    const small = k === 0 ? CHUNK_SIZE : this.levels[k - 1]!.tile;
    const shift = k === 0 ? this.offset : 0;
    const size = this.levels[k]!.tile;
    return `${Math.floor((i * small + shift) / size)},${Math.floor((j * small + shift) / size)}`;
  }

  /**
   * Bring meshes in line with the player position. `unlimited` builds
   * everything at once (start-up); otherwise a few meshes per frame.
   */
  update(x: number, z: number, unlimited = false): void {
    const { world } = this;
    const budget = (n: number) => (unlimited ? Infinity : n);
    const start = this.now();
    let frameMs = FRAME_BUILD_MS;
    const late = () => !unlimited && this.now() - start > frameMs;
    this.track(x, z, start);
    const nearWanted = this.chunksWithin(x, z, this.distances.near);
    // The water tower's chunks go near together, so it is never drawn
    // half as bricks and half as columns (REQ-079).
    const tower = this.tower;
    const towerNear = tower !== null && Math.hypot(x - tower.x, z - tower.z) <= this.distances.near + TOWER_REACH;
    if (tower && towerNear) {
      const have = new Set(nearWanted.map((s) => s.key));
      for (const s of tower.keys) if (!have.has(s.key)) nearWanted.push(s);
    }
    const nearSet = new Set(nearWanted.map((s) => s.key));
    const wantedLists = this.levels.map((L) =>
      squaresWithin(this.extent, this.extent, L.tile, x, z, L.radius()),
    );
    const wanted = wantedLists.map((list) => new Set(list.map((s) => s.key)));

    // 1. Near chunks, those ahead of the player first (REQ-082).
    // Duplo chunks exist once their tiles are loaded (REQ-040).
    const missing = nearWanted.filter((s) => !this.near.has(s.key) && chunkAt(world, s.i, s.j));
    const urgent = missing.some((s) => s.distance <= URGENT_DISTANCE);
    if (urgent) frameMs = URGENT_BUILD_MS;
    const perFrame = urgent ? URGENT_BUILDS : NEAR_BUILDS_PER_FRAME;
    let builds = budget(perFrame);
    const order = buildOrder(missing, x, z, this.motion.vx, this.motion.vz, (s) => [
      s.i * CHUNK_SIZE - world.sizeX / 2 + CHUNK_SIZE / 2,
      s.j * CHUNK_SIZE - world.sizeZ / 2 + CHUNK_SIZE / 2,
    ]);
    for (const s of order) {
      if (builds-- <= 0) break;
      // The first one of a frame is always built.
      if (builds < perFrame - 1 && late()) break;
      this.near.set(
        s.key,
        meshFrom(`chunk_${s.key}`, buildChunkGeometry(world, s.i, s.j), this.material, this.scene, this.waterMaterial),
      );
    }

    frameMs = FRAME_BUILD_MS;

    // Chunks whose shading changed, in place, a few per frame.
    while (this.restyle.length > 0 && !late()) {
      const key = this.restyle.pop()!;
      if (!this.near.has(key)) continue;
      const [cx, cz] = key.split(',').map(Number) as [number, number];
      this.near.get(key)?.dispose();
      this.near.set(key, meshFrom(`chunk_${key}`, buildChunkGeometry(world, cx, cz), this.material, this.scene, this.waterMaterial));
    }

    // The tower's model shows until all its chunks are drawn near.
    if (tower) {
      const bricks = towerNear && tower.keys.every((s) => this.near.has(s.key));
      tower.model.setEnabled(!bricks);
    }

    // Column tops of arrived chunks, a few per frame.
    for (const [key, [cx, cz]] of this.pendingTops) {
      if (late()) break;
      this.pendingTops.delete(key);
      addChunkTops(this.tops, this.world, cx, cz);
      this.coarseDirty(cx, cz);
    }

    // 2. Coarse levels leave out the finer squares that are built.
    // Behind near chunks and tops, but never for long.
    let coarseTurn = !late() || this.coarseWait >= COARSE_MAX_WAIT;
    let coarseBuilt = false;
    let coarseWanted = false;
    this.levels.forEach((L, k) => {
      builds = budget(COARSE_BUILDS_PER_FRAME);
      const finerSize = k === 0 ? CHUNK_SIZE : this.levels[k - 1]!.tile;
      const per = L.tile / finerSize;
      const finerBuilt = (key: string) =>
        k === 0 ? nearSet.has(key) && this.near.has(key) : wanted[k - 1]!.has(key) && this.levels[k - 1]!.tiles.has(key);
      for (const s of wantedLists[k]!) {
        const skipped = new Set<string>();
        // Finer squares of this tile (chunks: shifted into the voxel world).
        const shift = k === 0 ? this.offset / CHUNK_SIZE : 0;
        for (let j = s.j * per - shift; j < (s.j + 1) * per - shift; j++) {
          for (let i = s.i * per - shift; i < (s.i + 1) * per - shift; i++) {
            const key = `${i},${j}`;
            if (finerBuilt(key)) skipped.add(key);
          }
        }
        const signature = [...skipped].sort().join(';');
        const tile = L.tiles.get(s.key);
        if (tile && tile.signature === signature && !L.dirty.has(s.key)) continue;
        if (this.source.ready && !this.source.ready(s.i * L.tile, s.j * L.tile, L.tile, L.factor)) {
          continue;
        }
        coarseWanted = true;
        if (!coarseTurn || builds-- <= 0) break;
        coarseBuilt = true;
        // One guaranteed build per turn; the rest only within the time.
        coarseTurn = !late();
        L.dirty.delete(s.key);
        const keyOf =
          k === 0
            ? (gx: number, gz: number) => this.chunkKeyOf(gx, gz)
            : (gx: number, gz: number) =>
                `${Math.floor(gx / finerSize)},${Math.floor(gz / finerSize)}`;
        const geo = buildCoarseGeometry(this.source, s.i * L.tile, s.j * L.tile, L.tile, L.factor, (gx, gz) =>
          skipped.has(keyOf(gx, gz)),
        );
        // Tree crowns of the surroundings, one by one in the middle level
        // (REQ-039); farther levels show them as canopy.
        if (k === 0 && this.surroundings) {
          this.addCrowns(geo, s.i * L.tile, s.j * L.tile, L.tile, (gx, gz) => skipped.has(keyOf(gx, gz)));
        }
        L.tiles.get(s.key)?.mesh?.dispose();
        L.tiles.set(s.key, {
          mesh: meshFrom(`${L.name}_${s.key}`, geo, this.plainMaterial, this.scene),
          signature,
          skipped,
        });
      }
    });

    this.coarseWait = coarseWanted && !coarseBuilt ? this.coarseWait + 1 : 0;

    // 3. Drop finer meshes once a coarser level covers their area.
    const covered = (k: number, key: string): boolean => {
      if (k + 1 >= this.levels.length) return true;
      const parent = this.parentKey(k + 1, key);
      const tile = this.levels[k + 1]!.tiles.get(parent);
      if (tile && !tile.skipped.has(key)) return true;
      return !wanted[k + 1]!.has(parent) && covered(k + 1, parent);
    };
    for (const key of [...this.near.keys()]) {
      if (nearSet.has(key) || !covered(-1, key)) continue;
      this.near.get(key)?.dispose();
      this.near.delete(key);
      this.studs.get(key)?.dispose();
      this.studs.delete(key);
    }
    this.levels.forEach((L, k) => {
      for (const [key, tile] of [...L.tiles]) {
        if (wanted[k]!.has(key) || !covered(k, key)) continue;
        // Keep it while finer meshes inside still rely on it.
        const finer = k === 0 ? this.near : this.levels[k - 1]!.tiles;
        if ([...tile.skipped].some((f) => finer.has(f))) continue;
        tile.mesh?.dispose();
        L.tiles.delete(key);
      }
    });

    this.updateStuds(x, z, nearWanted.map((s) => s.key), unlimited);
    Object.assign(this.studPlugin.studFade, {
      x,
      z,
      start: this.studDistance * 0.5,
      end: this.studDistance,
    });
    this.updateDuploStuds(x, z, unlimited);
  }

  /** Crowns of the Duplo trees whose trunks stand in a map grid square. */
  private addCrowns(
    geo: ChunkGeometry,
    gx0: number,
    gz0: number,
    size: number,
    skip: (gx: number, gz: number) => boolean,
  ): void {
    const sur = this.surroundings!;
    const leaves = BLOCK_IDS.leaves;
    const h = PLATE_HEIGHT;
    for (const t of sur.treesIn(gx0, gz0, size)) {
      // Trees in Duplo chunks near the player are bricks there (REQ-040).
      if (skip(t.gx, t.gz)) continue;
      const x = t.gx - sur.halfStuds;
      const z = t.gz - sur.halfStuds;
      const { crownBottom, crownTop } = duploTreeLevels(t.plant, t.ground);
      const d = DUPLO_STUDS;
      // A crown of 3 x 3 Duplo cells; conifers end in a one-cell tip.
      const crown = (y0: number, y1: number, r: number) =>
        pushBox(geo, leaves, x - r * d, y0 * h, z - r * d, x + (r + 1) * d, y1 * h, z + (r + 1) * d);
      if (t.plant.kind === 'conifer') {
        crown(crownBottom, crownTop - DUPLO_PLATES, 1);
        crown(crownTop - DUPLO_PLATES, crownTop, 0);
      } else {
        crown(crownBottom, crownTop, 1);
      }
    }
  }

  /** Big studs on the Duplo cells of built mid tiles near the player. */
  private updateDuploStuds(x: number, z: number, unlimited: boolean): void {
    const sur = this.surroundings;
    if (!sur) return;
    const mid = this.levels[0]!;
    const close = this.studsEnabled
      ? squaresWithin(this.extent, this.extent, MID_TILE, x, z, this.studDistance)
      : [];
    const closeKeys = new Set(close.map((s) => s.key));
    let builds = unlimited ? Infinity : STUD_BUILDS_PER_FRAME;
    for (const s of close) {
      const tile = mid.tiles.get(s.key);
      if (!tile || this.duploStuds.get(s.key)?.signature === tile.signature) continue;
      if (builds-- <= 0) break;
      this.duploStuds.get(s.key)?.mesh?.dispose();
      const geo: ChunkGeometry = { positions: [], normals: [], uvs: [], indices: [], lift: [] };
      // Four big studs per 2 x 2 Duplo brick (REQ-040).
      const p = DUPLO_STUD_PITCH;
      for (let gz = s.j * MID_TILE; gz < (s.j + 1) * MID_TILE; gz += p) {
        for (let gx = s.i * MID_TILE; gx < (s.i + 1) * MID_TILE; gx += p) {
          // Duplo chunks near the player carry their own studs (REQ-040).
          if (tile.skipped.has(this.chunkKeyOf(gx, gz))) continue;
          const cell = sur.cellAt(gx, gz);
          if (!cell || !hasStuds(cell.topId)) continue;
          pushStud(geo, cell.topId, gx - sur.halfStuds, cell.top * PLATE_HEIGHT, gz - sur.halfStuds, p);
        }
      }
      this.duploStuds.set(s.key, {
        mesh: meshFrom(`duplo_${s.key}`, geo, this.studMaterial, this.scene),
        signature: tile.signature,
      });
    }
    for (const [key, built] of [...this.duploStuds]) {
      if (closeKeys.has(key) && mid.tiles.has(key)) continue;
      built.mesh?.dispose();
      this.duploStuds.delete(key);
    }
  }

  /** Show, hide, or lazily build stud meshes of near chunks. */
  private updateStuds(x: number, z: number, nearKeys: string[], unlimited: boolean): void {
    let builds = unlimited ? Infinity : STUD_BUILDS_PER_FRAME;
    const close = new Set(this.chunksWithin(x, z, this.studDistance).map((s) => s.key));
    for (const key of nearKeys) {
      const want = this.studsEnabled && close.has(key) && this.near.has(key);
      if (want && !this.studs.has(key)) {
        if (builds-- <= 0) continue;
        const [cx, cz] = key.split(',').map(Number) as [number, number];
        this.studs.set(
          key,
          meshFrom(`studs_${key}`, buildStudGeometry(this.world, cx, cz), this.studMaterial, this.scene),
        );
      }
      this.studs.get(key)?.setEnabled(want);
    }
    for (const [key, mesh] of this.studs) {
      if (!close.has(key) || !this.studsEnabled) mesh?.setEnabled(false);
    }
  }

  /** Triangles in built meshes (for diagnostics). */
  stats(): {
    faceTriangles: number;
    studTriangles: number;
    studChunks: number;
    coarseTriangles: number;
    nearChunks: number;
    midTiles: number;
    farTiles: number;
    horizonTiles: number;
  } {
    const tris = (m: Mesh | null | undefined) => (m ? m.getTotalIndices() / 3 : 0);
    let faceTriangles = 0;
    let studTriangles = 0;
    let studChunks = 0;
    let coarseTriangles = 0;
    for (const m of this.near.values()) faceTriangles += tris(m);
    for (const m of this.studs.values()) {
      if (m?.isEnabled()) {
        studTriangles += tris(m);
        studChunks++;
      }
    }
    for (const b of this.duploStuds.values()) studTriangles += tris(b.mesh);
    for (const L of this.levels) for (const t of L.tiles.values()) coarseTriangles += tris(t.mesh);
    return {
      faceTriangles,
      studTriangles,
      studChunks,
      coarseTriangles,
      nearChunks: this.near.size,
      midTiles: this.levels[0]!.tiles.size,
      farTiles: this.levels[1]!.tiles.size,
      horizonTiles: this.levels[2]?.tiles.size ?? 0,
    };
  }

  /** Mark the coarse tiles over grid chunk (cx, cz) for rebuilding. */
  private coarseDirty(cx: number, cz: number): void {
    let key = `${cx},${cz}`;
    this.levels.forEach((L, k) => {
      key = this.parentKey(k, key);
      L.dirty.add(key);
    });
  }

  /**
   * Toy-brick chunks were loaded, thinned (bricks gone, column tops kept)
   * or dropped (REQ-047): update the column tops and rebuild what shows
   * them.
   */
  chunksChanged(
    arrived: Array<[number, number]>,
    left: Array<[number, number]>,
    thinned: Array<[number, number]> = [],
  ): void {
    for (const [cx, cz] of thinned) {
      const key = `${cx},${cz}`;
      this.near.get(key)?.dispose();
      this.near.delete(key);
      this.studs.get(key)?.dispose();
      this.studs.delete(key);
    }
    for (const [cx, cz] of left) {
      this.tops.drop(cx, cz);
      const key = `${cx},${cz}`;
      this.pendingTops.delete(key);
      this.near.get(key)?.dispose();
      this.near.delete(key);
      this.studs.get(key)?.dispose();
      this.studs.delete(key);
      this.coarseDirty(cx, cz);
    }
    // Added in update() within the frame's time.
    for (const [cx, cz] of arrived) this.pendingTops.set(`${cx},${cz}`, [cx, cz]);
  }

  /** Rebuild what a change in the given x/z area (inclusive) touches. */
  areaChanged(x0: number, z0: number, x1: number, z1: number): void {
    const hx = this.world.sizeX / 2;
    const hz = this.world.sizeZ / 2;
    updateColumnTops(this.tops, this.world, x0 + hx, z0 + hz, x1 + hx, z1 + hz);
    const seen = new Set<string>();
    for (let x = x0; x <= x1; x++) {
      for (let z = z0; z <= z1; z++) {
        for (const c of affectedChunks(this.world, x, z)) {
          const key = `${c.cx},${c.cz}`;
          if (seen.has(key)) continue;
          seen.add(key);
          this.coarseDirty(c.cx, c.cz);
          if (!this.near.has(key)) continue;
          this.near.get(key)?.dispose();
          this.near.set(
            key,
            meshFrom(`chunk_${key}`, buildChunkGeometry(this.world, c.cx, c.cz), this.material, this.scene, this.waterMaterial),
          );
          // Studs of a changed chunk are rebuilt when next shown.
          this.studs.get(key)?.dispose();
          this.studs.delete(key);
        }
      }
    }
  }

  /**
   * Let the frozen atlas materials take up changed lights (sun shadows
   * switched on or off, REQ-080) and freeze them again after a frame.
   */
  refreshMaterials(): void {
    for (const m of [this.material, this.plainMaterial]) {
      m.unfreeze();
      m.markDirty(true);
    }
    this.scene.onAfterRenderObservable.addOnce(() => {
      this.material.freeze();
      this.plainMaterial.freeze();
    });
  }

  /** Follow the player's velocity, smoothed over about half a second. */
  private track(x: number, z: number, now: number): void {
    const m = this.motion;
    const dt = (now - m.t) / 1000;
    if (Number.isFinite(m.x) && dt > 0 && dt < 1) {
      const k = Math.min(1, dt / 0.5);
      const jump = Math.hypot(x - m.x, z - m.z) > 50;
      m.vx = jump ? 0 : m.vx + k * ((x - m.x) / dt - m.vx);
      m.vz = jump ? 0 : m.vz + k * ((z - m.z) / dt - m.vz);
    }
    m.x = x;
    m.z = z;
    m.t = now;
  }

  /**
   * Drop every built mesh so update() builds them again, e.g. after the
   * graphics context was lost: meshes keep no copy of their vertices
   * (REQ-089).
   */
  rebuildAll(): void {
    for (const m of this.near.values()) m?.dispose();
    this.near.clear();
    for (const m of this.studs.values()) m?.dispose();
    this.studs.clear();
    for (const d of this.duploStuds.values()) d.mesh?.dispose();
    this.duploStuds.clear();
    for (const L of this.levels) {
      for (const t of L.tiles.values()) t.mesh?.dispose();
      L.tiles.clear();
      L.dirty.clear();
    }
    this.restyle = [];
  }

  /** Build all near chunks again, nearest last-in first (REQ-080). */
  rebuildNear(x: number, z: number): void {
    this.restyle = this.chunksWithin(x, z, this.distances.near)
      .filter((s) => this.near.has(s.key))
      .map((s) => s.key)
      .reverse();
  }

  /**
   * Chunks within `radius` of (x, z) still drawn coarse (debug, REQ-082):
   * whose bricks are not loaded yet, and loaded ones without a mesh.
   */
  nearGaps(x: number, z: number, radius: number): { unloaded: number; unbuilt: number } {
    let unloaded = 0;
    let unbuilt = 0;
    for (const s of this.chunksWithin(x, z, radius)) {
      if (this.near.has(s.key)) continue;
      if (s.i < 0 || s.j < 0 || s.i >= this.world.chunksX || s.j >= this.world.chunksZ) continue;
      if (!isLegoChunk(this.world, s.i, s.j)) continue;
      if (!chunkAt(this.world, s.i, s.j)) unloaded++;
      else unbuilt++;
    }
    return { unloaded, unbuilt };
  }

  /** Stud meshes shown now. */
  get studMeshes(): Mesh[] {
    return [...this.studs.values()].filter((m): m is Mesh => m !== null && m.isEnabled());
  }

  get chunkMeshes(): Mesh[] {
    return [...this.near.values()].filter((m): m is Mesh => m !== null);
  }
}
