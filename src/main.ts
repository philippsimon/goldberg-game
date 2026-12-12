import { UniversalCamera } from '@babylonjs/core/Cameras/universalCamera.js';
import { Constants } from '@babylonjs/core/Engines/constants.js';
import { Engine } from '@babylonjs/core/Engines/engine.js';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture.js';
import { Texture } from '@babylonjs/core/Materials/Textures/texture.js';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { CreateGround } from '@babylonjs/core/Meshes/Builders/groundBuilder.js';
import { Scene } from '@babylonjs/core/scene.js';

import {
  clampToWorld,
  EYE_HEIGHT,
  groundHeight,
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
 * Original, procedurally generated pixel texture for one grass block top:
 * noisy green shades with a slightly darker border marking the block grid.
 * Nothing is copied from Minecraft assets.
 */
function createGrassTexture(scene: Scene): RawTexture {
  const rand = mulberry32(20261212);
  const data = new Uint8Array(TEXTURE_SIZE * TEXTURE_SIZE * 4);
  for (let y = 0; y < TEXTURE_SIZE; y++) {
    for (let x = 0; x < TEXTURE_SIZE; x++) {
      const i = (y * TEXTURE_SIZE + x) * 4;
      const shade = 0.75 + rand() * 0.25;
      const border =
        x === 0 || y === 0 || x === TEXTURE_SIZE - 1 || y === TEXTURE_SIZE - 1
          ? 0.82
          : 1;
      data[i] = 88 * shade * border;
      data[i + 1] = 160 * shade * border;
      data[i + 2] = 68 * shade * border;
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
  texture.wrapU = Texture.WRAP_ADDRESSMODE;
  texture.wrapV = Texture.WRAP_ADDRESSMODE;
  texture.anisotropicFilteringLevel = 8;
  // Tile the block texture once per block across the whole flat map.
  texture.uScale = WORLD_SIZE;
  texture.vScale = WORLD_SIZE;
  return texture;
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
  groundMaterial.diffuseTexture = createGrassTexture(scene);
  groundMaterial.specularColor = Color3.Black();
  ground.material = groundMaterial;
  ground.position.y = groundHeight(0, 0);

  const camera = new UniversalCamera(
    'player',
    new Vector3(0, groundHeight(0, 0) + EYE_HEIGHT, 0),
    scene,
  );
  camera.minZ = 0.1;
  camera.inertia = 0; // Snappy, Minecraft-like mouse look.
  camera.angularSensibility = 600;
  camera.setTarget(new Vector3(0, EYE_HEIGHT, 10));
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
      camera.position.addInPlace(step);
    }

    // Stay inside the map at constant eye height on the flat ground.
    const clamped = clampToWorld(camera.position.x, camera.position.z);
    camera.position.x = clamped.x;
    camera.position.z = clamped.z;
    camera.position.y = groundHeight(clamped.x, clamped.z) + EYE_HEIGHT;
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
  };
}

main();
