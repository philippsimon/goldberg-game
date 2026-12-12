/**
 * Compact binary map format for fast loading (REQ-022, REQ-029).
 * Little-endian layout:
 *   magic "GMB2" (4 bytes), u16 sizeX, u16 sizeZ, u16 height,
 *   u8 groundTop, then two run-length encoded byte arrays, each as
 *   (u16 runLength, u8 value)*: block ids, then packed piece shapes.
 */

import { createWorld, type VoxelWorld } from './model.ts';

const MAGIC = 'GMB2';
const HEADER_SIZE = 4 + 2 + 2 + 2 + 1;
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
  const all = [...runs(world.data), ...runs(world.shape)];
  const bytes = new Uint8Array(HEADER_SIZE + all.length * 3);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < 4; i++) bytes[i] = MAGIC.charCodeAt(i);
  view.setUint16(4, world.sizeX, true);
  view.setUint16(6, world.sizeZ, true);
  view.setUint16(8, world.height, true);
  view.setUint8(10, world.groundTop);
  let offset = HEADER_SIZE;
  for (const [length, value] of all) {
    view.setUint16(offset, length, true);
    view.setUint8(offset + 2, value);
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
  const total = world.data.length;
  let cell = 0;
  for (let offset = HEADER_SIZE; offset + 3 <= bytes.length; offset += 3) {
    const length = view.getUint16(offset, true);
    const value = view.getUint8(offset + 2);
    if (cell < total) {
      if (cell + length > total) throw new Error('map block runs overflow');
      world.data.fill(value, cell, cell + length);
    } else {
      world.shape.fill(value, cell - total, cell - total + length);
    }
    cell += length;
  }
  if (cell !== 2 * total) {
    throw new Error(`map data incomplete: ${cell}/${2 * total}`);
  }
  return world;
}
