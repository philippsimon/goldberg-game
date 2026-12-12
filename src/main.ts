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
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder.js';
// Side-effect import: registers the thin-instance API on Mesh.
import '@babylonjs/core/Meshes/thinInstanceMesh.js';
import { Scene } from '@babylonjs/core/scene.js';

import {
  type BlockType,
  generateAllBuildingBlocks,
  resolveBuildingCollision,
} from './buildings.ts';
import { type GroundType, groundTypeAt } from './ground.ts';
import {
  clampToWorld,
  EYE_HEIGHT,
  groundHeight,
  HALF_SIZE,
  WALK_SPEED,
  WORLD_SIZE,
} from './world.ts';

const TEXTURE_SIZE = 16;
const MAX_PITCH = Math.PI / 2 - 0.01;

/** Deterministic PRNG so the procedural texture is reproducible. */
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

/**
 * Original, procedurally generated pixel textures. Nothing is copied
 * from Minecraft assets; colors only approximate the real buildings.
 */
function createPixelTexture(
  scene: Scene,
  name: string,
  seed: number,
  pixel: (x: number, y: number, rand: () => number) => [number, number, number],
): RawTexture {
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
  return texture;
}

const isEdge = (x: number, y: number): boolean =>
  x === 0 || y === 0 || x === TEXTURE_SIZE - 1 || y === TEXTURE_SIZE - 1;

/** Per-ground-type pixel colors, approximating the satellite imagery. */
function groundPixel(
  type: GroundType,
  x: number,
  y: number,
  rand: () => number,
): [number, number, number] {
  const edge = isEdge(x, y);
  switch (type) {
    case 'grass': {
      const s = (0.75 + rand() * 0.25) * (edge ? 0.82 : 1);
      return [88 * s, 160 * s, 68 * s];
    }
    case 'street': {
      const s = (0.88 + rand() * 0.12) * (edge ? 0.96 : 1);
      return [74 * s, 76 * s, 80 * s];
    }
    case 'paved': {
      const s = (0.9 + rand() * 0.1) * (edge ? 0.8 : 1);
      return [170 * s, 168 * s, 162 * s];
    }
    case 'sport': {
      const s = (0.85 + rand() * 0.15) * (edge ? 0.9 : 1);
      return [178 * s, 76 * s, 58 * s];
    }
  }
}

/**
 * One texture for the whole ground: every block cell gets 16x16 pixels of
 * its ground type (grass, street ring, paved courtyard, red sports field).
 */
function createGroundTexture(scene: Scene): RawTexture {
  const size = WORLD_SIZE * TEXTURE_SIZE;
  const data = new Uint8Array(size * size * 4);
  const rand = mulberry32(20261213);
  for (let bz = 0; bz < WORLD_SIZE; bz++) {
    for (let bx = 0; bx < WORLD_SIZE; bx++) {
      const type = groundTypeAt(bx - HALF_SIZE, bz - HALF_SIZE);
      for (let py = 0; py < TEXTURE_SIZE; py++) {
        for (let px = 0; px < TEXTURE_SIZE; px++) {
          const gx = bx * TEXTURE_SIZE + px;
          const gy = bz * TEXTURE_SIZE + py;
          const i = (gy * size + gx) * 4;
          const [r, g, b] = groundPixel(type, px, py, rand);
          data[i] = r;
          data[i + 1] = g;
          data[i + 2] = b;
          data[i + 3] = 255;
        }
      }
    }
  }
  const texture = new RawTexture(
    data,
    size,
    size,
    Constants.TEXTUREFORMAT_RGBA,
    scene,
    true,
    false,
    Texture.NEAREST_SAMPLINGMODE,
  );
  texture.name = 'ground';
  texture.anisotropicFilteringLevel = 8;
  return texture;
}

/** Light beige plaster facade, as on the real campus buildings. */
function createWallTexture(scene: Scene): RawTexture {
  return createPixelTexture(scene, 'wall', 11, (x, y, rand) => {
    const shade = (0.92 + rand() * 0.08) * (isEdge(x, y) ? 0.93 : 1);
    return [214 * shade, 205 * shade, 186 * shade];
  });
}

/** Dark glass pane with a light frame border. */
function createWindowTexture(scene: Scene): RawTexture {
  return createPixelTexture(scene, 'window', 22, (x, y, rand) => {
    if (isEdge(x, y)) return [205, 205, 200];
    const shade = 0.85 + rand() * 0.15;
    const streak = (x + y) % 7 === 0 ? 1.35 : 1;
    return [52 * shade * streak, 74 * shade * streak, 96 * shade * streak];
  });
}

/** Flat gravel/greenery roof, grey-green like the aerial photos. */
function createRoofTexture(scene: Scene): RawTexture {
  return createPixelTexture(scene, 'roof', 33, (x, y, rand) => {
    const shade = (0.8 + rand() * 0.2) * (isEdge(x, y) ? 0.9 : 1);
    const green = rand() > 0.8 ? 1.15 : 1;
    return [118 * shade, 124 * shade * green, 108 * shade];
  });
}

function createBlockMaterial(
  scene: Scene,
  name: string,
  texture: RawTexture,
): StandardMaterial {
  const material = new StandardMaterial(name, scene);
  material.diffuseTexture = texture;
  material.specularColor = Color3.Black();
  return material;
}

/** Render all building blocks as one thin-instanced mesh per block type. */
function createBuildings(scene: Scene): void {
  const materials: Record<BlockType, StandardMaterial> = {
    wall: createBlockMaterial(scene, 'wallMat', createWallTexture(scene)),
    window: createBlockMaterial(scene, 'windowMat', createWindowTexture(scene)),
    roof: createBlockMaterial(scene, 'roofMat', createRoofTexture(scene)),
  };
  const blocks = generateAllBuildingBlocks();
  for (const type of ['wall', 'window', 'roof'] as const) {
    const ofType = blocks.filter((b) => b.type === type);
    if (ofType.length === 0) continue;
    const mesh = CreateBox(`${type}Blocks`, { size: 1 }, scene);
    mesh.material = materials[type];
    const matrices = new Float32Array(ofType.length * 16);
    ofType.forEach((b, i) => {
      // A block at grid (x, y, z) occupies [x, x+1) etc.; boxes are centered.
      Matrix.Translation(b.x + 0.5, b.y + 0.5, b.z + 0.5).copyToArray(
        matrices,
        i * 16,
      );
    });
    mesh.thinInstanceSetBuffer('matrix', matrices, 16);
    mesh.freezeWorldMatrix();
  }
}

function createScene(engine: Engine, canvas: HTMLCanvasElement): Scene {
  const scene = new Scene(engine);
  const skyColor = new Color4(0.47, 0.74, 1, 1);
  scene.clearColor = skyColor;

  // Gentle distance fog toward the sky color gives a motion/depth cue.
  scene.fogMode = Scene.FOGMODE_LINEAR;
  scene.fogColor = new Color3(skyColor.r, skyColor.g, skyColor.b);
  scene.fogStart = WORLD_SIZE * 0.6;
  scene.fogEnd = WORLD_SIZE * 1.6;

  const light = new HemisphericLight('sun', new Vector3(0.3, 1, 0.2), scene);
  light.intensity = 1.0;

  const ground = CreateGround('ground', {
    width: WORLD_SIZE,
    height: WORLD_SIZE,
  });
  const groundMaterial = new StandardMaterial('groundMat', scene);
  groundMaterial.diffuseTexture = createGroundTexture(scene);
  groundMaterial.specularColor = Color3.Black();
  ground.material = groundMaterial;
  ground.position.y = groundHeight(0, 0);

  createBuildings(scene);

  const camera = new UniversalCamera(
    'player',
    new Vector3(0, groundHeight(0, 0) + EYE_HEIGHT, 0),
    scene,
  );
  camera.minZ = 0.1;
  camera.inertia = 0; // Snappy, Minecraft-like mouse look.
  camera.angularSensibility = 600;
  // Face the two school buildings in the south-west on spawn.
  camera.setTarget(new Vector3(-14, EYE_HEIGHT, -14));
  // Mouse look only; WASD movement is handled explicitly below.
  camera.inputs.removeByType('FreeCameraKeyboardMoveInput');
  camera.attachControl(canvas, true);

  // Track physical keys so the controls work on any keyboard layout position
  // equivalent to W/A/S/D.
  const pressed = new Set<string>();
  window.addEventListener('keydown', (e) => pressed.add(e.code));
  window.addEventListener('keyup', (e) => pressed.delete(e.code));
  window.addEventListener('blur', () => pressed.clear());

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
      // Stop at building walls (slide along them) and stay inside the map.
      const clamped = clampToWorld(camera.position.x, camera.position.z);
      const resolved = resolveBuildingCollision(
        fromX,
        fromZ,
        clamped.x,
        clamped.z,
      );
      camera.position.x = resolved.x;
      camera.position.z = resolved.z;
    }

    // Constant eye height on the flat ground.
    camera.position.y =
      groundHeight(camera.position.x, camera.position.z) + EYE_HEIGHT;
  });

  return scene;
}

function main(): void {
  const canvas = document.getElementById('renderCanvas') as HTMLCanvasElement;
  const hint = document.getElementById('hint');

  let engine: Engine;
  try {
    engine = new Engine(canvas, true);
  } catch {
    if (hint) {
      hint.textContent =
        'Dieses Gerät/dieser Browser unterstützt das benötigte WebGL nicht. / ' +
        'This device/browser does not support the required WebGL.';
    }
    return;
  }

  const scene = createScene(engine, canvas);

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
    getAttachedInputs: () => Object.keys(camera.inputs.attached),
    getMeshes: () =>
      scene.meshes.map((m) => ({
        name: m.name,
        thinCount: m.thinInstanceCount,
        enabled: m.isEnabled(),
        visible: m.isVisible,
      })),
  };
}

main();
