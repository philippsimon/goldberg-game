import { UniversalCamera } from '@babylonjs/core/Cameras/universalCamera.js';
import { Engine } from '@babylonjs/core/Engines/engine.js';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { CreateLineSystem } from '@babylonjs/core/Meshes/Builders/linesBuilder.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';
import { Scene } from '@babylonjs/core/scene.js';

import { decodeWorld } from './map/binary.ts';
import { pieceAt, removePiece } from './map/pieces.ts';
import type { VoxelWorld } from './map/model.ts';
import { raycastBlock, type RayHit } from './map/raycast.ts';
import {
  metersToStuds,
  PLATE_HEIGHT,
  PLATES_PER_BRICK,
} from './map/scale.ts';
import {
  createPlayer,
  EYE_HEIGHT,
  type PlayerState,
  stepPlayer,
  WALK_SPEED,
} from './player.ts';
import {
  affectedChunks,
  buildChunkGeometry,
  chunkCount,
} from './render/chunkMesh.ts';
import { createAtlasMaterial } from './render/textures.ts';

const MAX_PITCH = Math.PI / 2 - 0.01;

/** The lowest piece cannot be broken so nobody falls out of the world. */
const UNBREAKABLE_Y = 0;

/**
 * Chunked voxel renderer (REQ-025): one mesh of exposed faces per chunk,
 * rebuilt only for chunks touched by a block change.
 */
class WorldRenderer {
  private readonly meshes = new Map<string, Mesh>();
  private readonly material: StandardMaterial;

  constructor(
    private readonly scene: Scene,
    private readonly world: VoxelWorld,
  ) {
    this.material = createAtlasMaterial(scene);
    const count = chunkCount(world);
    for (let cx = 0; cx < count.cx; cx++) {
      for (let cz = 0; cz < count.cz; cz++) this.rebuild(cx, cz);
    }
  }

  rebuild(cx: number, cz: number): void {
    const key = `${cx},${cz}`;
    this.meshes.get(key)?.dispose();
    this.meshes.delete(key);
    const geo = buildChunkGeometry(this.world, cx, cz);
    if (geo.indices.length === 0) return;
    const mesh = new Mesh(`chunk_${key}`, this.scene);
    const data = new VertexData();
    data.positions = geo.positions;
    data.normals = geo.normals;
    data.uvs = geo.uvs;
    data.indices = geo.indices;
    data.applyToMesh(mesh);
    mesh.material = this.material;
    mesh.isPickable = false;
    mesh.freezeWorldMatrix();
    this.meshes.set(key, mesh);
  }

  /** Rebuild every chunk touched by a change in the given x/z area. */
  areaChanged(x0: number, z0: number, x1: number, z1: number): void {
    const seen = new Set<string>();
    for (let x = x0; x <= x1; x++) {
      for (let z = z0; z <= z1; z++) {
        for (const c of affectedChunks(this.world, x, z)) {
          const key = `${c.cx},${c.cz}`;
          if (seen.has(key)) continue;
          seen.add(key);
          this.rebuild(c.cx, c.cz);
        }
      }
    }
  }

  get chunkMeshes(): Mesh[] {
    return [...this.meshes.values()];
  }
}

interface Game {
  scene: Scene;
  camera: UniversalCamera;
  renderer: WorldRenderer;
  getPlayer: () => PlayerState;
  getTarget: () => RayHit | null;
  breakTarget: () => boolean;
}

function createGame(
  engine: Engine,
  canvas: HTMLCanvasElement,
  world: VoxelWorld,
): Game {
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
  light.groundColor = new Color3(0.45, 0.45, 0.5);

  const renderer = new WorldRenderer(scene, world);

  const floorY = world.groundTop * PLATE_HEIGHT;
  let player = createPlayer(0, floorY, 0);
  const eyeY = floorY + EYE_HEIGHT;
  const camera = new UniversalCamera('player', new Vector3(0, eyeY, 0), scene);
  camera.minZ = 0.05;
  camera.inertia = 0; // Snappy, Minecraft-like mouse look.
  camera.angularSensibility = 600;
  // Face the two school buildings in the south-west on spawn.
  const look = metersToStuds(-14);
  camera.setTarget(new Vector3(look, eyeY, look));
  // Mouse look only; movement is handled by the player physics below.
  camera.inputs.removeByType('FreeCameraKeyboardMoveInput');
  camera.attachControl(canvas, true);

  // Edge outline of the targeted piece: a unit-high frame scaled on y to
  // the piece (one plate or a whole brick), slightly larger than it.
  const e = 0.502;
  const c = (x: number, y: number, z: number): Vector3 =>
    new Vector3(x * e, y * 0.5, z * e);
  const outline = CreateLineSystem(
    'targetOutline',
    {
      lines: [
        [c(-1, -1, -1), c(1, -1, -1), c(1, -1, 1), c(-1, -1, 1), c(-1, -1, -1)],
        [c(-1, 1, -1), c(1, 1, -1), c(1, 1, 1), c(-1, 1, 1), c(-1, 1, -1)],
        [c(-1, -1, -1), c(-1, 1, -1)],
        [c(1, -1, -1), c(1, 1, -1)],
        [c(1, -1, 1), c(1, 1, 1)],
        [c(-1, -1, 1), c(-1, 1, 1)],
      ],
    },
    scene,
  );
  outline.color = new Color3(0.05, 0.05, 0.05);
  outline.isPickable = false;
  outline.setEnabled(false);

  // Track physical keys so the controls work on any keyboard layout.
  const pressed = new Set<string>();
  window.addEventListener('keydown', (e) => {
    pressed.add(e.code);
    if (e.code === 'Space') e.preventDefault();
  });
  window.addEventListener('keyup', (e) => pressed.delete(e.code));
  window.addEventListener('blur', () => pressed.clear());

  let target: RayHit | null = null;
  const updateTarget = (): void => {
    const dir = camera.getDirection(Vector3.Forward());
    const p = camera.position;
    target = raycastBlock(world, [p.x, p.y, p.z], [dir.x, dir.y, dir.z]);
    const piece =
      target &&
      pieceAt(world, target.x, target.y, target.z, PLATES_PER_BRICK);
    if (piece) {
      // Outline the whole piece (REQ-029).
      const height = piece.h * PLATE_HEIGHT;
      outline.scaling.set(piece.w, height * 1.004, piece.d);
      outline.position.set(
        piece.x + piece.w / 2,
        piece.y * PLATE_HEIGHT + height / 2,
        piece.z + piece.d / 2,
      );
    }
    outline.setEnabled(Boolean(piece));
  };

  scene.onBeforeRenderObservable.add(() => {
    // Keep the view from flipping over.
    camera.rotation.x = Math.min(
      MAX_PITCH,
      Math.max(-MAX_PITCH, camera.rotation.x),
    );

    let mx = 0;
    let mz = 0;
    if (pressed.has('KeyW')) mz += 1;
    if (pressed.has('KeyS')) mz -= 1;
    if (pressed.has('KeyA')) mx -= 1;
    if (pressed.has('KeyD')) mx += 1;
    let vx = 0;
    let vz = 0;
    if (mx !== 0 || mz !== 0) {
      // Walk on the horizontal plane relative to the view direction.
      const yaw = camera.rotation.y;
      const len = Math.hypot(mx, mz);
      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      vx = ((fx * mz + fz * mx) / len) * WALK_SPEED;
      vz = ((fz * mz - fx * mx) / len) * WALK_SPEED;
    }

    player = stepPlayer(
      world,
      player,
      { vx, vz, jump: pressed.has('Space') },
      engine.getDeltaTime() / 1000,
    );
    camera.position.set(player.x, player.y + EYE_HEIGHT, player.z);
    updateTarget();
  });

  const breakTarget = (): boolean => {
    updateTarget();
    if (!target) return false;
    // Whole pieces come out together (REQ-028, REQ-029).
    const piece = pieceAt(world, target.x, target.y, target.z, PLATES_PER_BRICK);
    if (!piece || piece.y <= UNBREAKABLE_Y) return false;
    removePiece(world, target.x, target.y, target.z, PLATES_PER_BRICK);
    renderer.areaChanged(
      piece.x,
      piece.z,
      piece.x + piece.w - 1,
      piece.z + piece.d - 1,
    );
    updateTarget();
    return true;
  };

  return {
    scene,
    camera,
    renderer,
    getPlayer: () => player,
    getTarget: () => target,
    breakTarget,
  };
}

function showHintError(message: string): void {
  const hint = document.getElementById('hint');
  if (hint) hint.textContent = message;
}

async function main(): Promise<void> {
  const canvas = document.getElementById('renderCanvas') as HTMLCanvasElement;
  const hint = document.getElementById('hint');
  const crosshair = document.getElementById('crosshair');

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

  const game = createGame(engine, canvas, world);
  const locked = (): boolean => document.pointerLockElement === canvas;

  canvas.addEventListener('pointerdown', (e) => {
    if (locked()) {
      if (e.button === 0) game.breakTarget();
      return;
    }
    // Some browsers return a promise and reject when pointer lock is
    // unavailable; drag-look still works in that case.
    const result = canvas.requestPointerLock() as unknown;
    if (result instanceof Promise) {
      result.catch(() => undefined);
    }
  });
  document.addEventListener('pointerlockchange', () => {
    hint?.classList.toggle('hidden', locked());
    crosshair?.classList.toggle('hidden', !locked());
  });

  engine.runRenderLoop(() => {
    game.scene.render();
  });
  window.addEventListener('resize', () => {
    engine.resize();
  });

  // Diagnostics hook for smoke tests and support.
  (window as unknown as Record<string, unknown>)['__gmsDebug'] = {
    getPlayerState: () => ({
      ...game.getPlayer(),
      rotX: game.camera.rotation.x,
      rotY: game.camera.rotation.y,
    }),
    setView: (rotX: number, rotY: number) => {
      game.camera.rotation.x = rotX;
      game.camera.rotation.y = rotY;
    },
    getTarget: () => game.getTarget(),
    breakTarget: () => game.breakTarget(),
    getMeshes: () =>
      game.renderer.chunkMeshes.map((m) => ({
        name: m.name,
        vertices: m.getTotalVertices(),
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
