/**
 * Compact binary map format for fast loading (REQ-022, REQ-029, REQ-037).
 * Little-endian layout:
 *   magic "GMB4" (4 bytes), u16 sizeX, u16 sizeZ, u16 height,
 *   u16 groundTop, u32 piece seed, u8 style count N, N style codes (one
 *   per block id), then one window record per chunk in x-major rows
 *   (u16 base, u16 layers, u8 fill block), then the stored layers of all
 *   chunks, in the same order, as run-length encoded block ids:
 *   (u16 runLength, u8 id)*.
 * Piece shapes are not stored: loading replays the deterministic piece
 * layout from the seed and styles, chunk by chunk when first needed.
 */

import { createWorld, type VoxelWorld } from './model.ts';
import { applyPieceRecipe } from './pieces.ts';
import { PLATES_PER_BRICK } from './scale.ts';

const MAGIC = 'GMB4';

/** The real-area map (REQ-036), loaded unless ?map= names another. */
export const AREA_MAP = 'goldberg-area';

/** Map name from `?map=` (kebab-case only), else the area map. */
export function mapFromQuery(search: string): string {
  const value = new URLSearchParams(search).get('map');
  return value && /^[a-z0-9-]+$/.test(value) ? value : AREA_MAP;
}
const BASE_HEADER = 4 + 2 + 2 + 2 + 2 + 4 + 1;
const WINDOW_BYTES = 5;
const MAX_RUN = 0xffff;

export function encodeWorld(world: VoxelWorld): Uint8Array {
  const styles = world.pieceRecipe?.styles ?? new Uint8Array(0);
  const windows = BASE_HEADER + styles.length;
  const runsStart = windows + world.chunks.length * WINDOW_BYTES;
  // Collect runs across all chunk windows.
  const runs: number[] = [];
  let value = -1;
  let length = 0;
  for (const chunk of world.chunks) {
    if (!chunk) continue;
    for (const id of chunk.data) {
      if (id === value && length < MAX_RUN) {
        length++;
        continue;
      }
      if (length > 0) runs.push(length, value);
      value = id;
      length = 1;
    }
  }
  if (length > 0) runs.push(length, value);
  const bytes = new Uint8Array(runsStart + (runs.length / 2) * 3);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < 4; i++) bytes[i] = MAGIC.charCodeAt(i);
  view.setUint16(4, world.sizeX, true);
  view.setUint16(6, world.sizeZ, true);
  view.setUint16(8, world.height, true);
  view.setUint16(10, world.groundTop, true);
  view.setUint32(12, world.pieceRecipe?.seed ?? 0, true);
  view.setUint8(16, styles.length);
  bytes.set(styles, BASE_HEADER);
  let offset = windows;
  for (const chunk of world.chunks) {
    view.setUint16(offset, chunk?.base ?? 0, true);
    view.setUint16(offset + 2, chunk?.layers ?? 0, true);
    view.setUint8(offset + 4, chunk?.fill ?? 0);
    offset += WINDOW_BYTES;
  }
  for (let i = 0; i < runs.length; i += 2) {
    view.setUint16(offset, runs[i]!, true);
    view.setUint8(offset + 2, runs[i + 1]!);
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
  const groundTop = view.getUint16(10, true);
  const seed = view.getUint32(12, true);
  const styleCount = view.getUint8(16);
  const world = createWorld(sizeX, sizeZ, height, groundTop);
  const windows = BASE_HEADER + styleCount;
  let offset = windows + world.chunks.length * WINDOW_BYTES;
  if (bytes.length < offset) throw new Error('map file too short');
  let total = 0;
  for (let i = 0; i < world.chunks.length; i++) {
    const chunk = world.chunks[i]!;
    const at = windows + i * WINDOW_BYTES;
    chunk.base = view.getUint16(at, true);
    chunk.layers = view.getUint16(at + 2, true);
    chunk.fill = view.getUint8(at + 4);
    if (chunk.base + chunk.layers > height) throw new Error('map window too high');
    const size = chunk.layers * 256;
    chunk.data = new Uint8Array(size);
    chunk.shape = new Uint16Array(size);
    total += size;
  }
  // Fill the windows chunk by chunk from the shared run stream.
  let chunkIndex = 0;
  let cell = 0;
  let filled = 0;
  for (; offset + 3 <= bytes.length; offset += 3) {
    let length = view.getUint16(offset, true);
    const id = view.getUint8(offset + 2);
    if (filled + length > total) throw new Error('map data overflow');
    filled += length;
    while (length > 0) {
      const chunk = world.chunks[chunkIndex]!;
      const take = Math.min(length, chunk.data.length - cell);
      chunk.data.fill(id, cell, cell + take);
      cell += take;
      length -= take;
      if (cell === chunk.data.length) {
        chunkIndex++;
        cell = 0;
        while (chunkIndex < world.chunks.length && world.chunks[chunkIndex]!.data.length === 0) {
          chunkIndex++;
        }
      }
    }
  }
  if (filled !== total) throw new Error(`map data incomplete: ${filled}/${total}`);
  if (styleCount > 0) {
    world.pieceRecipe = {
      seed,
      styles: bytes.slice(BASE_HEADER, BASE_HEADER + styleCount),
    };
    applyPieceRecipe(world, PLATES_PER_BRICK);
  }
  return world;
}
