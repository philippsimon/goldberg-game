/**
 * Coarse boxes over the voxel world and its Duplo surroundings together
 * (REQ-037, REQ-038). Grid coordinates span the whole map; the voxel world
 * sits in the middle.
 */

import { DUPLO_PLATES, DUPLO_SLOPE_LAYERS, OVERVIEW_STUDS } from '../map/surroundings.ts';
import type { SurroundingsWorld } from '../map/surroundingsWorld.ts';
import type { VoxelWorld } from '../map/model.ts';
import { AIR, BLOCK_IDS, isSlope, materialOf } from '../map/blocks.ts';
import { type Cell, cellSide, type CoarseSource, coarseCell, type ColumnTops } from './coarseMesh.ts';

export interface CombinedSource extends CoarseSource {
  /**
   * Whether a tile's cells (plus a one-cell border) can be built; requests
   * missing surroundings tiles.
   */
  ready(gx: number, gz: number, size: number, factor: number): boolean;
}

export function combinedSource(tops: ColumnTops, sur: SurroundingsWorld, world?: VoxelWorld): CombinedSource {
  // Offset of the voxel world in the map grid (a multiple of 32 studs).
  const offset = sur.halfStuds - tops.sizeX / 2;
  const insideInner = (gx: number, gz: number, w: number) =>
    gx >= offset && gz >= offset && gx + w <= offset + tops.sizeX && gz + w <= offset + tops.sizeZ;
  return {
    sizeX: sur.size,
    sizeZ: sur.size,
    cell(gx, gz, factor): Cell | null {
      if (gx < 0 || gz < 0 || gx >= sur.size || gz >= sur.size) return null;
      const ix = gx - offset;
      const iz = gz - offset;
      const inner =
        ix >= 0 && iz >= 0 && ix < tops.sizeX && iz < tops.sizeZ
          ? coarseCell(tops, ix, iz, factor)
          : null;
      if (inner && insideInner(gx, gz, factor)) return inner;
      const outer = sur.cell(gx, gz, factor);
      if (!inner || !outer) return inner ?? outer;
      const higher = outer.max > inner.max ? outer : inner;
      return {
        max: Math.max(inner.max, outer.max),
        min: Math.min(inner.min, outer.min),
        topId: higher.topId,
        sideId: higher.sideId,
      };
    },
    side(gx, gz, factor, y) {
      const ix = gx - offset;
      const iz = gz - offset;
      if (ix >= 0 && iz >= 0 && ix < tops.sizeX && iz < tops.sizeZ) {
        return world ? cellSide(world, ix, iz, factor, y) : AIR;
      }
      // Duplo buildings: the roof bricks on top, walls below (REQ-041).
      const c = sur.cell(gx, gz, factor);
      if (!c || !(c.topId === BLOCK_IDS.roof || isSlope(c.topId))) return AIR;
      const roof = (isSlope(c.topId) ? DUPLO_SLOPE_LAYERS : 1) * DUPLO_PLATES;
      return y >= c.max - roof ? materialOf(c.topId) : BLOCK_IDS.wall;
    },
    joined(gx, gz, factor) {
      const ix = gx - offset;
      const iz = gz - offset;
      if (ix + factor > 0 && iz + factor > 0 && ix < tops.sizeX && iz < tops.sizeZ) return 0;
      return sur.joined(gx, gz, factor);
    },
    ready(gx, gz, size, factor) {
      if (factor >= OVERVIEW_STUDS) return true;
      const x0 = gx - factor;
      const z0 = gz - factor;
      const w = size + 2 * factor;
      if (insideInner(x0, z0, w)) return true;
      return sur.ready(x0, z0, w, w);
    },
  };
}
