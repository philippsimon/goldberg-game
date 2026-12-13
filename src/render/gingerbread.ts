/**
 * Gingerbread men (REQ-087): flat brown cookie figures with white icing
 * (eyes, smile, buttons, cuffs), drawn from simple shapes like the teddy
 * (REQ-056) and animated with the same walking pose. Holding a player,
 * the arms reach forward. A hit flashes them; breaking leaves crumbs.
 */

import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder.js';
import { CreateCapsule } from '@babylonjs/core/Meshes/Builders/capsuleBuilder.js';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder.js';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { advancePhase, MotionFilter, teddyPose } from '../character.ts';
import type { MobState } from '../gingerbread.ts';

/** Snap instead of gliding when a state jumps this far (studs). */
const SNAP = 20;

interface Figure {
  root: TransformNode;
  body: TransformNode;
  armL: TransformNode;
  armR: TransformNode;
  legL: TransformNode;
  legR: TransformNode;
  shown: { x: number; y: number; z: number; yaw: number };
  filter: MotionFilter;
  phase: number;
  clock: number;
  flash: number;
  alive: boolean;
  hits: number;
}

interface Crumb {
  mesh: Mesh;
  vx: number;
  vy: number;
  vz: number;
  age: number;
}

function material(scene: Scene, name: string, rgb: [number, number, number]): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.diffuseColor = new Color3(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255);
  m.specularColor = new Color3(0.08, 0.06, 0.04);
  return m;
}

export class GingerbreadView {
  private readonly figures = new Map<number, Figure>();
  private readonly crumbs: Crumb[] = [];
  private readonly dough: StandardMaterial;
  /** Lighter dough for a moment after a hit. */
  private readonly doughHit: StandardMaterial;
  private readonly icing: StandardMaterial;
  private readonly buttons: StandardMaterial[];
  private visible = true;

  constructor(private readonly scene: Scene) {
    this.dough = material(scene, 'gingerDough', [176, 104, 48]);
    this.doughHit = material(scene, 'gingerDoughHit', [255, 220, 180]);
    this.doughHit.emissiveColor = new Color3(0.5, 0.35, 0.25);
    this.icing = material(scene, 'gingerIcing', [250, 248, 240]);
    this.buttons = [
      material(scene, 'gingerRed', [210, 40, 40]),
      material(scene, 'gingerGreen', [40, 160, 70]),
      material(scene, 'gingerYellow', [240, 200, 40]),
    ];
  }

  /** Show the gingerbread men as in `states`; `dt` for smoothing. */
  update(states: readonly MobState[], dt: number): void {
    for (const s of states) {
      let f = this.figures.get(s.id);
      if (!f) {
        f = this.create(s);
        this.figures.set(s.id, f);
      }
      if (f.alive && !s.alive) this.crumble(f.shown.x, f.shown.y, f.shown.z);
      if (s.alive && s.hits > f.hits) f.flash = 0.25;
      f.hits = s.hits;
      f.alive = s.alive;
      f.root.setEnabled(s.alive && this.visible);
      if (!s.alive) continue;
      const far = Math.hypot(s.x - f.shown.x, s.z - f.shown.z) > SNAP;
      const k = far ? 1 : 1 - Math.exp(-dt * 12);
      f.shown.x += (s.x - f.shown.x) * k;
      f.shown.y += (s.y - f.shown.y) * k;
      f.shown.z += (s.z - f.shown.z) * k;
      f.shown.yaw += Math.atan2(Math.sin(s.yaw - f.shown.yaw), Math.cos(s.yaw - f.shown.yaw)) * k;
      f.root.position.set(f.shown.x, f.shown.y, f.shown.z);
      f.root.rotation.y = f.shown.yaw;
      const motion = f.filter.update({ speed: s.speed, onGround: true, vy: 0 }, dt);
      f.phase = advancePhase(f.phase, motion, dt);
      f.clock += dt;
      const p = teddyPose(motion, f.phase, f.clock);
      // A stiff, zombie-like walk: arms half forward; reaching to hold.
      const reach = s.holding ? 1.5 : 0.9;
      f.body.position.y = p.bob;
      f.armL.rotation.set(-(reach + p.armL * 0.3), 0, 0);
      f.armR.rotation.set(-(reach + p.armR * 0.3), 0, 0);
      f.legL.rotation.x = -p.legL;
      f.legR.rotation.x = -p.legR;
      f.flash = Math.max(0, f.flash - dt);
      this.setFlash(f, f.flash > 0);
    }
    this.updateCrumbs(dt);
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    for (const f of this.figures.values()) f.root.setEnabled(visible && f.alive);
  }

  private setFlash(f: Figure, on: boolean): void {
    for (const m of f.root.getChildMeshes()) {
      if (m.material === this.dough && on) m.material = this.doughHit;
      else if (m.material === this.doughHit && !on) m.material = this.dough;
    }
  }

  private create(s: MobState): Figure {
    const scene = this.scene;
    const root = new TransformNode(`ginger${s.id}`, scene);
    const body = new TransformNode('gingerBody', scene);
    body.parent = root;
    const prep = (m: Mesh, parent: TransformNode, mat: StandardMaterial): Mesh => {
      m.parent = parent;
      m.material = mat;
      m.isPickable = false;
      return m;
    };
    // Flat cookie: about two studs wide, 0.6 deep, as tall as a teddy.
    const torso = prep(CreateCapsule('gingerTorso', { height: 2.2, radius: 0.85, tessellation: 12 }, scene), body, this.dough);
    torso.position.y = 2.25;
    torso.scaling.z = 0.4;
    const head = prep(
      CreateCylinder('gingerHead', { height: 0.6, diameter: 1.9, tessellation: 18 }, scene),
      body,
      this.dough,
    );
    head.rotation.x = Math.PI / 2;
    head.position.y = 3.85;
    const dot = (name: string, d: number, x: number, y: number, mat: StandardMaterial): void => {
      const m = prep(CreateSphere(name, { diameter: d, segments: 6 }, scene), body, mat);
      m.position.set(x, y, 0.32);
      m.scaling.z = 0.4;
    };
    dot('gingerEyeL', 0.26, 0.35, 4.05, this.icing);
    dot('gingerEyeR', 0.26, -0.35, 4.05, this.icing);
    // A smile of icing dots.
    for (let i = -2; i <= 2; i++) dot('gingerSmile', 0.13, i * 0.16, 3.5 + Math.abs(i) * 0.06, this.icing);
    for (let i = 0; i < 3; i++) dot('gingerButton', 0.3, 0, 2.85 - i * 0.55, this.buttons[i]!);
    const limb = (name: string, pivot: [number, number, number], length: number, radius: number) => {
      const joint = new TransformNode(`${name}Joint`, scene);
      joint.parent = root;
      joint.position.set(...pivot);
      const c = prep(CreateCapsule(name, { height: length, radius, tessellation: 10 }, scene), joint, this.dough);
      c.position.y = -length / 2 + radius * 0.6;
      c.scaling.z = 0.55;
      // A wavy icing cuff near the end.
      const cuff = prep(CreateBox(`${name}Cuff`, { width: radius * 2.05, height: 0.1, depth: radius * 1.2 }, scene), joint, this.icing);
      cuff.position.y = -length + radius * 1.6;
      return joint;
    };
    const armL = limb('gingerArmL', [0.95, 2.95, 0], 1.3, 0.3);
    const armR = limb('gingerArmR', [-0.95, 2.95, 0], 1.3, 0.3);
    const legL = limb('gingerLegL', [0.45, 1.35, 0], 1.4, 0.38);
    const legR = limb('gingerLegR', [-0.45, 1.35, 0], 1.4, 0.38);
    root.position.set(s.x, s.y, s.z);
    return {
      root,
      body,
      armL,
      armR,
      legL,
      legR,
      shown: { x: s.x, y: s.y, z: s.z, yaw: s.yaw },
      filter: new MotionFilter(),
      phase: 0,
      clock: 0,
      flash: 0,
      alive: false,
      hits: s.hits,
    };
  }

  /** Brown crumbs flying apart where one broke. */
  private crumble(x: number, y: number, z: number): void {
    for (let i = 0; i < 14; i++) {
      const mesh = CreateBox('gingerCrumb', { size: 0.35 + Math.random() * 0.3 }, this.scene);
      mesh.material = i % 5 === 0 ? this.icing : this.dough;
      mesh.isPickable = false;
      mesh.position.set(x, y + 1 + Math.random() * 3, z);
      const a = Math.random() * Math.PI * 2;
      const v = 3 + Math.random() * 5;
      this.crumbs.push({ mesh, vx: Math.sin(a) * v, vy: 4 + Math.random() * 6, vz: Math.cos(a) * v, age: 0 });
    }
  }

  private updateCrumbs(dt: number): void {
    for (let i = this.crumbs.length - 1; i >= 0; i--) {
      const c = this.crumbs[i]!;
      c.age += dt;
      c.vy -= 25 * dt;
      c.mesh.position.x += c.vx * dt;
      c.mesh.position.y += c.vy * dt;
      c.mesh.position.z += c.vz * dt;
      c.mesh.rotation.x += dt * 6;
      if (c.age > 1.2) {
        c.mesh.dispose();
        this.crumbs.splice(i, 1);
      }
    }
  }
}
