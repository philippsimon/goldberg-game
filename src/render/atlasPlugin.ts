/**
 * Shader additions for the block atlas materials (REQ-031, against
 * aliasing):
 * - every 16 px tile sits in a 32 px cell with an 8 px border of its own
 *   edge texels, so mipmaps never mix neighbouring tiles; the vertex
 *   shader moves the mesh UVs (tile-relative, 16 px tiles) into the cells;
 * - optionally, studs sink smoothly into their top faces with distance
 *   instead of appearing all at once: the `studLift` attribute holds each
 *   vertex's height above its top face.
 */

import type { Material } from '@babylonjs/core/Materials/material.js';
import { MaterialDefines } from '@babylonjs/core/Materials/materialDefines.js';
import { MaterialPluginBase } from '@babylonjs/core/Materials/materialPluginBase.js';
import type { UniformBuffer } from '@babylonjs/core/Materials/uniformBuffer.js';

import { ATLAS_TILES } from './chunkMesh.ts';

/** Cell and border sizes of the padded atlas, in texels. */
export const ATLAS_CELL = 32;
export const ATLAS_PAD = 8;
export const TILE_TEXELS = 16;

/** Vertex attribute of stud meshes: height above the top face. */
export const STUD_LIFT_ATTRIBUTE = 'studLift';

export class AtlasPlugin extends MaterialPluginBase {
  /** Camera x, camera z, distance where studs start sinking, where they are gone. */
  readonly studFade = { x: 0, z: 0, start: 1e6, end: 2e6 };

  constructor(
    material: Material,
    private readonly fadeStuds: boolean,
  ) {
    super(material, 'BlockAtlas', 200, { ATLASCELLS: false, STUDFADE: false });
    this._enable(true);
  }

  override prepareDefines(defines: MaterialDefines): void {
    defines['ATLASCELLS'] = true;
    defines['STUDFADE'] = this.fadeStuds;
  }

  override getClassName(): string {
    return 'AtlasPlugin';
  }

  override getAttributes(attributes: string[]): void {
    if (this.fadeStuds) attributes.push(STUD_LIFT_ATTRIBUTE);
  }

  override getUniforms(): {
    ubo: Array<{ name: string; size: number; type: string }>;
    vertex: string;
  } {
    return {
      ubo: [{ name: 'studFade', size: 4, type: 'vec4' }],
      vertex: '#ifdef STUDFADE\nuniform vec4 studFade;\n#endif',
    };
  }

  override bindForSubMesh(ubo: UniformBuffer): void {
    if (!this.fadeStuds) return;
    const f = this.studFade;
    ubo.updateFloat4('studFade', f.x, f.z, f.start, f.end);
  }

  override getCustomCode(shaderType: string): Record<string, string> | null {
    // Called from the base constructor: use no instance fields here.
    if (shaderType !== 'vertex') return null;
    const n = ATLAS_TILES.toFixed(1);
    const half = (TILE_TEXELS / ATLAS_CELL).toFixed(4);
    const pad = (ATLAS_PAD / ATLAS_CELL).toFixed(4);
    return {
      CUSTOM_VERTEX_DEFINITIONS: `#ifdef STUDFADE\nattribute float ${STUD_LIFT_ATTRIBUTE};\n#endif`,
      CUSTOM_VERTEX_UPDATE_POSITION: `
#ifdef UV1
{
  float tile = floor(uvUpdated.x * ${n});
  float f = uvUpdated.x * ${n} - tile;
  uvUpdated = vec2((tile + ${pad} + f * ${half}) / ${n}, ${pad} + uvUpdated.y * ${half});
}
#endif
#ifdef STUDFADE
{
  float d = length(positionUpdated.xz - studFade.xy);
  float k = clamp((studFade.w - d) / max(studFade.w - studFade.z, 0.001), 0.0, 1.0);
  k = k * k * (3.0 - 2.0 * k);
  positionUpdated.y -= ${STUD_LIFT_ATTRIBUTE} * (1.0 - k) + (k < 0.001 ? 0.02 : 0.0);
}
#endif
`,
    };
  }
}
