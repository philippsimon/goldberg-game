/**
 * Original, procedurally generated block textures (REQ-012/REQ-014),
 * packed into one atlas. Nothing is copied from Minecraft assets.
 */

import { Constants } from '@babylonjs/core/Engines/constants.js';
import { Material } from '@babylonjs/core/Materials/material.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture.js';
import { Texture } from '@babylonjs/core/Materials/Textures/texture.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import type { Scene } from '@babylonjs/core/scene.js';

import { BLOCK_NAMES, type BlockName } from '../map/blocks.ts';
import { ATLAS_CELL, ATLAS_PAD, AtlasPlugin } from './atlasPlugin.ts';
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
) => [number, number, number] | [number, number, number, number];

/**
 * Original, procedurally generated plastic-brick textures (REQ-026): a
 * flat, saturated color with a faint sheen and a darker seam at the tile
 * edge so neighboring bricks read as separate pieces. Nothing is copied
 * from any toy manufacturer's assets.
 */
function plastic(
  rgb: readonly [number, number, number],
  noise = 0.04,
): PixelFn {
  return (x, y, rand) => {
    // Only the one-pixel border is darker: it is the seam, drawn just at
    // piece outlines (REQ-029), so no other edge highlight is used.
    const seam = isEdge(x, y) ? 0.72 : 1;
    const s = (1 - noise + rand() * noise) * seam;
    return [
      Math.min(255, rgb[0] * s),
      Math.min(255, rgb[1] * s),
      Math.min(255, rgb[2] * s),
    ];
  };
}

const BLOCK_PIXELS: Partial<Record<BlockName, PixelFn>> = {
  grass: plastic([75, 151, 74]),
  street: plastic([99, 95, 97]),
  paved: plastic([160, 165, 169]),
  sport: plastic([180, 60, 45]),
  wall: plastic([228, 220, 196]),
  window: (x, y, rand) => {
    if (isEdge(x, y)) return [200, 200, 196];
    const s = 0.92 + rand() * 0.08;
    const glint = (x + y) % 9 === 0 ? 1.5 : 1;
    return [70 * s * glint, 120 * s * glint, 170 * s * glint];
  },
  roof: plastic([100, 104, 110]),
  dirt: plastic([124, 88, 58], 0.08),
  // Speckled grey and dark brown plates under the surface (REQ-028).
  gravel: (x, y, rand) => {
    const base = plastic([132, 134, 136], 0.06)(x, y, rand);
    const speck = rand() > 0.85 ? (rand() > 0.5 ? 0.78 : 1.15) : 1;
    return [base[0] * speck, base[1] * speck, base[2] * speck];
  },
  earth: plastic([96, 66, 44], 0.1),
  // Sand pits and beaches (REQ-036): speckled light tan.
  sand: (x, y, rand) => {
    const base = plastic([222, 198, 140], 0.06)(x, y, rand);
    const speck = rand() > 0.9 ? 0.88 : 1;
    return [base[0] * speck, base[1] * speck, base[2] * speck];
  },
  // Soft playground surface (REQ-036): a bright azure, unlike the red
  // sports field.
  playground: plastic([60, 150, 200]),
  // Surroundings (REQ-038): dark green forest canopy, ochre fields, water.
  leaves: plastic([46, 104, 52], 0.1),
  field: plastic([196, 170, 92], 0.08),
  water: plastic([58, 116, 186], 0.05),
  // Trees (REQ-039): brown trunks, dark mossy forest floor.
  wood: plastic([112, 76, 48], 0.08),
  moss: plastic([62, 120, 58], 0.08),
  // More ground types (REQ-039): light meadow, dark garden soil, flower
  // beds with dots of colour, steel rails.
  meadow: plastic([150, 190, 92], 0.08),
  soil: plastic([88, 60, 40], 0.08),
  flowers: (x, y, rand) => {
    const base = plastic([92, 150, 70], 0.06)(x, y, rand);
    if ((x * 7 + y * 13) % 11 > 2) return base;
    const petals: Array<[number, number, number]> = [
      [214, 64, 80],
      [240, 200, 60],
      [236, 236, 240],
      [170, 90, 190],
    ];
    return petals[(x + y * 3) % 4]!;
  },
  rail: plastic([70, 72, 80], 0.04),
  // Buildings (REQ-041): red-brown roof tiles, light plastered walls.
  tile: plastic([168, 72, 52], 0.06),
  plaster: plastic([240, 226, 170], 0.04),
  concrete: plastic([158, 160, 158], 0.06),
  // School details (REQ-044): olive green roof planting, dark blue solar
  // panels with light cell lines.
  sedum: (x, y, rand) => {
    const base = plastic([118, 122, 70], 0.1)(x, y, rand);
    const speck = rand() > 0.8 ? (rand() > 0.5 ? 0.8 : 1.2) : 1;
    return [base[0] * speck, base[1] * speck, base[2] * speck];
  },
  solar: (x, y, rand) => {
    if (isEdge(x, y)) return [190, 194, 200];
    const s = 0.94 + rand() * 0.06;
    if (x % 4 === 0 || y % 4 === 0) return [96 * s, 112 * s, 150 * s];
    return [36 * s, 52 * s, 104 * s];
  },
  // Lattice fence (REQ-043): a frame at the element's outline and
  // diagonal bars; the gaps are see-through (alpha 0).
  fence: (x, y) => {
    const bar = (x + y) % 8 < 2 || (x - y + 16) % 8 < 2;
    if (isEdge(x, y)) return [64, 86, 74];
    return bar ? [78, 104, 90] : [0, 0, 0, 0];
  },
  // More school details (REQ-051): pale green roof sheeting, orange
  // facade panels.
  palegreen: plastic([170, 196, 160], 0.05),
  orange: plastic([226, 120, 40], 0.05),
  // Snow plates (REQ-064): bright white plastic.
  snow: plastic([246, 248, 252], 0.03),
  snowtile: plastic([240, 244, 250], 0.03),
  // Clear glass bricks (REQ-076): a pale frame at the piece's outline,
  // the rest see-through (alpha 0).
  glass: (x, y) => (isEdge(x, y) ? [196, 214, 226] : [0, 0, 0, 0]),
};

/** Representative CSS colors for the piece picker swatch (REQ-030). */
export const BLOCK_SWATCH: Record<BlockName, string> = {
  air: 'transparent',
  grass: 'rgb(75 151 74)',
  street: 'rgb(99 95 97)',
  paved: 'rgb(160 165 169)',
  sport: 'rgb(180 60 45)',
  wall: 'rgb(228 220 196)',
  window: 'rgb(70 120 170)',
  roof: 'rgb(100 104 110)',
  dirt: 'rgb(124 88 58)',
  gravel: 'rgb(132 134 136)',
  earth: 'rgb(96 66 44)',
  sand: 'rgb(222 198 140)',
  playground: 'rgb(60 150 200)',
  leaves: 'rgb(46 104 52)',
  field: 'rgb(196 170 92)',
  water: 'rgb(58 116 186)',
  wood: 'rgb(112 76 48)',
  moss: 'rgb(62 120 58)',
  meadow: 'rgb(150 190 92)',
  soil: 'rgb(88 60 40)',
  flowers: 'rgb(214 64 80)',
  rail: 'rgb(70 72 80)',
  tile: 'rgb(168 72 52)',
  plaster: 'rgb(240 226 170)',
  concrete: 'rgb(158 160 158)',
  sedum: 'rgb(118 122 70)',
  solar: 'rgb(36 52 104)',
  fence: 'rgb(78 104 90)',
  palegreen: 'rgb(170 196 160)',
  orange: 'rgb(226 120 40)',
  snow: 'rgb(246 248 252)',
  snowtile: 'rgb(240 244 250)',
  glass: 'rgb(196 214 226)',
};

/**
 * RGBA pixels of the atlas: detailed tiles, or plain ones of one average
 * colour each (see-through texels kept).
 */
export function atlasPixels(plain = false): Uint8Array {
  const width = TEXTURE_SIZE * ATLAS_TILES;
  const data = new Uint8Array(width * TEXTURE_SIZE * 4);
  BLOCK_NAMES.forEach((name, id) => {
    const pixel = BLOCK_PIXELS[name];
    if (!pixel) return;
    const rand = mulberry32(1000 + id);
    for (let y = 0; y < TEXTURE_SIZE; y++) {
      for (let x = 0; x < TEXTURE_SIZE; x++) {
        const i = (y * width + id * TEXTURE_SIZE + x) * 4;
        const [r, g, b, a = 255] = pixel(x, y, rand);
        data[i] = r;
        data[i + 1] = g;
        data[i + 2] = b;
        data[i + 3] = a;
      }
    }
    // Plain tiles (owner request 2026-12-12, against aliasing from afar):
    // one average colour, no seam lines or speckles; see-through texels
    // stay see-through.
    if (!plain) return;
    const sum = [0, 0, 0];
    let n = 0;
    for (let y = 1; y < TEXTURE_SIZE - 1; y++) {
      for (let x = 1; x < TEXTURE_SIZE - 1; x++) {
        const i = (y * width + id * TEXTURE_SIZE + x) * 4;
        if (data[i + 3]! < 128) continue;
        for (let c = 0; c < 3; c++) sum[c]! += data[i + c]!;
        n++;
      }
    }
    if (n === 0) return;
    for (let y = 0; y < TEXTURE_SIZE; y++) {
      for (let x = 0; x < TEXTURE_SIZE; x++) {
        const i = (y * width + id * TEXTURE_SIZE + x) * 4;
        if (data[i + 3]! < 128) continue;
        for (let c = 0; c < 3; c++) data[i + c] = sum[c]! / n;
      }
    }
  });
  return data;
}

/**
 * The atlas with every 16 px tile in a 32 px cell whose 8 px border
 * repeats the tile's edge texels, so mipmap levels down to one texel per
 * cell never mix two tiles (REQ-031).
 */
export function padAtlas(data: Uint8Array): Uint8Array {
  const srcW = TEXTURE_SIZE * ATLAS_TILES;
  const w = ATLAS_CELL * ATLAS_TILES;
  const out = new Uint8Array(w * ATLAS_CELL * 4);
  const clamp = (v: number) => Math.min(TEXTURE_SIZE - 1, Math.max(0, v));
  for (let t = 0; t < ATLAS_TILES; t++) {
    for (let y = 0; y < ATLAS_CELL; y++) {
      for (let x = 0; x < ATLAS_CELL; x++) {
        const sx = clamp(x - ATLAS_PAD);
        const sy = clamp(y - ATLAS_PAD);
        const from = (sy * srcW + t * TEXTURE_SIZE + sx) * 4;
        out.set(data.subarray(from, from + 4), (y * w + t * ATLAS_CELL + x) * 4);
      }
    }
  }
  return out;
}

/**
 * One texture atlas with a 16x16 tile per block id (left to right) and a
 * single material shared by every chunk mesh.
 */
export function createAtlasMaterial(
  scene: Scene,
  plain = false,
  fadeStuds = false,
): { material: StandardMaterial; plugin: AtlasPlugin } {
  // Mipmaps (REQ-031, against aliasing): seams and speckles fade into each
  // tile's average colour with distance; the padded cells keep tiles apart.
  // Close up the texels stay sharp (nearest magnification).
  const texture = new RawTexture(
    padAtlas(atlasPixels(plain)),
    ATLAS_CELL * ATLAS_TILES,
    ATLAS_CELL,
    Constants.TEXTUREFORMAT_RGBA,
    scene,
    true,
    false,
    Constants.TEXTURE_NEAREST_LINEAR_MIPLINEAR,
  );
  texture.anisotropicFilteringLevel = 8;
  texture.name = plain ? 'plainAtlas' : 'blockAtlas';
  texture.wrapU = Texture.CLAMP_ADDRESSMODE;
  texture.wrapV = Texture.CLAMP_ADDRESSMODE;
  const material = new StandardMaterial(plain ? 'plainAtlasMat' : 'blockAtlasMat', scene);
  material.diffuseTexture = texture;
  // See-through tiles such as the lattice fence (REQ-043) are cut out.
  texture.hasAlpha = true;
  material.useAlphaFromDiffuseTexture = true;
  material.transparencyMode = Material.MATERIAL_ALPHATEST;
  material.alphaCutOff = 0.5;
  // Low, tight highlight for a molded-plastic sheen.
  material.specularColor = new Color3(0.18, 0.18, 0.18);
  material.specularPower = 48;
  const plugin = new AtlasPlugin(material, fadeStuds);
  return { material, plugin };
}
