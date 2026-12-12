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

import type { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';
import type { Scene } from '@babylonjs/core/scene.js';

import { CHUNK_SIZE, type VoxelWorld } from '../map/model.ts';
import {
  affectedChunks,
  buildChunkGeometry,
  buildStudGeometry,
  type ChunkGeometry,
} from './chunkMesh.ts';
import {
  buildCoarseGeometry,
  type ColumnTops,
  createColumnTops,
  updateColumnTops,
} from './coarseMesh.ts';
import {
  FAR_FACTOR,
  FAR_TILE,
  type LevelDistances,
  MID_FACTOR,
  MID_TILE,
  squaresWithin,
  tileOfChunk,
  tileOfTile,
} from './levels.ts';
import { createAtlasMaterial } from './textures.ts';

/** Upload geometry into a new mesh, or return null if empty. */
export function meshFrom(
  name: string,
  geo: ChunkGeometry,
  material: StandardMaterial,
  scene: Scene,
): Mesh | null {
  if (geo.indices.length === 0) return null;
  const mesh = new Mesh(name, scene);
  const data = new VertexData();
  data.positions = geo.positions;
  data.normals = geo.normals;
  data.uvs = geo.uvs;
  data.indices = geo.indices;
  data.applyToMesh(mesh);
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

/** Proposed per-frame build budgets that keep walking smooth. */
const NEAR_BUILDS_PER_FRAME = 2;
const STUD_BUILDS_PER_FRAME = 2;
const COARSE_BUILDS_PER_FRAME = 1;

export class WorldRenderer {
  private readonly near = new Map<string, Mesh | null>();
  private readonly studs = new Map<string, Mesh | null>();
  private readonly mid = new Map<string, CoarseTile>();
  private readonly far = new Map<string, CoarseTile>();
  private readonly dirtyMid = new Set<string>();
  private readonly dirtyFar = new Set<string>();
  private readonly tops: ColumnTops;
  private readonly material: StandardMaterial;
  /** Horizontal distance (studs) within which chunks show studs. */
  studDistance: number;
  /** False on the low quality level: no studs at all. */
  studsEnabled = true;
  distances: LevelDistances;

  constructor(
    private readonly scene: Scene,
    private readonly world: VoxelWorld,
    options: { studDistance: number; distances: LevelDistances },
  ) {
    this.studDistance = options.studDistance;
    this.distances = options.distances;
    this.material = createAtlasMaterial(scene);
    // The atlas material never changes: skip per-frame shader checks.
    this.material.freeze();
    this.tops = createColumnTops(world);
  }

  /**
   * Bring meshes in line with the player position. `unlimited` builds
   * everything at once (start-up); otherwise a few meshes per frame.
   */
  update(x: number, z: number, unlimited = false): void {
    const { world } = this;
    const budget = (n: number) => (unlimited ? Infinity : n);
    const nearWanted = squaresWithin(
      world.sizeX,
      world.sizeZ,
      CHUNK_SIZE,
      x,
      z,
      this.distances.near,
    );
    const nearSet = new Set(nearWanted.map((s) => s.key));
    const midWanted = squaresWithin(
      world.sizeX,
      world.sizeZ,
      MID_TILE,
      x,
      z,
      Math.max(this.distances.mid, this.distances.near),
    );
    const midSet = new Set(midWanted.map((s) => s.key));

    // 1. Near chunks, nearest first.
    let builds = budget(NEAR_BUILDS_PER_FRAME);
    for (const s of nearWanted) {
      if (this.near.has(s.key)) continue;
      if (builds-- <= 0) break;
      this.near.set(
        s.key,
        meshFrom(`chunk_${s.key}`, buildChunkGeometry(world, s.i, s.j), this.material, this.scene),
      );
    }

    // 2. Mid tiles leave out the near chunks that are built.
    builds = budget(COARSE_BUILDS_PER_FRAME);
    for (const s of midWanted) {
      const skipped = new Set<string>();
      const per = MID_TILE / CHUNK_SIZE;
      for (let j = s.j * per; j < (s.j + 1) * per; j++) {
        for (let i = s.i * per; i < (s.i + 1) * per; i++) {
          const key = `${i},${j}`;
          if (nearSet.has(key) && this.near.has(key)) skipped.add(key);
        }
      }
      const signature = [...skipped].sort().join(';');
      const tile = this.mid.get(s.key);
      if (tile && tile.signature === signature && !this.dirtyMid.has(s.key)) continue;
      if (builds-- <= 0) break;
      this.dirtyMid.delete(s.key);
      this.replaceCoarse(this.mid, s.key, s.i, s.j, MID_TILE, MID_FACTOR, skipped, signature, (gx, gz) =>
        `${Math.floor(gx / CHUNK_SIZE)},${Math.floor(gz / CHUNK_SIZE)}`,
      );
    }

    // 3. Far tiles cover the whole map and leave out built mid tiles.
    builds = budget(COARSE_BUILDS_PER_FRAME);
    const farAll = squaresWithin(world.sizeX, world.sizeZ, FAR_TILE, x, z, Infinity);
    for (const s of farAll) {
      const skipped = new Set<string>();
      const per = FAR_TILE / MID_TILE;
      for (let j = s.j * per; j < (s.j + 1) * per; j++) {
        for (let i = s.i * per; i < (s.i + 1) * per; i++) {
          const key = `${i},${j}`;
          if (midSet.has(key) && this.mid.has(key)) skipped.add(key);
        }
      }
      const signature = [...skipped].sort().join(';');
      const tile = this.far.get(s.key);
      if (tile && tile.signature === signature && !this.dirtyFar.has(s.key)) continue;
      if (builds-- <= 0) break;
      this.dirtyFar.delete(s.key);
      this.replaceCoarse(this.far, s.key, s.i, s.j, FAR_TILE, FAR_FACTOR, skipped, signature, (gx, gz) =>
        `${Math.floor(gx / MID_TILE)},${Math.floor(gz / MID_TILE)}`,
      );
    }

    // 4. Drop finer meshes once the coarser level covers their area.
    for (const key of [...this.near.keys()]) {
      if (nearSet.has(key)) continue;
      const [cx, cz] = key.split(',').map(Number) as [number, number];
      const midKey = tileOfChunk(cx, cz, MID_TILE);
      const midTile = this.mid.get(midKey);
      const coveredByMid = midTile !== undefined && !midTile.skipped.has(key);
      const farTile = this.far.get(tileOfChunk(cx, cz, FAR_TILE));
      const coveredByFar =
        !midSet.has(midKey) && farTile !== undefined && !farTile.skipped.has(midKey);
      if (!coveredByMid && !coveredByFar) continue;
      this.near.get(key)?.dispose();
      this.near.delete(key);
      this.studs.get(key)?.dispose();
      this.studs.delete(key);
    }
    for (const key of [...this.mid.keys()]) {
      if (midSet.has(key)) continue;
      const [i, j] = key.split(',').map(Number) as [number, number];
      const farTile = this.far.get(tileOfTile(i, j, MID_TILE, FAR_TILE));
      if (!farTile || farTile.skipped.has(key)) continue;
      // Keep it while near chunks inside still rely on it.
      if (this.mid.get(key)!.skipped.size > 0) {
        const anyNear = [...this.mid.get(key)!.skipped].some((k) => this.near.has(k));
        if (anyNear) continue;
      }
      this.mid.get(key)!.mesh?.dispose();
      this.mid.delete(key);
    }

    this.updateStuds(x, z, nearWanted.map((s) => s.key), unlimited);
  }

  private replaceCoarse(
    tiles: Map<string, CoarseTile>,
    key: string,
    i: number,
    j: number,
    size: number,
    factor: number,
    skipped: Set<string>,
    signature: string,
    keyOf: (gx: number, gz: number) => string,
  ): void {
    const geo = buildCoarseGeometry(this.tops, i * size, j * size, size, factor, (gx, gz) =>
      skipped.has(keyOf(gx, gz)),
    );
    tiles.get(key)?.mesh?.dispose();
    const mesh = meshFrom(
      `${factor === FAR_FACTOR ? 'far' : 'mid'}_${key}`,
      geo,
      this.material,
      this.scene,
    );
    tiles.set(key, { mesh, signature, skipped });
  }

  /** Show, hide, or lazily build stud meshes of near chunks. */
  private updateStuds(x: number, z: number, nearKeys: string[], unlimited: boolean): void {
    let builds = unlimited ? Infinity : STUD_BUILDS_PER_FRAME;
    const close = new Set(
      squaresWithin(this.world.sizeX, this.world.sizeZ, CHUNK_SIZE, x, z, this.studDistance).map(
        (s) => s.key,
      ),
    );
    for (const key of nearKeys) {
      const want = this.studsEnabled && close.has(key) && this.near.has(key);
      if (want && !this.studs.has(key)) {
        if (builds-- <= 0) continue;
        const [cx, cz] = key.split(',').map(Number) as [number, number];
        this.studs.set(
          key,
          meshFrom(`studs_${key}`, buildStudGeometry(this.world, cx, cz), this.material, this.scene),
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
    for (const t of this.mid.values()) coarseTriangles += tris(t.mesh);
    for (const t of this.far.values()) coarseTriangles += tris(t.mesh);
    return {
      faceTriangles,
      studTriangles,
      studChunks,
      coarseTriangles,
      nearChunks: this.near.size,
      midTiles: this.mid.size,
      farTiles: this.far.size,
    };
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
          this.dirtyMid.add(tileOfChunk(c.cx, c.cz, MID_TILE));
          this.dirtyFar.add(tileOfChunk(c.cx, c.cz, FAR_TILE));
          if (!this.near.has(key)) continue;
          this.near.get(key)?.dispose();
          this.near.set(
            key,
            meshFrom(`chunk_${key}`, buildChunkGeometry(this.world, c.cx, c.cz), this.material, this.scene),
          );
          // Studs of a changed chunk are rebuilt when next shown.
          this.studs.get(key)?.dispose();
          this.studs.delete(key);
        }
      }
    }
  }

  get chunkMeshes(): Mesh[] {
    return [...this.near.values()].filter((m): m is Mesh => m !== null);
  }
}
