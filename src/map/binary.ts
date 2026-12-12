/**
 * Compact binary map format for fast loading (REQ-022, REQ-029).
 * Little-endian layout:
 *   magic "GMB3" (4 bytes), u16 sizeX, u16 sizeZ, u16 height,
 *   u8 groundTop, u32 piece seed, u8 style count N, N style codes (one per
 *   block id), then run-length encoded block ids: (u16 runLength, u8 id)*.
 * Piece shapes are not stored: decoding replays the deterministic piece
 * layout from the seed and styles, which keeps the file small.
 */

import { createWorld, type VoxelWorld } from './model.ts';
import { applyPieceRecipe } from './pieces.ts';
import { PLATES_PER_BRICK } from './scale.ts';

const MAGIC = 'GMB3';
const BASE_HEADER = 4 + 2 + 2 + 2 + 1 + 4 + 1;
const MAX_RUN = 0xffff;

function runs(data: Uint8Array): Array<[number, number]> {
  const result: Array<[number, number]> = [];
  let runStart = 0;
  for (let i = 1; i <= data.length; i++) {
    const closed =
      i === data.length ||
      data[i] !== data[runStart] ||
      i - runStart === MAX_RUN;
    if (closed) {
      result.push([i - runStart, data[runStart] ?? 0]);
      runStart = i;
    }
  }
  return result;
}

export function encodeWorld(world: VoxelWorld): Uint8Array {
  const styles = world.pieceRecipe?.styles ?? new Uint8Array(0);
  const blockRuns = runs(world.data);
  const header = BASE_HEADER + styles.length;
  const bytes = new Uint8Array(header + blockRuns.length * 3);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < 4; i++) bytes[i] = MAGIC.charCodeAt(i);
  view.setUint16(4, world.sizeX, true);
  view.setUint16(6, world.sizeZ, true);
  view.setUint16(8, world.height, true);
  view.setUint8(10, world.groundTop);
  view.setUint32(11, world.pieceRecipe?.seed ?? 0, true);
  view.setUint8(15, styles.length);
  bytes.set(styles, BASE_HEADER);
  let offset = header;
  for (const [length, value] of blockRuns) {
    view.setUint16(offset, length, true);
    view.setUint8(offset + 2, value);
    offset += 3;
  }
  return bytes;
}

export function decodeWorld(bytes: Uint8Array): VoxelWorld {
  if (bytes.length < BASE_HEADER) throw new Error('map file too short');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = String.fromCharCode(...bytes.subarray(0, 4));
  if (magic !== MAGIC) throw new Error(`bad map magic: ${magic}`);
  const sizeX = view.getUint16(4, true);
  const sizeZ = view.getUint16(6, true);
  const height = view.getUint16(8, true);
  const groundTop = view.getUint8(10);
  const seed = view.getUint32(11, true);
  const styleCount = view.getUint8(15);
  const header = BASE_HEADER + styleCount;
  if (bytes.length < header) throw new Error('map file too short');
  const world = createWorld(sizeX, sizeZ, height, groundTop);
  let cell = 0;
  for (let offset = header; offset + 3 <= bytes.length; offset += 3) {
    const length = view.getUint16(offset, true);
    const id = view.getUint8(offset + 2);
    if (cell + length > world.data.length) throw new Error('map data overflow');
    world.data.fill(id, cell, cell + length);
    cell += length;
  }
  if (cell !== world.data.length) {
    throw new Error(`map data incomplete: ${cell}/${world.data.length}`);
  }
  if (styleCount > 0) {
    world.pieceRecipe = {
      seed,
      styles: bytes.slice(BASE_HEADER, header),
    };
    applyPieceRecipe(world, PLATES_PER_BRICK);
  }
  return world;
}
