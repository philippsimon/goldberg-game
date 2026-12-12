/**
 * Compact binary map format for fast loading (REQ-022).
 * Little-endian layout:
 *   magic "GMB1" (4 bytes), u16 sizeX, u16 sizeZ, u16 height,
 *   u8 groundTop, then run-length encoded blocks: (u16 runLength, u8 id)*.
 */

import { createWorld, type VoxelWorld } from './model.ts';

const MAGIC = 'GMB1';
const HEADER_SIZE = 4 + 2 + 2 + 2 + 1;
const MAX_RUN = 0xffff;

export function encodeWorld(world: VoxelWorld): Uint8Array {
  const runs: Array<[number, number]> = [];
  const { data } = world;
  let runStart = 0;
  for (let i = 1; i <= data.length; i++) {
    const closed =
      i === data.length ||
      data[i] !== data[runStart] ||
      i - runStart === MAX_RUN;
    if (closed) {
      runs.push([i - runStart, data[runStart] ?? 0]);
      runStart = i;
    }
  }
  const bytes = new Uint8Array(HEADER_SIZE + runs.length * 3);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < 4; i++) bytes[i] = MAGIC.charCodeAt(i);
  view.setUint16(4, world.sizeX, true);
  view.setUint16(6, world.sizeZ, true);
  view.setUint16(8, world.height, true);
  view.setUint8(10, world.groundTop);
  let offset = HEADER_SIZE;
  for (const [length, id] of runs) {
    view.setUint16(offset, length, true);
    view.setUint8(offset + 2, id);
    offset += 3;
  }
  return bytes;
}

export function decodeWorld(bytes: Uint8Array): VoxelWorld {
  if (bytes.length < HEADER_SIZE) throw new Error('map file too short');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = String.fromCharCode(...bytes.subarray(0, 4));
  if (magic !== MAGIC) throw new Error(`bad map magic: ${magic}`);
  const sizeX = view.getUint16(4, true);
  const sizeZ = view.getUint16(6, true);
  const height = view.getUint16(8, true);
  const groundTop = view.getUint8(10);
  const world = createWorld(sizeX, sizeZ, height, groundTop);
  let cell = 0;
  for (let offset = HEADER_SIZE; offset + 3 <= bytes.length; offset += 3) {
    const length = view.getUint16(offset, true);
    const id = view.getUint8(offset + 2);
    world.data.fill(id, cell, cell + length);
    cell += length;
  }
  if (cell !== world.data.length) {
    throw new Error(`map data incomplete: ${cell}/${world.data.length}`);
  }
  return world;
}
