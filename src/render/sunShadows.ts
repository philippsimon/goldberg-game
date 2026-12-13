/**
 * Sun shadows on the high quality level (REQ-080, proposal): a
 * directional sun beside the sky light casts shadows from the toy-brick
 * chunks and the player within a square around the player. The shadow
 * map follows the player in texel steps so edges do not crawl, and is
 * only drawn again when the player moved or the chunks changed.
 */

import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight.js';
import type { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight.js';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator.js';
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import { RenderTargetTexture } from '@babylonjs/core/Materials/Textures/renderTargetTexture.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { Scene } from '@babylonjs/core/scene.js';

/** Proposed: shadows within this many studs of the player. */
export const SHADOW_RADIUS = 80;
/** Proposed: shadow map side in texels (about 0.08 studs each). */
export const SHADOW_MAP_SIZE = 2048;
/** The sun's direction: high in the south-west, so shadows fall north-east. */
export const SUN_DIRECTION = new Vector3(0.45, -1, 0.35).normalize();

/** Where the shadow square is centred: the player, in whole texel steps. */
export function snapToTexels(v: number, radius = SHADOW_RADIUS, size = SHADOW_MAP_SIZE): number {
  const texel = (2 * radius) / size;
  return Math.round(v / texel) * texel;
}

/** Light left in full shadow at a strength from 0 to 1 (0.25 at full). */
export function shadowDarkness(strength: number): number {
  return 1 - 0.75 * Math.min(1, Math.max(0, strength));
}

export class SunShadows {
  readonly light: DirectionalLight;
  readonly generator: ShadowGenerator;
  private last = { x: NaN, y: NaN, z: NaN, casters: -1 };
  private enabled = true;

  constructor(
    scene: Scene,
    private readonly sky: HemisphericLight,
  ) {
    this.light = new DirectionalLight('sunShadow', SUN_DIRECTION.clone(), scene);
    this.light.diffuse = new Color3(1, 0.97, 0.9);
    this.light.specular = new Color3(0, 0, 0);
    this.light.autoUpdateExtends = false;
    this.light.autoCalcShadowZBounds = false;
    this.light.orthoLeft = -SHADOW_RADIUS;
    this.light.orthoRight = SHADOW_RADIUS;
    this.light.orthoTop = SHADOW_RADIUS;
    this.light.orthoBottom = -SHADOW_RADIUS;
    this.light.shadowMinZ = 0;
    this.light.shadowMaxZ = 600;
    const gen = new ShadowGenerator(SHADOW_MAP_SIZE, this.light);
    gen.usePercentageCloserFiltering = true;
    gen.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
    gen.bias = 0.0008;
    gen.normalBias = 0.02;
    gen.getShadowMap()!.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
    this.generator = gen;
    this.setStrength(1);
  }

  /**
   * Shadow strength 0 (off) to 1 (REQ-080 setting). Sky and sun share
   * the light; without shadows the sky alone lights.
   */
  setStrength(strength: number): void {
    const on = strength > 0;
    this.enabled = on;
    this.light.setEnabled(on);
    this.light.intensity = 0.55;
    this.sky.intensity = on ? 0.62 : 1;
    this.generator.setDarkness(shadowDarkness(strength));
    this.last.x = NaN;
  }

  /**
   * Follow the player at (x, y, z) and use `casters` (meshes near the
   * player); `receivers` get shadows. Draws the map again only on change.
   */
  update(x: number, y: number, z: number, casters: AbstractMesh[], receivers: AbstractMesh[]): void {
    if (!this.enabled) return;
    for (const m of receivers) if (!m.receiveShadows) m.receiveShadows = true;
    const sx = snapToTexels(x);
    const sy = snapToTexels(y);
    const sz = snapToTexels(z);
    const moved = sx !== this.last.x || sy !== this.last.y || sz !== this.last.z;
    let signature = 0;
    for (const m of casters) signature = (signature * 31 + m.uniqueId) | 0;
    if (!moved && signature === this.last.casters) return;
    this.last = { x: sx, y: sy, z: sz, casters: signature };
    const target = new Vector3(sx, sy, sz);
    this.light.position = target.subtract(SUN_DIRECTION.scale(300));
    const map = this.generator.getShadowMap()!;
    map.renderList = casters;
    map.resetRefreshCounter();
  }
}
