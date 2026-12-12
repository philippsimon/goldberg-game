import { UniversalCamera } from '@babylonjs/core/Cameras/universalCamera.js';
import { Constants } from '@babylonjs/core/Engines/constants.js';
import { Engine } from '@babylonjs/core/Engines/engine.js';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture.js';
import { Texture } from '@babylonjs/core/Materials/Textures/texture.js';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color.js';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
// Side-effect import: registers the thin-instance API on Mesh.
import '@babylonjs/core/Meshes/thinInstanceMesh.js';
import { Scene } from '@babylonjs/core/scene.js';

import { decodeWorld } from './map/binary.ts';
import { AIR, BLOCK_NAMES, type BlockName, isSolid } from './map/blocks.ts';
import { resolveCollision } from './map/collision.ts';
import { getBlock, type VoxelWorld } from './map/model.ts';
import { clampToWorld, EDGE_MARGIN, EYE_HEIGHT, WALK_SPEED } from './world.ts';

const TEXTURE_SIZE = 16;
const MAX_PITCH = Math.PI / 2 - 0.01;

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

function createBlockMaterial(
  scene: Scene,
  name: BlockName,
  pixel: PixelFn,
  seed: number,
): StandardMaterial {
  const rand = mulberry32(seed);
  const data = new Uint8Array(TEXTURE_SIZE * TEXTURE_SIZE * 4);
  for (let y = 0; y < TEXTURE_SIZE; y++) {
    for (let x = 0; x < TEXTURE_SIZE; x++) {
      const i = (y * TEXTURE_SIZE + x) * 4;
      const [r, g, b] = pixel(x, y, rand);
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  }
  const texture = new RawTexture(
    data,
    TEXTURE_SIZE,
    TEXTURE_SIZE,
    Constants.TEXTUREFORMAT_RGBA,
    scene,
    true,
    false,
    Texture.NEAREST_SAMPLINGMODE,
  );
  texture.name = name;
  texture.wrapU = Texture.WRAP_ADDRESSMODE;
  texture.wrapV = Texture.WRAP_ADDRESSMODE;
  texture.anisotropicFilteringLevel = 8;
  const material = new StandardMaterial(`${name}Mat`, scene);
  material.diffuseTexture = texture;
  material.specularColor = Color3.Black();
  return material;
}

/**
 * Render the voxel world: one thin-instanced unit box per block type,
 * covering every solid block with at least one visible face. Interior
 * voxels (e.g., dirt below the surface) are skipped until destruction
 * exposes them (REQ-023).
 */
function renderWorld(scene: Scene, world: VoxelWorld): void {
  const half = world.sizeX / 2;
  const halfZ = world.sizeZ / 2;
  // Out-of-grid cells never face the player: treat them (and everything
  // below the world) as solid so edge/bottom faces are culled.
  const hides = (x: number, y: number, z: number): boolean => {
    if (y >= world.height) return false;
    if (y < 0 || x < -half || x >= half || z < -halfZ || z >= halfZ)
      return true;
    return isSolid(getBlock(world, x, y, z));
  };
  const buckets = new Map<number, number[]>();
  for (let y = 0; y < world.height; y++) {
    for (let z = -halfZ; z < halfZ; z++) {
      for (let x = -half; x < half; x++) {
        const id = getBlock(world, x, y, z);
        if (id === AIR) continue;
        const exposed =
          !hides(x + 1, y, z) ||
          !hides(x - 1, y, z) ||
          !hides(x, y + 1, z) ||
          !hides(x, y - 1, z) ||
          !hides(x, y, z + 1) ||
          !hides(x, y, z - 1);
        if (!exposed) continue;
        let bucket = buckets.get(id);
        if (!bucket) {
          bucket = [];
          buckets.set(id, bucket);
        }
        // A block at grid (x, y, z) occupies [x, x+1); boxes are centered.
        bucket.push(x + 0.5, y + 0.5, z + 0.5);
      }
    }
  }
  for (const [id, centers] of buckets) {
    const name = BLOCK_NAMES[id];
    const pixel = name && BLOCK_PIXELS[name];
    if (!name || !pixel) continue;
    const mesh = CreateBox(`${name}Blocks`, { size: 1 }, scene);
    mesh.material = createBlockMaterial(scene, name, pixel, 1000 + id);
    const matrices = new Float32Array((centers.length / 3) * 16);
    for (let i = 0; i < centers.length / 3; i++) {
      Matrix.Translation(
        centers[i * 3]!,
        centers[i * 3 + 1]!,
        centers[i * 3 + 2]!,
      ).copyToArray(matrices, i * 16);
    }
    mesh.thinInstanceSetBuffer('matrix', matrices, 16);
    mesh.freezeWorldMatrix();
  }
}

function createScene(
  engine: Engine,
  canvas: HTMLCanvasElement,
  world: VoxelWorld,
): Scene {
  const scene = new Scene(engine);
  const skyColor = new Color4(0.47, 0.74, 1, 1);
  scene.clearColor = skyColor;

  // Gentle distance fog toward the sky color gives a motion/depth cue.
  scene.fogMode = Scene.FOGMODE_LINEAR;
  scene.fogColor = new Color3(skyColor.r, skyColor.g, skyColor.b);
  scene.fogStart = world.sizeX * 0.6;
  scene.fogEnd = world.sizeX * 1.6;

  const light = new HemisphericLight('sun', new Vector3(0.3, 1, 0.2), scene);
  light.intensity = 1.0;

  renderWorld(scene, world);

  const eyeY = world.groundTop + EYE_HEIGHT;
  const camera = new UniversalCamera('player', new Vector3(0, eyeY, 0), scene);
  camera.minZ = 0.1;
  camera.inertia = 0; // Snappy, Minecraft-like mouse look.
  camera.angularSensibility = 600;
  // Face the two school buildings in the south-west on spawn.
  camera.setTarget(new Vector3(-14, eyeY, -14));
  // Mouse look only; WASD movement is handled explicitly below.
  camera.inputs.removeByType('FreeCameraKeyboardMoveInput');
  camera.attachControl(canvas, true);

  // Track physical keys so the controls work on any keyboard layout position
  // equivalent to W/A/S/D.
  const pressed = new Set<string>();
  window.addEventListener('keydown', (e) => pressed.add(e.code));
  window.addEventListener('keyup', (e) => pressed.delete(e.code));
  window.addEventListener('blur', () => pressed.clear());

  const halfMap = world.sizeX / 2;
  scene.onBeforeRenderObservable.add(() => {
    // Keep the view from flipping over.
    camera.rotation.x = Math.min(
      MAX_PITCH,
      Math.max(-MAX_PITCH, camera.rotation.x),
    );

    const dt = engine.getDeltaTime() / 1000;
    const move = new Vector3(0, 0, 0);
    if (pressed.has('KeyW')) move.z += 1;
    if (pressed.has('KeyS')) move.z -= 1;
    if (pressed.has('KeyA')) move.x -= 1;
    if (pressed.has('KeyD')) move.x += 1;

    if (move.lengthSquared() > 0) {
      // Walk on the horizontal plane relative to the view direction.
      const forward = camera.getDirection(Vector3.Forward());
      forward.y = 0;
      forward.normalize();
      const right = camera.getDirection(Vector3.Right());
      right.y = 0;
      right.normalize();
      move.normalize();
      const step = forward
        .scale(move.z)
        .add(right.scale(move.x))
        .scale(WALK_SPEED * dt);
      const fromX = camera.position.x;
      const fromZ = camera.position.z;
      camera.position.addInPlace(step);
      // Stop at solid voxels (slide along walls) and stay inside the map.
      const clamped = clampToWorld(
        camera.position.x,
        camera.position.z,
        EDGE_MARGIN,
        halfMap,
      );
      const resolved = resolveCollision(
        world,
        fromX,
        fromZ,
        clamped.x,
        clamped.z,
      );
      camera.position.x = resolved.x;
      camera.position.z = resolved.z;
    }

    // Constant eye height above the walking surface.
    camera.position.y = eyeY;
  });

  return scene;
}

function showHintError(message: string): void {
  const hint = document.getElementById('hint');
  if (hint) hint.textContent = message;
}

async function main(): Promise<void> {
  const canvas = document.getElementById('renderCanvas') as HTMLCanvasElement;
  const hint = document.getElementById('hint');

  let engine: Engine;
  try {
    engine = new Engine(canvas, true);
  } catch {
    showHintError(
      'Dieses Gerät/dieser Browser unterstützt das benötigte WebGL nicht. / ' +
        'This device/browser does not support the required WebGL.',
    );
    return;
  }

  let world: VoxelWorld;
  try {
    const response = await fetch('maps/goldberg.gmb');
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    world = decodeWorld(new Uint8Array(await response.arrayBuffer()));
  } catch {
    showHintError(
      'Karte konnte nicht geladen werden. / The map could not be loaded.',
    );
    return;
  }

  const scene = createScene(engine, canvas, world);

  canvas.addEventListener('click', () => {
    // Some browsers return a promise and reject when pointer lock is
    // unavailable; drag-look still works in that case.
    const result = canvas.requestPointerLock() as unknown;
    if (result instanceof Promise) {
      result.catch(() => undefined);
    }
  });
  document.addEventListener('pointerlockchange', () => {
    hint?.classList.toggle('hidden', document.pointerLockElement === canvas);
  });

  engine.runRenderLoop(() => {
    scene.render();
  });
  window.addEventListener('resize', () => {
    engine.resize();
  });

  // Read-only diagnostics hook for smoke tests and support; no game logic.
  const camera = scene.activeCamera as UniversalCamera;
  (window as unknown as Record<string, unknown>)['__gmsDebug'] = {
    getPlayerState: () => ({
      x: camera.position.x,
      y: camera.position.y,
      z: camera.position.z,
      rotX: camera.rotation.x,
      rotY: camera.rotation.y,
    }),
    getMeshes: () =>
      scene.meshes.map((m) => ({
        name: m.name,
        thinCount: (m as Mesh).thinInstanceCount,
        enabled: m.isEnabled(),
        visible: m.isVisible,
      })),
    getWorldInfo: () => ({
      sizeX: world.sizeX,
      sizeZ: world.sizeZ,
      height: world.height,
      groundTop: world.groundTop,
    }),
  };
}

void main();
