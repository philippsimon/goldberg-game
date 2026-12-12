/**
 * A teddy character (REQ-056) built from simple shapes: round head with
 * ears, snout and eyes, round body with a light belly, short arms and
 * legs that swing at shoulder and hip joints. Toy-figure size; the model
 * faces +z and stands on y = 0 of its root.
 */

import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { CreateCapsule } from '@babylonjs/core/Meshes/Builders/capsuleBuilder.js';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { TeddyPose } from '../character.ts';

export interface Teddy {
  root: TransformNode;
  /** Apply a pose (REQ-056). */
  pose(p: TeddyPose): void;
  setVisible(visible: boolean): void;
  /** Remove the teddy from the scene (a player left). */
  dispose(): void;
  /** Change the fur colour (each player has their own, REQ-059). */
  setFur(rgb: readonly [number, number, number]): void;
}

function material(scene: Scene, name: string, rgb: [number, number, number]): StandardMaterial {
  const m = new StandardMaterial(name, scene);
  m.diffuseColor = new Color3(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255);
  m.specularColor = new Color3(0.05, 0.05, 0.05);
  return m;
}

/** Fur colour of a teddy (brown by default). */
export function createTeddy(scene: Scene, fur: [number, number, number] = [150, 100, 60]): Teddy {
  const root = new TransformNode('teddy', scene);
  const furMat = material(scene, 'teddyFur', fur);
  const lightMat = material(scene, 'teddyLight', [232, 200, 160]);
  const darkMat = material(scene, 'teddyDark', [40, 28, 24]);
  const meshes: Mesh[] = [];
  const sphere = (
    name: string,
    d: number,
    pos: [number, number, number],
    mat: StandardMaterial,
    parent: TransformNode,
    scale: [number, number, number] = [1, 1, 1],
  ): Mesh => {
    const s = CreateSphere(name, { diameter: d, segments: 12 }, scene);
    s.position.set(...pos);
    s.scaling.set(...scale);
    s.material = mat;
    s.parent = parent;
    s.isPickable = false;
    meshes.push(s);
    return s;
  };
  const limb = (name: string, pivot: [number, number, number], length: number, radius: number) => {
    const joint = new TransformNode(`${name}Joint`, scene);
    joint.parent = root;
    joint.position.set(...pivot);
    const c = CreateCapsule(name, { height: length, radius, tessellation: 10, subdivisions: 1 }, scene);
    // Hanging down from the joint.
    c.position.y = -length / 2 + radius * 0.6;
    c.material = furMat;
    c.parent = joint;
    c.isPickable = false;
    meshes.push(c);
    return joint;
  };
  // Body: 4.8 units tall in all (four bricks), about two studs wide.
  const body = new TransformNode('teddyBody', scene);
  body.parent = root;
  sphere('teddyTorso', 2, [0, 2.15, 0], furMat, body, [0.95, 1.05, 0.8]);
  sphere('teddyBelly', 1.3, [0, 2.0, 0.45], lightMat, body, [0.9, 1.0, 0.5]);
  const head = new TransformNode('teddyHead', scene);
  head.parent = body;
  head.position.set(0, 3.85, 0);
  sphere('teddySkull', 1.7, [0, 0, 0], furMat, head);
  for (const side of [-1, 1]) {
    sphere('teddyEar', 0.62, [side * 0.62, 0.62, -0.05], furMat, head, [1, 1, 0.6]);
    sphere('teddyEarIn', 0.36, [side * 0.62, 0.62, 0.08], lightMat, head, [1, 1, 0.4]);
    sphere('teddyEye', 0.18, [side * 0.3, 0.18, 0.76], darkMat, head);
  }
  sphere('teddySnout', 0.7, [0, -0.18, 0.7], lightMat, head, [1, 0.8, 0.8]);
  sphere('teddyNose', 0.24, [0, -0.06, 0.98], darkMat, head, [1, 0.7, 0.7]);
  const armL = limb('teddyArmL', [0.85, 2.85, 0], 1.25, 0.27);
  const armR = limb('teddyArmR', [-0.85, 2.85, 0], 1.25, 0.27);
  const legL = limb('teddyLegL', [0.42, 1.25, 0], 1.3, 0.33);
  const legR = limb('teddyLegR', [-0.42, 1.25, 0], 1.3, 0.33);
  return {
    root,
    pose(p: TeddyPose): void {
      body.position.y = p.bob;
      armL.position.y = 2.85 + p.bob;
      armR.position.y = 2.85 + p.bob;
      armL.rotation.set(-p.armL, 0, p.armsUp * 2.2);
      armR.rotation.set(-p.armR, 0, -p.armsUp * 2.2);
      legL.rotation.x = -p.legL;
      legR.rotation.x = -p.legR;
    },
    setVisible(visible: boolean): void {
      root.setEnabled(visible);
    },
    dispose(): void {
      root.dispose(false, true);
    },
    setFur(rgb): void {
      furMat.diffuseColor = new Color3(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255);
    },
  };
}

/** Place a teddy at a foot position facing the yaw (radians). */
export function placeTeddy(t: Teddy, x: number, y: number, z: number, yaw: number): void {
  t.root.position = new Vector3(x, y, z);
  t.root.rotation.y = yaw;
}
