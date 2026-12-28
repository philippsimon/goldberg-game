/**
 * Draws the toy cars and brick animals near the player (REQ-094,
 * REQ-098) and what flies about in crashes (REQ-097). Each body is one
 * mesh with vertex colours, so many parked cars stay cheap.
 */

import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder.js';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { CarPlace } from '../cars.ts';
import { vehicleLook } from '../vehicles.ts';
import { BASE, buildVehicle, type CarMeshBuilder, CHROME, type Rgb, type Seat } from './vehicleModels.ts';

interface Shown {
  node: TransformNode;
  /** The body first, then the legs of an animal. */
  meshes: Mesh[];
  legs: TransformNode[];
  seat: Seat;
  /** Walk phase and pace of an animal. */
  phase: number;
  pace: number;
}

interface Bit {
  mesh: Mesh;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  smoke: boolean;
}

/** Most flying pieces at once, so big crashes stay smooth on tablets. */
const MAX_BITS = 90;

/** Flying bricks of a crash and the smoke of damaged cars (REQ-097). */
export class CrashView {
  private readonly bits: Bit[] = [];
  private readonly materials = new Map<string, StandardMaterial>();

  constructor(private readonly scene: Scene) {}

  private material(color: Rgb, alpha = 1): StandardMaterial {
    const key = `${color.join()},${alpha}`;
    let m = this.materials.get(key);
    if (!m) {
      m = new StandardMaterial(`crash${key}`, this.scene);
      m.diffuseColor = new Color3(color[0] / 255, color[1] / 255, color[2] / 255);
      m.specularColor = new Color3(0.1, 0.1, 0.1);
      m.alpha = alpha;
      this.materials.set(key, m);
    }
    return m;
  }

  private add(mesh: Mesh, x: number, y: number, z: number, bit: Omit<Bit, 'mesh' | 'age'>): void {
    mesh.isPickable = false;
    mesh.position.set(x, y, z);
    this.bits.push({ mesh, age: 0, ...bit });
  }

  /** `count` small bricks fly apart. */
  bricks(x: number, y: number, z: number, color: Rgb, count: number): void {
    for (let i = 0; i < count && this.bits.length < MAX_BITS; i++) {
      const mesh = CreateBox('crashBrick', { width: 0.9, depth: 0.9 + (i % 2) * 0.9, height: 0.8 }, this.scene);
      mesh.material = this.material(color);
      const a = Math.random() * Math.PI * 2;
      const v = 4 + Math.random() * 12;
      this.add(mesh, x + Math.sin(a), y + Math.random() * 3, z + Math.cos(a), {
        vx: Math.sin(a) * v,
        vy: 8 + Math.random() * 14,
        vz: Math.cos(a) * v,
        life: 1.4,
        smoke: false,
      });
    }
  }

  /** A car or brick animal falls apart into bricks. */
  wreck(car: CarPlace): void {
    const { paint, spec } = vehicleLook(car.id);
    this.bricks(car.x, car.y + 1, car.z, paint, 18);
    if (spec.animal) {
      this.bricks(car.x, car.y + 1, car.z, [244, 244, 240], 10);
      return;
    }
    this.bricks(car.x, car.y + 1, car.z, BASE, 8);
    this.bricks(car.x, car.y + 1, car.z, CHROME, 6);
    for (let i = 0; i < 8; i++) this.smoke(car.x, car.y + 2, car.z);
  }

  /** One puff of smoke. */
  smoke(x: number, y: number, z: number): void {
    if (this.bits.length >= MAX_BITS) return;
    const mesh = CreateSphere('carSmoke', { diameter: 1.4, segments: 6 }, this.scene);
    mesh.material = this.material([110, 110, 114], 0.45);
    const drift = (): number => (Math.random() - 0.5) * 3;
    this.add(mesh, x + drift() / 2, y, z + drift() / 2, { vx: drift(), vy: 6, vz: drift(), life: 1.1, smoke: true });
  }

  update(dt: number): void {
    for (let i = this.bits.length - 1; i >= 0; i--) {
      const b = this.bits[i]!;
      b.age += dt;
      if (b.age > b.life) {
        b.mesh.dispose();
        this.bits.splice(i, 1);
        continue;
      }
      if (b.smoke) b.mesh.scaling.setAll(1 + b.age * 1.8);
      else {
        b.vy -= 45 * dt;
        b.mesh.rotation.x += dt * 7;
        b.mesh.rotation.z += dt * 5;
      }
      b.mesh.position.addInPlaceFromFloats(b.vx * dt, b.vy * dt, b.vz * dt);
    }
  }
}

/** Draws the cars near the player. */
export class CarView {
  private readonly shown = new Map<number, Shown>();
  private readonly paint: StandardMaterial;
  /** Animals shine less than lacquered cars. */
  private readonly brick: StandardMaterial;

  constructor(private readonly scene: Scene) {
    this.paint = new StandardMaterial('carPaint', scene);
    // Colours come from the vertices; a bright highlight looks lacquered.
    this.paint.diffuseColor = Color3.White();
    this.paint.specularColor = new Color3(0.55, 0.55, 0.55);
    this.paint.specularPower = 48;
    this.brick = new StandardMaterial('animalBrick', scene);
    this.brick.diffuseColor = Color3.White();
    this.brick.specularColor = new Color3(0.08, 0.08, 0.08);
  }

  /** Put a car at a place, `pitch` nose-up; kerbs and slopes ease in over `dt`. */
  show(id: number, x: number, y: number, z: number, yaw: number, pitch: number, dt: number): void {
    let s = this.shown.get(id);
    let k = 1 - Math.exp(-dt * 14);
    if (!s) {
      s = this.create(id);
      this.shown.set(id, s);
      k = 1;
    }
    // Legs swing with the way covered, whoever rides.
    const p = s.node.position;
    if (s.legs.length > 0 && dt > 0) {
      const speed = Math.min(60, Math.hypot(x - p.x, z - p.z) / dt);
      s.pace += (speed - s.pace) * Math.min(1, dt * 10);
      s.phase = (s.phase + Math.min(s.pace * 0.9, 16) * dt) % (Math.PI * 2);
      const swing = Math.min(0.8, s.pace * 0.06) * Math.sin(s.phase);
      s.legs.forEach((leg, i) => leg.rotation.set(i % 4 === 0 || i % 4 === 3 ? swing : -swing, 0, 0));
    }
    p.set(x, p.y + (y - p.y) * k, z);
    s.node.rotation.set(s.node.rotation.x + (-pitch - s.node.rotation.x) * k, yaw, 0);
  }

  /** Where the driver stands: head out of the roof, or on an animal's back. */
  seat(c: CarPlace): { x: number; y: number; z: number } {
    const s = this.shown.get(c.id);
    const seat = s?.seat ?? { z: 0, y: 0 };
    return { x: c.x + Math.sin(c.yaw) * seat.z, y: (s?.node.position.y ?? c.y) + seat.y, z: c.z + Math.cos(c.yaw) * seat.z };
  }

  /** Remove the cars that are not in `ids` (driven or walked away from). */
  keep(ids: ReadonlySet<number>): void {
    for (const [id, s] of this.shown) {
      if (ids.has(id)) continue;
      s.node.dispose();
      this.shown.delete(id);
    }
  }

  /** Draw a car over everything else, e.g. under a tree crown. */
  setOnTop(id: number, onTop: boolean): void {
    for (const mesh of this.shown.get(id)?.meshes ?? []) mesh.renderingGroupId = onTop ? 1 : 0;
  }

  get meshes(): Mesh[] {
    return [...this.shown.values()].flatMap((s) => s.meshes);
  }

  private create(id: number): Shown {
    const { kind, spec, paint } = vehicleLook(id);
    const model = buildVehicle(kind, paint);
    const node = new TransformNode(`car${id}`, this.scene);
    const look = spec.animal ? this.brick : this.paint;
    const meshes = [this.mesh(`${kind}${id}`, model.body, look, node)];
    const legs = model.legs.map((l) => {
      const joint = new TransformNode(`${kind}${id}Leg`, this.scene);
      joint.parent = node;
      joint.position.set(l.x, l.y, l.z);
      meshes.push(this.mesh(`${kind}${id}Leg`, l.mesh, look, joint));
      return joint;
    });
    return { node, meshes, legs, seat: model.seat, phase: 0, pace: 0 };
  }

  private mesh(name: string, built: CarMeshBuilder, material: StandardMaterial, parent: TransformNode): Mesh {
    const mesh = new Mesh(name, this.scene);
    const data = new VertexData();
    data.positions = built.positions;
    data.indices = built.indices;
    data.normals = built.normals;
    data.colors = built.colors;
    data.applyToMesh(mesh);
    mesh.material = material;
    mesh.isPickable = false;
    mesh.parent = parent;
    return mesh;
  }
}
