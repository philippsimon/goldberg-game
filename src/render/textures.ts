/**
 * Original, procedurally generated block textures (REQ-012/REQ-014),
 * packed into one atlas. Nothing is copied from Minecraft assets.
 */

import { Constants } from '@babylonjs/core/Engines/constants.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture.js';
import { Texture } from '@babylonjs/core/Materials/Textures/texture.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import type { Scene } from '@babylonjs/core/scene.js';

import { BLOCK_NAMES, type BlockName } from '../map/blocks.ts';
import { ATLAS_TILES } from './chunkMesh.ts';

const TEXTURE_SIZE = 16;

/** Deterministic PRNG so the procedural textures are reproducible. */
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const isEdge = (x: number, y: number): boolean =>
  x === 0 || y === 0 || x === TEXTURE_SIZE - 1 || y === TEXTURE_SIZE - 1;

type PixelFn = (
  x: number,
  y: number,
  rand: () => number,
) => [number, number, number];

/**
 * Original, procedurally generated pixel textures approximating the
 * satellite colors. Nothing is copied from Minecraft assets.
 */
const BLOCK_PIXELS: Partial<Record<BlockName, PixelFn>> = {
  grass: (x, y, rand) => {
    const s = (0.75 + rand() * 0.25) * (isEdge(x, y) ? 0.82 : 1);
    return [88 * s, 160 * s, 68 * s];
  },
  street: (x, y, rand) => {
    const s = (0.88 + rand() * 0.12) * (isEdge(x, y) ? 0.96 : 1);
    return [74 * s, 76 * s, 80 * s];
  },
  paved: (x, y, rand) => {
    const s = (0.9 + rand() * 0.1) * (isEdge(x, y) ? 0.8 : 1);
    return [170 * s, 168 * s, 162 * s];
  },
  sport: (x, y, rand) => {
    const s = (0.85 + rand() * 0.15) * (isEdge(x, y) ? 0.9 : 1);
    return [178 * s, 76 * s, 58 * s];
  },
  wall: (x, y, rand) => {
    const s = (0.92 + rand() * 0.08) * (isEdge(x, y) ? 0.93 : 1);
    return [214 * s, 205 * s, 186 * s];
  },
  window: (x, y, rand) => {
    if (isEdge(x, y)) return [205, 205, 200];
    const s = 0.85 + rand() * 0.15;
    const streak = (x + y) % 7 === 0 ? 1.35 : 1;
    return [52 * s * streak, 74 * s * streak, 96 * s * streak];
  },
  roof: (x, y, rand) => {
    const s = (0.8 + rand() * 0.2) * (isEdge(x, y) ? 0.9 : 1);
    const green = rand() > 0.8 ? 1.15 : 1;
    return [118 * s, 124 * s * green, 108 * s];
  },
  dirt: (x, y, rand) => {
    const s = (0.78 + rand() * 0.22) * (isEdge(x, y) ? 0.85 : 1);
    return [121 * s, 92 * s, 64 * s];
  },
};

/**
 * One texture atlas with a 16x16 tile per block id (left to right) and a
 * single material shared by every chunk mesh.
 */
export function createAtlasMaterial(scene: Scene): StandardMaterial {
  const width = TEXTURE_SIZE * ATLAS_TILES;
  const data = new Uint8Array(width * TEXTURE_SIZE * 4);
  BLOCK_NAMES.forEach((name, id) => {
    const pixel = BLOCK_PIXELS[name];
    if (!pixel) return;
    const rand = mulberry32(1000 + id);
    for (let y = 0; y < TEXTURE_SIZE; y++) {
      for (let x = 0; x < TEXTURE_SIZE; x++) {
        const i = (y * width + id * TEXTURE_SIZE + x) * 4;
        const [r, g, b] = pixel(x, y, rand);
        data[i] = r;
        data[i + 1] = g;
        data[i + 2] = b;
        data[i + 3] = 255;
      }
    }
  });
  const texture = new RawTexture(
    data,
    width,
    TEXTURE_SIZE,
    Constants.TEXTUREFORMAT_RGBA,
    scene,
    false,
    false,
    Texture.NEAREST_SAMPLINGMODE,
  );
  texture.name = 'blockAtlas';
  texture.wrapU = Texture.CLAMP_ADDRESSMODE;
  texture.wrapV = Texture.CLAMP_ADDRESSMODE;
  const material = new StandardMaterial('blockAtlasMat', scene);
  material.diffuseTexture = texture;
  material.specularColor = Color3.Black();
  return material;
}
