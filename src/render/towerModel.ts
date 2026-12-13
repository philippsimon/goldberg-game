/**
 * The water tower from afar (REQ-079): distance levels draw columns of
 * one height each and would melt the shaft and the tank into one block,
 * so the tower's columns show the ground there and this low-poly model
 * stands in until its chunks are drawn near. Its parts follow the brick
 * tower's measures (REQ-075).
 */

import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder.js';
import { CreateCylinder } from '@babylonjs/core/Meshes/Builders/cylinderBuilder.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { Scene } from '@babylonjs/core/scene.js';

import type { TowerPlace } from '../map/model.ts';
import { PLATE_HEIGHT, PLATES_PER_BRICK } from '../map/scale.ts';
import { TOWER } from '../map/waterTower.ts';

export type TowerColour = 'wall' | 'panel' | 'glass' | 'roof';

/** A round part: radii at its bottom and top (studs), brick rows. */
export interface TowerPart {
  bottom: number;
  top: number;
  from: number;
  to: number;
  colour: TowerColour;
}

const COLOURS: Record<TowerColour, [number, number, number]> = {
  wall: [228, 220, 196],
  panel: [240, 244, 250],
  glass: [70, 120, 170],
  roof: [158, 160, 158],
};

/** The round parts, bottom to top (rows as in TOWER). */
export function towerParts(): TowerPart[] {
  const { shaftTop, tankTop, restaurant, terrace, roof } = TOWER;
  return [
    { bottom: 7.5, top: 7.5, from: 0, to: shaftTop, colour: 'wall' },
    { bottom: 7.5, top: 13.6, from: shaftTop, to: shaftTop + 5, colour: 'wall' },
    { bottom: 14, top: 15, from: shaftTop + 5, to: tankTop, colour: 'panel' },
    { bottom: 15, top: 15, from: tankTop, to: restaurant + 1, colour: 'wall' },
    { bottom: 15, top: 15, from: restaurant + 1, to: terrace - 2, colour: 'glass' },
    { bottom: 15.5, top: 15.5, from: terrace - 2, to: terrace, colour: 'wall' },
    // Railing, stair housing, roof and dome; the terrace between is open.
    { bottom: 15.5, top: 15.5, from: terrace, to: terrace + 1, colour: 'wall' },
    { bottom: 7.5, top: 7.5, from: terrace, to: roof, colour: 'wall' },
    { bottom: 12.5, top: 12.5, from: roof, to: roof + 1, colour: 'roof' },
    { bottom: 8.5, top: 2.6, from: roof + 1, to: roof + 4, colour: 'wall' },
    { bottom: 0.5, top: 0.5, from: roof + 4, to: roof + 18, colour: 'roof' },
  ];
}

/** Build the model at the tower's place; hidden until shown. */
export function createTowerModel(scene: Scene, place: TowerPlace): TransformNode {
  const root = new TransformNode('waterTowerFar', scene);
  // The centre of the centre cell, on the floor layer.
  root.position.set(place.x + 0.5, place.base * PLATE_HEIGHT, place.z + 0.5);
  const materials = new Map<TowerColour, StandardMaterial>();
  const material = (c: TowerColour): StandardMaterial => {
    let m = materials.get(c);
    if (!m) {
      m = new StandardMaterial(`waterTower_${c}`, scene);
      const [r, g, b] = COLOURS[c];
      m.diffuseColor = new Color3(r / 255, g / 255, b / 255);
      m.specularColor = new Color3(0.1, 0.1, 0.1);
      m.freeze();
      materials.set(c, m);
    }
    return m;
  };
  const row = PLATES_PER_BRICK * PLATE_HEIGHT;
  towerParts().forEach((p, i) => {
    const height = (p.to - p.from) * row;
    const mesh = CreateCylinder(
      `waterTower_${i}`,
      { diameterBottom: 2 * p.bottom, diameterTop: 2 * p.top, height, tessellation: 24 },
      scene,
    );
    mesh.position.y = p.from * row + height / 2;
    mesh.material = material(p.colour);
    mesh.parent = root;
    mesh.isPickable = false;
  });
  // Twelve beige ribs on the tank.
  const tank = towerParts()[2]!;
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * 2 * Math.PI;
    const h = (tank.to - tank.from) * row;
    const rib = CreateBox(`waterTower_rib${k}`, { width: 1, depth: 1, height: h }, scene);
    rib.position.set(15 * Math.cos(a), tank.from * row + h / 2, 15 * Math.sin(a));
    rib.rotation.y = -a;
    rib.material = material('wall');
    rib.parent = root;
    rib.isPickable = false;
  }
  root.setEnabled(false);
  return root;
}
