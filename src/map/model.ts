/**
 * Voxel world container: a dense byte grid of sizeX x height x sizeZ.
 * World x/z coordinates are centered (x in [-sizeX/2, sizeX/2)), y >= 0.
 * `groundTop` is the y level of the walking surface (the first air layer
 * above the untouched ground).
 */

import { AIR } from './blocks.ts';

export interface VoxelWorld {
  sizeX: number;
  sizeZ: number;
  height: number;
  groundTop: number;
  /** Block ids, indexed via the centered coordinate scheme below. */
  data: Uint8Array;
  /**
   * Packed piece footprint per cell (REQ-029), see src/map/pieces.ts;
   * 0 means a 1x1 piece.
   */
  shape: Uint8Array;
  /**
   * How pieces were laid out (REQ-029): seed and a style code per block id
   * (index = id; 0 mixed, 1 large, 2 single). Stored in the map file
   * instead of every cell's shape, and replayed when loading.
   */
  pieceRecipe?: { seed: number; styles: Uint8Array };
}

export function createWorld(
  sizeX: number,
  sizeZ: number,
  height: number,
  groundTop: number,
): VoxelWorld {
  return {
    sizeX,
    sizeZ,
    height,
    groundTop,
    data: new Uint8Array(sizeX * sizeZ * height),
    shape: new Uint8Array(sizeX * sizeZ * height),
  };
}

export function inBounds(
  world: VoxelWorld,
  x: number,
  y: number,
  z: number,
): boolean {
  const gx = x + world.sizeX / 2;
  const gz = z + world.sizeZ / 2;
  return (
    gx >= 0 &&
    gx < world.sizeX &&
    gz >= 0 &&
    gz < world.sizeZ &&
    y >= 0 &&
    y < world.height
  );
}

export function index(world: VoxelWorld, x: number, y: number, z: number): number {
  const gx = x + world.sizeX / 2;
  const gz = z + world.sizeZ / 2;
  return (y * world.sizeZ + gz) * world.sizeX + gx;
}

/** Block id at integer block coordinates; air outside the grid. */
export function getBlock(
  world: VoxelWorld,
  x: number,
  y: number,
  z: number,
): number {
  if (!inBounds(world, x, y, z)) return AIR;
  return world.data[index(world, x, y, z)] ?? AIR;
}

export function setBlock(
  world: VoxelWorld,
  x: number,
  y: number,
  z: number,
  id: number,
): void {
  if (!inBounds(world, x, y, z)) return;
  world.data[index(world, x, y, z)] = id;
}

/** Packed piece footprint at a cell; 0 (1x1) outside the grid. */
export function getShape(
  world: VoxelWorld,
  x: number,
  y: number,
  z: number,
): number {
  if (!inBounds(world, x, y, z)) return 0;
  return world.shape[index(world, x, y, z)] ?? 0;
}

export function setShape(
  world: VoxelWorld,
  x: number,
  y: number,
  z: number,
  shape: number,
): void {
  if (!inBounds(world, x, y, z)) return;
  world.shape[index(world, x, y, z)] = shape;
}
