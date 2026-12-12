import type { FreeCameraMouseInput } from '@babylonjs/core/Cameras/Inputs/freeCameraMouseInput.js';
import { UniversalCamera } from '@babylonjs/core/Cameras/universalCamera.js';
import { Engine } from '@babylonjs/core/Engines/engine.js';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight.js';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial.js';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder.js';
import { CreateLineSystem } from '@babylonjs/core/Meshes/Builders/linesBuilder.js';
import type { LinesMesh } from '@babylonjs/core/Meshes/linesMesh.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';
import { Scene } from '@babylonjs/core/scene.js';

import { decodeWorld } from './map/binary.ts';
import { BLOCK_NAMES, type BlockName, blockShape } from './map/blocks.ts';
import { type Piece, PIECE_SIZES, pieceAt, removePiece } from './map/pieces.ts';
import { placePiece, planPlacement } from './map/placement.ts';
import type { VoxelWorld } from './map/model.ts';
import { raycastBlock, type RayHit } from './map/raycast.ts';
import {
  metersToStuds,
  PLATE_HEIGHT,
  PLATES_PER_BRICK,
  STUD_HEIGHT,
} from './map/scale.ts';
import {
  createPlayer,
  EYE_HEIGHT,
  pieceOverlapsPlayer,
  type PlayerState,
  stepPlayer,
  walkVelocity,
} from './player.ts';
import {
  canFullscreen,
  HOME_SCREEN_HINT,
  isFullscreen,
  isStandalone,
  toggleFullscreen,
} from './fullscreen.ts';
import { TouchControls } from './touch.ts';
import {
  affectedChunks,
  buildChunkGeometry,
  buildStudGeometry,
  type ChunkGeometry,
  chunkCount,
  chunkDistance,
} from './render/chunkMesh.ts';
import { debugFromQuery, formatDebugStats } from './render/debugOverlay.ts';
import {
  FrameRateMonitor,
  type Quality,
  QUALITY_LABELS,
  QUALITY_SETTINGS,
  qualityFromQuery,
} from './render/quality.ts';
import { BLOCK_SWATCH, createAtlasMaterial } from './render/textures.ts';

const MAX_PITCH = Math.PI / 2 - 0.01;

/**
 * Chunks show studs only within this horizontal distance of the player
 * (REQ-031, proposed 48 studs = about 17 m); farther tops stay flat.
 */
const STUD_DISTANCE = 48;

/** The lowest piece cannot be broken so nobody falls out of the world. */
const UNBREAKABLE_Y = 0;

/** Upload chunk geometry into a new mesh, or return null if empty. */
function meshFrom(
  name: string,
  geo: ChunkGeometry,
  material: StandardMaterial,
  scene: Scene,
): Mesh | null {
  if (geo.indices.length === 0) return null;
  const mesh = new Mesh(name, scene);
  const data = new VertexData();
  data.positions = geo.positions;
  data.normals = geo.normals;
  data.uvs = geo.uvs;
  data.indices = geo.indices;
  data.applyToMesh(mesh);
  mesh.material = material;
  mesh.isPickable = false;
  mesh.doNotSyncBoundingInfo = true;
  mesh.freezeWorldMatrix();
  return mesh;
}

/**
 * Chunked voxel renderer (REQ-025, REQ-031): per chunk one mesh of exposed
 * faces and a separate stud mesh. Faces rebuild only when a block in or
 * next to the chunk changes; studs are built lazily and shown only while
 * the chunk is within `studDistance` of the camera and studs are enabled.
 */
class WorldRenderer {
  private readonly meshes = new Map<string, Mesh>();
  private readonly studs = new Map<string, Mesh | null>();
  private readonly material: StandardMaterial;
  /** Horizontal distance (studs) within which chunks show studs. */
  studDistance = STUD_DISTANCE;
  /** False on the low quality level: no studs at all. */
  studsEnabled = true;
  /** Stud meshes built per frame at most, to avoid hitches. */
  private static readonly STUD_BUILDS_PER_FRAME = 2;

  constructor(
    private readonly scene: Scene,
    private readonly world: VoxelWorld,
  ) {
    this.material = createAtlasMaterial(scene);
    // The atlas material never changes: skip per-frame shader checks.
    this.material.freeze();
    const count = chunkCount(world);
    for (let cx = 0; cx < count.cx; cx++) {
      for (let cz = 0; cz < count.cz; cz++) this.rebuild(cx, cz);
    }
  }

  rebuild(cx: number, cz: number): void {
    const key = `${cx},${cz}`;
    this.meshes.get(key)?.dispose();
    this.meshes.delete(key);
    const mesh = meshFrom(
      `chunk_${key}`,
      buildChunkGeometry(this.world, cx, cz),
      this.material,
      this.scene,
    );
    if (mesh) this.meshes.set(key, mesh);
    // Studs of a changed chunk are rebuilt when next shown.
    this.studs.get(key)?.dispose();
    this.studs.delete(key);
  }

  /** Show, hide, or lazily build stud meshes for the camera position. */
  updateStuds(camX: number, camZ: number): void {
    const count = chunkCount(this.world);
    let builds = 0;
    for (let cx = 0; cx < count.cx; cx++) {
      for (let cz = 0; cz < count.cz; cz++) {
        const key = `${cx},${cz}`;
        const want =
          this.studsEnabled &&
          chunkDistance(this.world, cx, cz, camX, camZ) <= this.studDistance;
        if (want && !this.studs.has(key)) {
          if (builds >= WorldRenderer.STUD_BUILDS_PER_FRAME) continue;
          builds++;
          this.studs.set(
            key,
            meshFrom(
              `studs_${key}`,
              buildStudGeometry(this.world, cx, cz),
              this.material,
              this.scene,
            ),
          );
        }
        this.studs.get(key)?.setEnabled(want);
      }
    }
  }

  /** Triangles in face and visible stud meshes (for diagnostics). */
  stats(): { faceTriangles: number; studTriangles: number; studChunks: number } {
    let faceTriangles = 0;
    let studTriangles = 0;
    let studChunks = 0;
    for (const m of this.meshes.values()) faceTriangles += m.getTotalIndices() / 3;
    for (const m of this.studs.values()) {
      if (m?.isEnabled()) {
        studTriangles += m.getTotalIndices() / 3;
        studChunks++;
      }
    }
    return { faceTriangles, studTriangles, studChunks };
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
  placeTarget: () => boolean;
  picker: PiecePicker;
}

/** Materials the player can place: every map block (REQ-030). */
const PLACEABLE: readonly BlockName[] = BLOCK_NAMES.filter((n) => n !== 'air');

const MATERIAL_LABELS: Record<BlockName, string> = {
  air: 'Luft / air',
  grass: 'Gras / grass',
  street: 'Straße / street',
  paved: 'Pflaster / paving',
  sport: 'Sportplatz / sports field',
  wall: 'Wand / wall',
  window: 'Fenster / window',
  roof: 'Dach / roof',
  dirt: 'Erde (Stein) / dirt',
  gravel: 'Kies / gravel',
  earth: 'Erdreich / earth',
};

/** Selected material, size, and rotation for placing (REQ-030). */
class PiecePicker {
  material = PLACEABLE.indexOf('wall');
  size = PIECE_SIZES.length - 1;
  rotated = false;

  constructor(private readonly onChange: () => void) {}

  get name(): BlockName {
    return PLACEABLE[this.material]!;
  }

  get choice(): { id: number; w: number; d: number } {
    const [a, b] = PIECE_SIZES[this.size]!;
    return {
      id: BLOCK_NAMES.indexOf(this.name),
      w: this.rotated ? b : a,
      d: this.rotated ? a : b,
    };
  }

  cycleMaterial(step: number): void {
    const n = PLACEABLE.length;
    this.material = (((this.material + step) % n) + n) % n;
    this.onChange();
  }

  setSize(index: number): void {
    if (index < 0 || index >= PIECE_SIZES.length) return;
    this.size = index;
    this.onChange();
  }

  rotate(): void {
    this.rotated = !this.rotated;
    this.onChange();
  }
}

/**
 * A translucent white box laid over the targeted piece so it reads as a
 * lighter tint of exactly that piece, studs included (REQ-025).
 */
function createHighlight(scene: Scene): Mesh {
  const box = CreateBox('targetHighlight', { size: 1 }, scene);
  const material = new StandardMaterial('targetHighlightMat', scene);
  material.diffuseColor = Color3.White();
  material.emissiveColor = Color3.White();
  material.disableLighting = true;
  material.alpha = 0.3;
  box.material = material;
  box.isPickable = false;
  box.setEnabled(false);
  return box;
}

/** White edge frame of a unit box, fitted to where a piece would go. */
function createPreviewFrame(scene: Scene): LinesMesh {
  const c = (x: number, y: number, z: number): Vector3 =>
    new Vector3(x * 0.5, y * 0.5, z * 0.5);
  const frame = CreateLineSystem(
    'placePreview',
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
  frame.color = Color3.White();
  frame.isPickable = false;
  frame.setEnabled(false);
  return frame;
}

/** Fit the preview frame to a planned piece, or hide it (REQ-030). */
function framePiece(frame: LinesMesh, piece: Piece | null): void {
  if (piece) {
    const pad = 0.01;
    const height = piece.h * PLATE_HEIGHT;
    frame.scaling.set(piece.w + 2 * pad, height + 2 * pad, piece.d + 2 * pad);
    frame.position.set(
      piece.x + piece.w / 2,
      piece.y * PLATE_HEIGHT + height / 2,
      piece.z + piece.d / 2,
    );
  }
  frame.setEnabled(piece !== null);
}

/** Fit the highlight around a piece (grid cells, plate layers), or hide it. */
function highlightPiece(box: Mesh, piece: Piece | null): void {
  if (piece) {
    // A hair larger than the piece so its faces sit just outside it.
    const pad = 0.01;
    const height = piece.h * PLATE_HEIGHT + STUD_HEIGHT;
    box.scaling.set(piece.w + 2 * pad, height + 2 * pad, piece.d + 2 * pad);
    box.position.set(
      piece.x + piece.w / 2,
      piece.y * PLATE_HEIGHT + height / 2,
      piece.z + piece.d / 2,
    );
  }
  box.setEnabled(piece !== null);
}

function createGame(
  engine: Engine,
  canvas: HTMLCanvasElement,
  world: VoxelWorld,
  onPickerChange: (picker: PiecePicker) => void,
  touch: { mx: number; mz: number; jump: boolean },
): Game {
  const scene = new Scene(engine);
  // No pointer picking is used; skip its per-move scene traversal.
  scene.skipPointerMovePicking = true;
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
  // Touch look and movement come from the touch overlay (REQ-034).
  camera.inputs.removeByType('FreeCameraKeyboardMoveInput');
  camera.inputs.removeByType('FreeCameraTouchInput');
  const mouseInput = camera.inputs.attached['mouse'] as
    | FreeCameraMouseInput
    | undefined;
  if (mouseInput) mouseInput.touchEnabled = false;
  camera.attachControl(canvas, true);

  // Lighter tint over the targeted piece (REQ-025); white line frame
  // where the selected piece would be placed (REQ-030).
  const highlight = createHighlight(scene);
  const preview = createPreviewFrame(scene);
  const picker: PiecePicker = new PiecePicker(() => onPickerChange(picker));

  // Track physical keys so the controls work on any keyboard layout.
  const pressed = new Set<string>();
  window.addEventListener('keydown', (e) => {
    pressed.add(e.code);
    if (e.code === 'Space') e.preventDefault();
  });
  window.addEventListener('keyup', (e) => pressed.delete(e.code));
  window.addEventListener('blur', () => pressed.clear());

  let target: RayHit | null = null;
  /** Camera offset that smooths step climbs (negative, decays to 0). */
  let stepLift = 0;
  /** Where the selected piece would go against the targeted face. */
  const planNext = (): Piece | null =>
    target &&
    planPlacement(world, target, picker.choice, PLATES_PER_BRICK, (p) =>
      pieceOverlapsPlayer(player, p),
    );
  const updateTarget = (): void => {
    const dir = camera.getDirection(Vector3.Forward());
    const p = camera.position;
    target = raycastBlock(world, [p.x, p.y, p.z], [dir.x, dir.y, dir.z]);
    const piece =
      target &&
      pieceAt(world, target.x, target.y, target.z, PLATES_PER_BRICK);
    highlightPiece(highlight, piece || null);
    framePiece(preview, planNext());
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
    // Touch stick (REQ-034) adds analog input; keys win when both are used.
    if (mx === 0 && mz === 0) {
      mx = touch.mx;
      mz = touch.mz;
    }
    // Walk on the horizontal plane relative to the view direction.
    const { vx, vz } = walkVelocity(mx, mz, camera.rotation.y);

    const dt = engine.getDeltaTime() / 1000;
    const prevY = player.y;
    player = stepPlayer(
      world,
      player,
      { vx, vz, jump: pressed.has('Space') || touch.jump },
      dt,
    );
    // Ease the view up after walking onto a step (REQ-024) instead of
    // popping: the lift starts below and decays within about 0.2 s.
    if (player.onGround && player.y - prevY > 0.2) stepLift -= player.y - prevY;
    stepLift *= Math.exp(-dt * 18);
    camera.position.set(player.x, player.y + EYE_HEIGHT + stepLift, player.z);
    updateTarget();
    renderer.updateStuds(player.x, player.z);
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

  const placeTarget = (): boolean => {
    updateTarget();
    const planned = planNext();
    if (!planned) return false;
    placePiece(world, planned);
    renderer.areaChanged(
      planned.x,
      planned.z,
      planned.x + planned.w - 1,
      planned.z + planned.d - 1,
    );
    updateTarget();
    return true;
  };

  // Piece picker keys: 1-7 size, Q/E material, R rotate (REQ-030).
  window.addEventListener('keydown', (e) => {
    const digit = /^Digit([1-7])$/.exec(e.code);
    if (digit) picker.setSize(Number(digit[1]) - 1);
    else if (e.code === 'KeyQ') picker.cycleMaterial(-1);
    else if (e.code === 'KeyE') picker.cycleMaterial(1);
    else if (e.code === 'KeyR') picker.rotate();
  });
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (e.deltaY !== 0) picker.cycleMaterial(e.deltaY > 0 ? 1 : -1);
      e.preventDefault();
    },
    { passive: false },
  );
  onPickerChange(picker);

  return {
    scene,
    camera,
    renderer,
    getPlayer: () => player,
    getTarget: () => target,
    breakTarget,
    placeTarget,
    picker,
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

  const pickerBar = document.getElementById('picker');
  const showPicker = (picker: PiecePicker): void => {
    if (!pickerBar) return;
    const { w, d } = picker.choice;
    const shape =
      blockShape(picker.choice.id) === 'plate' ? 'Platte / plate' : 'Stein / brick';
    pickerBar.replaceChildren();
    const swatch = document.createElement('span');
    swatch.className = 'swatch';
    swatch.style.background = BLOCK_SWATCH[picker.name];
    const label = document.createElement('span');
    label.textContent = `${w}×${d} ${shape} – ${MATERIAL_LABELS[picker.name]}`;
    pickerBar.append(swatch, label);
  };
  // Touch overlay (REQ-034); its callbacks only fire after the game exists.
  let gameRef: Game | null = null;
  const touchOverlay = document.getElementById('touch');
  const touchInput = { mx: 0, mz: 0, jump: false };
  const touch = touchOverlay
    ? new TouchControls(canvas, touchOverlay, {
        look: (yaw, pitch) => {
          if (!gameRef) return;
          gameRef.camera.rotation.y += yaw;
          gameRef.camera.rotation.x += pitch;
        },
        action: (act) => {
          const g = gameRef;
          if (!g) return;
          if (act === 'break') g.breakTarget();
          else if (act === 'place') g.placeTarget();
          else if (act === 'size') g.picker.setSize((g.picker.size + 1) % PIECE_SIZES.length);
          else if (act === 'rotate') g.picker.rotate();
          else if (act === 'materialPrev') g.picker.cycleMaterial(-1);
          else if (act === 'materialNext') g.picker.cycleMaterial(1);
        },
        activated: () => {
          hint?.classList.add('hidden');
          crosshair?.classList.remove('hidden');
        },
      })
    : touchInput;
  const game = createGame(engine, canvas, world, showPicker, touch);
  gameRef = game;
  const locked = (): boolean => document.pointerLockElement === canvas;

  canvas.addEventListener('pointerdown', (e) => {
    // Touch looks by dragging; no pointer lock on phones (REQ-034).
    if (e.pointerType === 'touch') return;
    if (locked()) {
      if (e.button === 0) game.breakTarget();
      else if (e.button === 2) game.placeTarget();
      return;
    }
    // Pointer lock may be missing (iPhone Safari) or rejected; drag-look
    // still works in that case.
    if (typeof canvas.requestPointerLock !== 'function') return;
    try {
      const result = canvas.requestPointerLock() as unknown;
      if (result instanceof Promise) result.catch(() => undefined);
    } catch {
      // Ignore: mouse drag-look keeps working.
    }
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('pointerlockchange', () => {
    const touchMode = touch instanceof TouchControls && touch.active;
    hint?.classList.toggle('hidden', locked() || touchMode);
    crosshair?.classList.toggle('hidden', !locked() && !touchMode);
  });

  // Graphics quality (REQ-031): forced by ?quality=, toggled with G, or
  // lowered automatically once when the frame rate stays low.
  const toast = document.getElementById('toast');
  let toastTimer = 0;
  const forced = qualityFromQuery(window.location.search);
  let quality: Quality = forced ?? 'high';
  let autoQuality = forced === null;
  const applyQuality = (q: Quality, announce: boolean): void => {
    quality = q;
    const settings = QUALITY_SETTINGS[q];
    game.renderer.studsEnabled = settings.studs;
    engine.setHardwareScalingLevel(settings.hardwareScaling);
    if (announce && toast) {
      toast.textContent = QUALITY_LABELS[q];
      toast.classList.remove('hidden');
      window.clearTimeout(toastTimer);
      toastTimer = window.setTimeout(() => toast.classList.add('hidden'), 2500);
    }
  };
  applyQuality(quality, forced !== null);
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'KeyG') return;
    autoQuality = false;
    applyQuality(quality === 'high' ? 'low' : 'high', true);
  });
  const monitor = new FrameRateMonitor();

  // Fullscreen (REQ-035): button and F key; the whole page goes fullscreen
  // so the overlays stay visible. iPhone Safari cannot, so the button
  // explains the home screen app there; it is hidden inside that app.
  const showNote = (text: string, ms: number): void => {
    if (!toast) return;
    toast.textContent = text;
    toast.classList.remove('hidden');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.add('hidden'), ms);
  };
  const fsButton = document.getElementById('fullscreen');
  const page = document.documentElement;
  const fsDoc = document as unknown as Parameters<typeof toggleFullscreen>[0];
  const fsTarget = page as unknown as Parameters<typeof toggleFullscreen>[1];
  const standalone = isStandalone(
    window.matchMedia?.bind(window),
    (navigator as { standalone?: boolean }).standalone,
  );
  const fullscreenAction = (): void => {
    if (canFullscreen(fsDoc, fsTarget)) void toggleFullscreen(fsDoc, fsTarget);
    else showNote(HOME_SCREEN_HINT, 5000);
  };
  if (fsButton) {
    fsButton.classList.toggle('hidden', standalone);
    fsButton.addEventListener('pointerdown', (e) => e.stopPropagation());
    fsButton.addEventListener('click', (e) => {
      e.stopPropagation();
      fullscreenAction();
    });
  }
  const onFullscreenChange = (): void => {
    if (fsButton) fsButton.textContent = isFullscreen(fsDoc) ? '✕' : '⛶';
    engine.resize();
  };
  document.addEventListener('fullscreenchange', onFullscreenChange);
  document.addEventListener('webkitfullscreenchange', onFullscreenChange);
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyF' && !e.repeat) fullscreenAction();
  });

  // Debug overlay (REQ-032): off by default, F3 toggles, ?debug=1 starts on.
  const debugBox = document.getElementById('debug');
  let debugOn = debugFromQuery(window.location.search);
  let debugTimer = 0;
  const updateDebug = (): void => {
    if (!debugBox) return;
    const stats = game.renderer.stats();
    debugBox.textContent = formatDebugStats({
      fps: engine.getFps(),
      frameMs: engine.getDeltaTime(),
      drawnTriangles: game.scene.getActiveIndices() / 3,
      studChunks: stats.studChunks,
      quality,
    });
  };
  const showDebug = (on: boolean): void => {
    debugOn = on;
    debugBox?.classList.toggle('hidden', !on);
    window.clearInterval(debugTimer);
    if (on) {
      updateDebug();
      debugTimer = window.setInterval(updateDebug, 250);
    }
  };
  showDebug(debugOn);
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'F3') return;
    e.preventDefault(); // F3 is "find next" in some browsers
    showDebug(!debugOn);
  });

  engine.runRenderLoop(() => {
    game.scene.render();
    if (
      autoQuality &&
      quality === 'high' &&
      !document.hidden &&
      monitor.frame(engine.getDeltaTime())
    ) {
      applyQuality('low', true);
    }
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
    placeTarget: () => game.placeTarget(),
    pick: (material: number, size: number, rotated = false) => {
      game.picker.material = material;
      game.picker.size = size;
      game.picker.rotated = rotated;
      game.picker.cycleMaterial(0);
    },
    getPicker: () => ({ name: game.picker.name, ...game.picker.choice }),
    getMeshes: () =>
      game.renderer.chunkMeshes.map((m) => ({
        name: m.name,
        vertices: m.getTotalVertices(),
      })),
    /** Triangles drawn last frame and geometry in view (REQ-031). */
    getRenderStats: () => ({
      drawnTriangles: game.scene.getActiveIndices() / 3,
      activeMeshes: game.scene.getActiveMeshes().length,
      fps: Math.round(engine.getFps()),
      quality,
      ...game.renderer.stats(),
    }),
    getWorldInfo: () => ({
      sizeX: world.sizeX,
      sizeZ: world.sizeZ,
      height: world.height,
      groundTop: world.groundTop,
    }),
  };
}

void main();
