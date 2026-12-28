/**
 * Throwables in flight and their bursts (REQ-062, REQ-063): a blue water
 * bomb with a splash of drops, or a snowball with a puff of snow.
 */

import '@babylonjs/core/Meshes/instancedMesh.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder.js';
import type { InstancedMesh } from '@babylonjs/core/Meshes/instancedMesh.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { Season } from '../season.ts';

/** Drops in one burst and how long they fly (seconds). */
const DROPS = 24;
const DROP_LIFE = 0.6;
const DROP_GRAVITY = 30;

interface Drop {
  mesh: InstancedMesh;
  vx: number;
  vy: number;
  vz: number;
  age: number;
}

/** The season's throws, tank shots and the fire engine's water (REQ-101). */
export type BallKind = Season | 'shell' | 'spray';

export interface ThrowFx {
  /** A new mesh for something flying. */
  ball(kind: BallKind): InstancedMesh;
  /** A burst of drops or snow at a point. */
  burst(kind: Season, x: number, y: number, z: number, count?: number): void;
  /** Move the drops; call every frame. */
  update(dt: number): void;
}

function mat(scene: Scene, name: string, rgb: [number, number, number], alpha: number): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.diffuseColor = new Color3(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255);
  m.specularColor = new Color3(0.4, 0.4, 0.4);
  m.alpha = alpha;
  return m;
}

export function createThrowFx(scene: Scene): ThrowFx {
  const template = (name: string, d: number, m: StandardMaterial, squash = 1): Mesh => {
    const s = CreateSphere(name, { diameter: d, segments: 8 }, scene);
    s.scaling.y = squash;
    s.material = m;
    s.isPickable = false;
    s.isVisible = false;
    return s;
  };
  const water = mat(scene, 'waterBomb', [70, 150, 235], 0.8);
  const snow = mat(scene, 'snowball', [246, 248, 252], 1);
  const shell = mat(scene, 'tankShell', [52, 52, 58], 1);
  const balls: Record<BallKind, Mesh> = {
    shell: template('tankShellBall', 1.1, shell),
    spray: template('sprayDrop', 1, water),
    summer: template('waterBombBall', 0.9, water, 0.85),
    winter: template('snowballBall', 0.8, snow),
  };
  const drops: Record<Season, Mesh> = {
    summer: template('waterDrop', 0.5, water),
    winter: template('snowFlake', 0.5, snow),
  };
  const flying: Drop[] = [];
  return {
    ball(kind) {
      const m = balls[kind].createInstance(`${kind}Ball`);
      m.isPickable = false;
      return m;
    },
    burst(kind, x, y, z, count = DROPS) {
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + Math.random() * 0.4;
        const s = 4 + Math.random() * 5;
        const mesh = drops[kind].createInstance('drop');
        mesh.isPickable = false;
        mesh.position.set(x, y, z);
        flying.push({ mesh, vx: Math.cos(a) * s, vy: 4 + Math.random() * 7, vz: Math.sin(a) * s, age: 0 });
      }
    },
    update(dt) {
      for (let i = flying.length - 1; i >= 0; i--) {
        const d = flying[i]!;
        d.age += dt;
        if (d.age >= DROP_LIFE) {
          d.mesh.dispose();
          flying.splice(i, 1);
          continue;
        }
        d.vy -= DROP_GRAVITY * dt;
        d.mesh.position.x += d.vx * dt;
        d.mesh.position.y += d.vy * dt;
        d.mesh.position.z += d.vz * dt;
        d.mesh.scaling.setAll(1 - d.age / DROP_LIFE);
      }
    },
  };
}
