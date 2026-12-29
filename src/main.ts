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
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { Scene } from '@babylonjs/core/scene.js';

import { AREA_MAP, decodeWorld, mapFromQuery } from './map/binary.ts';
import { type LegoMeta, LegoTiles, TILE_SPAN, worldFromMeta } from './map/legoTiles.ts';
import { hideLoading, nextPaint, showLoading, showLoadingError, stepFraction } from './loading.ts';
import { BLOCK_IDS, BLOCK_NAMES, type BlockName, blockShape, isSolid, materialOf, SLOPE_MATERIALS } from './map/blocks.ts';
import { SLOPE_PIECES, type SlopeDir, type SlopeKind } from './map/slopes.ts';
import { type Piece, PIECE_SIZES, pieceAt, removePiece } from './map/pieces.ts';
import { placePiece, planPlacement } from './map/placement.ts';
import { CHUNK_SIZE, getBlock, hasColumn, inGrid, type VoxelWorld } from './map/model.ts';
import { raycastBlock, type RayHit, REACH as RAYCAST_REACH } from './map/raycast.ts';
import { advancePhase, behindCamera, type CameraMode, MotionFilter, nextCameraMode, teddyPose } from './character.ts';
import { createTeddy, placeTeddy } from './render/teddy.ts';
import { SHADOW_RADIUS, SunShadows } from './render/sunShadows.ts';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import { clampSnow, rescatterSnow, scatterSnow, SNOW_SHARE, snowFromQuery, snowWhenTiled } from './map/snow.ts';
import { type Season, seasonFor } from './season.ts';
import { type BallKind, createThrowFx } from './render/splash.ts';
import { GEAR, gearOf, JET_MOB_PAUSE, JET_PUDDLE_PAUSE, JetHits, shoot, Trigger } from './gear.ts';
import { BLAST_RADIUS, BLAST_REACH, blast } from './map/blasting.ts';
import { type Burst, launch, type Projectile, stepProjectile, type Target, ThrowTimer, tileCell } from './throwing.ts';
import { type ClientMessage, type Edit, POINTS, type Pose, type Throw, WRECKED } from './net/protocol.ts';
import type { InstancedMesh } from '@babylonjs/core/Meshes/instancedMesh.js';
import { Menu } from './menu.ts';
import { frameStats, formatSlowest } from './render/frameStats.ts';
import { loadSettings, saveSettings, setLang, type Settings, tr } from './settings.ts';
import { translatePage } from './i18n-dom.ts';
import { joinCodeFrom, NetClient, serverUrl, withoutJoin } from './net/client.ts';
import { Session } from './net/session.ts';
import { decodeOverview, type SurroundingsMeta, TILE_STUDS } from './map/surroundings.ts';
import { DuploChunks } from './map/duploChunks.ts';
import { SurroundingsWorld } from './map/surroundingsWorld.ts';
import { type NamedStreet, StreetNames } from './map/streets.ts';
import { setAmbientOcclusion } from './render/chunkMesh.ts';
import { APP_VERSION, IS_PREVIEW, isNewer, PREVIEW_PATH, publishedVersion, reloadUrl } from './version.ts';
import {
  METERS_PER_STUD,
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
  liftOutOfBlocks,
  stepPlayer,
  topSpeed,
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
import { PAD_LOOK_SPEED, readGamepad } from './gamepad.ts';
import { debugFromQuery, formatDebugStats } from './render/debugOverlay.ts';
import {
  AutoQuality,
  SharpnessTuner,
  sharpScaling,
  ViewDistanceTuner,
  type Quality,
  QUALITY_LABELS,
  QUALITY_SETTINGS,
  qualityFromQuery,
  startQuality,
} from './render/quality.ts';
import { WorldRenderer } from './render/worldRenderer.ts';
import { Horde, type MobEvent, type MobPlayer, type MobState } from './gingerbread.ts';
import { GingerbreadView } from './render/gingerbread.ts';
import {
  Bumps,
  type CarBody,
  carBody,
  type CarPlace,
  carStance,
  type Crash,
  crashDamage,
  exitSpot,
  Fleet,
  SMOKING,
  forwardSpeed,
  stepCar,
  stickDrive,
  streetParking,
  topCameraHeight,
  turnTo,
  BUMP_PAUSE,
  distanceToCar,
  shotDamage,
} from './cars.ts';
import { LONGEST, vehicleLook } from './vehicles.ts';
import { CarView, CrashView } from './render/cars.ts';
import { FELL_REACH, fellTree, smashable } from './map/felling.ts';
import { BLOCK_SWATCH } from './render/textures.ts';
import type { EffectName } from './sound/effects.ts';
import { GameSound } from './sound/gameSound.ts';
import { HEARING_RANGE, type Place } from './sound/hearing.ts';
import { setUpMuteButton } from './sound/muteButton.ts';
import { VehicleSounds } from './sound/vehicleSounds.ts';

const MAX_PITCH = Math.PI / 2 - 0.01;

/** Cars within this distance (studs) of the player are drawn. */
const CAR_DISTANCE = 260;

/** A tapped horn sounds at least this long (seconds), so others hear it too. */
const SHORTEST_HORN = 0.4;

/** The lowest piece cannot be broken so nobody falls out of the world. */
const UNBREAKABLE_Y = 0;

/** A block's colour for flying bricks. */
function blockColor(id: number): [number, number, number] {
  const [r = 128, g = 128, b = 128] = (BLOCK_SWATCH[BLOCK_NAMES[materialOf(id)]!].match(/\d+/g) ?? []).map(Number);
  return [r, g, b];
}

interface Game {
  scene: Scene;
  camera: UniversalCamera;
  renderer: WorldRenderer;
  /** Sun shadow strength 0 (off) to 1 (REQ-080). */
  setSunShadows: (strength: number) => void;
  /** Corner shading strength 0 (off) to 1; rebuilds near chunks (REQ-080). */
  setCornerShading: (strength: number) => void;
  getPlayer: () => PlayerState;
  getTarget: () => RayHit | null;
  breakTarget: () => boolean;
  /** Raise the camera above the player (debug overview shots). */
  setEyeLift: (units: number) => void;
  /** Place the picked piece; `hit` overrides the aimed face (debug). */
  placeTarget: (hit?: RayHit) => boolean;
  picker: PiecePicker;
  /** Move the player onto the ground at (x, z) (debug, REQ-037 checks). */
  /** Move the player; without `y` they land on the ground there. */
  teleport: (x: number, z: number, y?: number) => void;
  /** Fog distance over the surroundings (REQ-038), studs. */
  setViewDistance: (view: number) => void;
  /** Switch first person / behind the character (REQ-057). */
  toggleCamera: () => CameraMode;
  /** Throw a water bomb or snowball along the view (REQ-062). */
  throwBall: () => boolean;
  /** Show someone else's throw flying (REQ-062). */
  showThrow: (t: Throw) => void;
  /** A burst at a point, e.g. on a hit player (REQ-062). */
  burstAt: (x: number, y: number, z: number) => void;
  /** Water bombs or snowballs for this game (REQ-063). */
  setSeason: (s: Season) => void;
  /** Snow amount (REQ-071): lays the snow again on loaded chunks. */
  setSnow: (amount: number) => void;
  /** Apply another player's edit (REQ-060); waits until its area loads. */
  applyEdit: (e: Edit) => void;
  /** Position, facing and motion for the other players (REQ-060). */
  getPose: () => Pose;
  /** The player's own teddy colour (REQ-059). */
  setFur: (rgb: readonly [number, number, number]) => void;
  /** Hooks for multiplayer (REQ-060, REQ-062); no-ops in single player. */
  hooks: GameHooks;
  /** Gingerbread men (REQ-087) as group games need them. */
  mobs: {
    /** Let them walk in single player (REQ-087). */
    start: () => void;
    /** States from the host, shown as they are. */
    setStates: (states: MobState[]) => void;
    /** Take over the host's last states when becoming host. */
    load: (states: MobState[]) => void;
    /** Player `by`'s throw hit one (only the host counts it). */
    hit: (id: number, by: number, smash?: boolean) => void;
    /** A gingerbread man holds this player for some seconds. */
    hold: (seconds: number) => void;
    states: () => MobState[];
  };
  /** Cars (REQ-094, REQ-095). */
  cars: {
    /** Park cars along these streets. */
    parkAlong: (streets: NamedStreet[]) => void;
    /** Get into the car close by, or out of the one driven. */
    use: () => void;
    place: (car: CarPlace) => void;
    sync: (cars: CarPlace[], keep: number | null) => void;
    enter: (id: number) => void;
    driven: () => CarPlace | null;
    /** Speed of the driven car, studs per second. */
    speed: () => number;
    drop: () => void;
    seat: (car: CarPlace) => { x: number; y: number; z: number };
    /** Water from another player's fire engine (REQ-101). */
    spray: (car: CarPlace, speed: number, dt: number) => void;
    /** Another player's horn (REQ-106). */
    horn: (car: CarPlace) => void;
    /** Sound the own horn, however short the tap (REQ-106). */
    honk: () => void;
    /** Every car within `radius` studs of the player. */
    near: (radius: number) => CarPlace[];
  };
}

/** What the multiplayer part plugs into the game. */
interface GameHooks {
  /** Teddies of other players that throws can hit. */
  targets: () => Target[];
  /** Whether the player may throw now. */
  canThrow: () => boolean;
  onThrow: (t: Throw) => void;
  onHit: (target: number) => void;
  /** The player placed or broke a piece (REQ-060). */
  onEdit: (e: Edit) => void;
  /** Every frame, after the player moved. */
  frame: (dt: number) => void;
  /**
   * Gingerbread men (REQ-087): run here ('local'), shown from the host
   * ('remote') or none, e.g. in the waiting room ('off').
   */
  mobMode: () => 'local' | 'remote' | 'off';
  /** This player's id for the gingerbread men (0 in single player). */
  selfId: () => number;
  /** The other players the gingerbread men can go for. */
  mobPlayers: () => MobPlayer[];
  /** What the local gingerbread men did this frame, and their states. */
  onMobEvents: (events: MobEvent[], states: MobState[]) => void;
  /** An own throw hit a gingerbread man (group games tell the server). */
  onMobHit: (id: number, smash: boolean) => void;
  /** Player `by` broke a gingerbread man run here (REQ-091). */
  onMobBroken: (by: number) => void;
  /** Own points changed (single player counts them here, REQ-091). */
  score: (delta: number) => void;
  /** The player wants to get into a car (group games ask the server, REQ-095). */
  requestCar: (car: CarPlace) => void;
  /** The player got out and left the car there. */
  onCarExit: (car: CarPlace) => void;
  /** An own tank shot broke a parked car (REQ-101). */
  onCarWrecked: (id: number) => void;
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
  sand: 'Sand / sand',
  playground: 'Spielplatz / playground',
  leaves: 'Laub / leaves',
  field: 'Acker / field',
  water: 'Wasser / water',
  wood: 'Holz / wood',
  moss: 'Waldboden / forest floor',
  meadow: 'Wiese / meadow',
  soil: 'Gartenbeet / garden bed',
  flowers: 'Blumenbeet / flower bed',
  rail: 'Schiene / rail',
  tile: 'Dachziegel / roof tile',
  plaster: 'Putz / plaster',
  concrete: 'Beton / concrete',
  sedum: 'Gründach / green roof',
  solar: 'Solarmodul / solar panel',
  fence: 'Gitterzaun / lattice fence',
  palegreen: 'Hellgrünes Dach / pale green roof',
  orange: 'Orange Fassade / orange panel',
  snow: 'Schnee / snow',
  snowtile: 'Schneefliese / snow tile',
  glass: 'Glasstein / glass brick',
};

/** One entry of the size picker. */
interface PickerSize {
  /** Along the slope (or x) and across it (or z), in studs. */
  w: number;
  d: number;
  duplo: boolean;
  /**
   * Real slope and ridge bricks (REQ-041, REQ-042): `w` is the depth
   * along the fall line, `d` the width (or a ridge's length).
   */
  slope?: { kind: SlopeKind; label: string };
}

/** A real slope or ridge brick for the picker (docs/parts.md). */
function slopeEntry(kind: SlopeKind, width: number, de: string, en: string): PickerSize {
  const depth = SLOPE_PIECES[kind].depth;
  return {
    w: depth,
    d: width,
    duplo: false,
    // The bar shows the size in front: depth × width, as the parts list.
    slope: { kind, label: `${de} / ${en}` },
  };
}

/**
 * Sizes the picker offers: toy pieces (REQ-030), 2 x 2 and 2 x 4 Duplo
 * bricks counted in Duplo studs (REQ-040), then real slope and ridge
 * bricks (REQ-041, REQ-042).
 */
const PICKER_SIZES: readonly PickerSize[] = [
  ...PIECE_SIZES.map(([w, d]) => ({ w, d, duplo: false })),
  { w: 2, d: 2, duplo: true },
  { w: 2, d: 4, duplo: true },
  slopeEntry('slope45', 1, 'Schräge 45°', 'slope 45°'),
  slopeEntry('slope45', 2, 'Schräge 45°', 'slope 45°'),
  slopeEntry('slope45', 4, 'Schräge 45°', 'slope 45°'),
  slopeEntry('slope25', 1, 'Schräge 25°', 'slope 25°'),
  slopeEntry('slope25', 2, 'Schräge 25°', 'slope 25°'),
  slopeEntry('slope25', 4, 'Schräge 25°', 'slope 25°'),
  slopeEntry('slope18', 1, 'Schräge 18°', 'slope 18°'),
  slopeEntry('slope18', 2, 'Schräge 18°', 'slope 18°'),
  slopeEntry('ridge45', 1, 'First 45°', 'ridge 45°'),
  slopeEntry('ridge45', 2, 'First 45°', 'ridge 45°'),
  slopeEntry('ridge45', 4, 'First 45°', 'ridge 45°'),
  slopeEntry('ridge25', 2, 'First 25°', 'ridge 25°'),
  slopeEntry('ridge25', 4, 'First 25°', 'ridge 25°'),
];

/** First slope entry of PICKER_SIZES. */
const FIRST_SLOPE = PICKER_SIZES.findIndex((s) => s.slope);

export interface PickerChoice {
  id: number;
  w: number;
  d: number;
  duplo: boolean;
  slope?: { dir: SlopeDir; kind: SlopeKind };
}

/** Selected material, size, and rotation for placing (REQ-030). */
class PiecePicker {
  material = PLACEABLE.indexOf('wall');
  size = PIECE_SIZES.length - 1;
  rotated = false;
  /** Camera yaw, so slope bricks fall towards the player (REQ-041). */
  yaw = 0;

  constructor(private readonly onChange: () => void) {}

  /** The material placed: slope bricks only come in roof materials. */
  get name(): BlockName {
    const name = PLACEABLE[this.material]!;
    if (PICKER_SIZES[this.size]!.slope && !SLOPE_MATERIALS.includes(BLOCK_IDS[name])) {
      return 'tile';
    }
    return name;
  }

  get entry(): PickerSize {
    return PICKER_SIZES[this.size]!;
  }

  get choice(): PickerChoice {
    const { w: a, d: b, duplo, slope } = this.entry;
    const id = BLOCK_NAMES.indexOf(this.name);
    if (slope) {
      // Downhill is towards the player (the opposite of the view), on the
      // nearer axis; R turns it round.
      const fx = Math.sin(this.yaw);
      const fz = Math.cos(this.yaw);
      let dir: SlopeDir = Math.abs(fx) > Math.abs(fz) ? (fx > 0 ? 1 : 0) : fz > 0 ? 3 : 2;
      if (this.rotated) dir = (dir ^ 1) as SlopeDir;
      const alongX = dir < 2;
      return { id, w: alongX ? a : b, d: alongX ? b : a, duplo: false, slope: { dir, kind: slope.kind } };
    }
    // Duplo studs are two toy-brick studs apart.
    const k = duplo ? 2 : 1;
    return {
      id,
      w: (this.rotated ? b : a) * k,
      d: (this.rotated ? a : b) * k,
      duplo,
    };
  }

  /** Step through the slope and ridge bricks (key 0). */
  nextSlope(): void {
    const n = PICKER_SIZES.length - FIRST_SLOPE;
    this.setSize(this.size < FIRST_SLOPE ? FIRST_SLOPE : FIRST_SLOPE + ((this.size - FIRST_SLOPE + 1) % n));
  }

  cycleMaterial(step: number): void {
    const n = PLACEABLE.length;
    this.material = (((this.material + step) % n) + n) % n;
    this.onChange();
  }

  setSize(index: number): void {
    if (index < 0 || index >= PICKER_SIZES.length) return;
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
  touch: { mx: number; mz: number; jump: boolean; throwing: boolean; horn: boolean },
  surroundings: SurroundingsWorld | null,
  legoTiles: LegoTiles | null,
  /** Quality of the first picture (REQ-054). */
  firstQuality: Quality,
  /** Snow plates on arriving toy-brick chunks (REQ-064). */
  snowy: boolean,
  /** Snow amount, shared with the piece layout (REQ-071); on: winter. */
  snow: { amount: number; on: boolean },
  /** Water bombs in summer, snowballs in winter (REQ-063). */
  initialSeason: Season,
  sound: GameSound,
): Game {
  let season = initialSeason;
  const first = QUALITY_SETTINGS[firstQuality];
  const scene = new Scene(engine);
  // No pointer picking is used; skip its per-move scene traversal.
  scene.skipPointerMovePicking = true;
  const skyColor = new Color4(0.47, 0.74, 1, 1);
  scene.clearColor = skyColor;

  // Gentle distance fog toward the sky color gives a motion/depth cue.
  scene.fogMode = Scene.FOGMODE_LINEAR;
  scene.fogColor = new Color3(skyColor.r, skyColor.g, skyColor.b);
  // Large maps (REQ-037) cap the fog so the far edge fades out.
  const extent = Math.max(world.sizeX, world.sizeZ);
  scene.fogStart = Math.min(extent * 0.6, 400);
  scene.fogEnd = Math.min(extent * 1.6, 1100);
  // Over the surroundings (REQ-038) the fog follows the view distance.
  const setViewDistance = (view: number): void => {
    if (!surroundings) return;
    scene.fogStart = view * 0.4;
    scene.fogEnd = view;
    camera.maxZ = Math.max(10000, view * 1.1);
  };

  const light = new HemisphericLight('sun', new Vector3(0.3, 1, 0.2), scene);
  light.intensity = 1.0;
  light.groundColor = new Color3(0.45, 0.45, 0.5);

  // Sun shadows on the high quality level (REQ-080); ?shadows=0 is off.
  const shadowsWanted = new URLSearchParams(window.location.search).get('shadows') !== '0';
  const sun = new SunShadows(scene, light);
  sun.setStrength(shadowsWanted && firstQuality === 'high' ? 1 : 0);

  const renderer = new WorldRenderer(scene, world, {
    studDistance: first.studDistance,
    distances: {
      near: first.nearDistance,
      mid: first.midDistance,
    },
    ...(surroundings
      ? {
          surroundings,
          surroundingsDistances: {
            far: first.farDistance,
            view: first.viewDistance,
          },
        }
      : {}),
  });

  const floorY = world.groundTop * PLATE_HEIGHT;
  let player = createPlayer(0, floorY, 0);
  let dropPending = false;
  let evictFrames = 0;
  /**
   * Cell top under (x, z) outside the voxel grid: a number when loaded,
   * null while loading; inside the grid (or without surroundings) 0.
   */
  const outsideTop = (x: number, z: number): number | null => {
    const fx = Math.floor(x);
    const fz = Math.floor(z);
    const inside = inGrid(world, fx, fz);
    // Toy-brick tiles still loading (REQ-047): wait.
    if (inside && !hasColumn(world, fx, fz)) return null;
    if (inside || !surroundings) return dropPending ? groundTopInside(fx, fz) : 0;
    return surroundings.topAt(fx, fz);
  };
  const groundTopInside = (x: number, z: number): number => {
    let y = world.height;
    while (y > 0 && !isSolid(getBlock(world, x, y - 1, z))) y--;
    return y;
  };
  renderer.update(0, 0, true);
  const eyeY = floorY + EYE_HEIGHT;
  const camera = new UniversalCamera('player', new Vector3(0, eyeY, 0), scene);
  // Not closer: depth precision far away (z-fighting flicker, REQ-031).
  camera.minZ = 0.2;
  setViewDistance(first.viewDistance);
  camera.inertia = 0; // Snappy, Minecraft-like mouse look.
  camera.angularSensibility = 600;
  // Face the two buildings in the south-west on spawn.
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
  window.addEventListener('blur', () => {
    pressed.clear();
    mouseFire = false;
  });
  // A held mouse button shoots from a car (REQ-101).
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch' || !drive || e.button > 1) return;
    mouseFire = true;
    fireTap = true;
  });
  window.addEventListener('pointerup', () => {
    mouseFire = false;
  });

  let target: RayHit | null = null;
  // The player's teddy (REQ-056), seen in the view from behind (REQ-057).
  const teddy = createTeddy(scene);
  teddy.setVisible(false);
  let cameraMode: CameraMode = 'first';
  let walkPhase = 0;
  const motionFilter = new MotionFilter();
  // Throwables in flight (REQ-062): own ones can hit other players.
  const throwFx = createThrowFx(scene);
  const throwTimer = new ThrowTimer();
  const flying: Array<{ p: Projectile; mesh: InstancedMesh; kind: BallKind; own: boolean; /** Cars it started in: it flies out of them. */ from: number[] }> = [];
  const hooks: GameHooks = {
    targets: () => [],
    canThrow: () => true,
    onThrow: () => undefined,
    onHit: () => undefined,
    onEdit: () => undefined,
    frame: () => undefined,
    mobMode: () => (gingerbreadOn && mobsActive ? 'local' : 'off'),
    selfId: () => 0,
    mobPlayers: () => [],
    onMobEvents: () => undefined,
    onMobHit: () => undefined,
    onMobBroken: () => undefined,
    score: () => undefined,
    requestCar: (car) => enterCar(car.id),
    onCarExit: () => undefined,
    onCarWrecked: () => undefined,
  };
  // Cars (REQ-094): at the school now, along the streets once their
  // names and ground are loaded.
  const fleet = new Fleet(world);
  fleet.parkAround({ x: 0, y: floorY, z: 0 });
  const carView = new CarView(scene);
  const crashView = new CrashView(scene);
  const bumps = new Bumps();
  /** The car the player drives; `body` moves, the fleet follows it. */
  let drive: { id: number; body: CarBody; damage: number } | null = null;
  /** The way the camera takes from the eyes to above the car, 0 to 1. */
  let topView = { t: 0, x: 0, y: 0, z: 0, pitch: 0, yaw: 0, height: 0 };
  /** A note in place of the speed for some seconds. */
  let carNote = { text: '', left: 0 };
  let settleIn = 0;
  let padCarDown = false;
  // Shooting, spraying and throwing from a car (REQ-101): held down, or
  // tapped shorter than a frame.
  const trigger = new Trigger();
  const jetHits = new JetHits();
  /** Other players' fire engines spray at the same pace. */
  const jets = new Map<number, Trigger>();
  let fireTap = false;
  // Sounds (REQ-106).
  const vehicleSounds = new VehicleSounds(sound);
  /** Seconds the own horn still sounds. */
  let hornLeft = 0;
  /** Gingerbread men standing in the last frame. */
  let mobsStanding = new Set<number>();
  let mouseFire = false;
  let spraying = false;
  const carHint = document.getElementById('carHint');
  const inMenu = (): boolean => document.body.classList.contains('inMenu');
  /** Something in the world sounds; behind the menu it is quiet. */
  const hear = (name: EffectName, at?: Place): void => {
    if (!inMenu()) sound.play(name, at);
  };
  /** A change to the bricks, own or another player's. */
  const hearEdit = (e: Edit): void => {
    if (e.op === 'place') {
      // Puddles and snow come from throws, which splash already.
      const wet = e.piece.id === BLOCK_IDS.water || e.piece.id === BLOCK_IDS.snowtile;
      if (!wet) hear('place', e.piece);
    } else hear(e.op === 'break' ? 'brick' : e.op === 'fell' ? 'tree' : 'blast', e);
  };
  const honk = (): void => {
    if (drive && !inMenu()) hornLeft = SHORTEST_HORN;
  };
  /** Horns, engines and animals this frame. */
  const updateSounds = (hornHeld: boolean, dt: number): void => {
    sound.update(dt, { x: player.x, z: player.z, yaw: drive ? 0 : camera.rotation.y });
    hornLeft = Math.max(0, hornLeft - dt);
    if (hornHeld) honk();
    if (inMenu()) return;
    if (drive) {
      vehicleSounds.drive({ id: drive.id, x: player.x, z: player.z, speed: forwardSpeed(drive.body) });
      if (hornLeft > 0) vehicleSounds.horn({ id: drive.id, x: player.x, z: player.z });
    }
    for (const { x, z, car } of hooks.mobPlayers()) if (car) vehicleSounds.drive({ id: car.id, x, z, speed: car.speed });
    vehicleSounds.idle(fleet.within(player.x, player.z, HEARING_RANGE).filter((c) => c.driver === null), dt);
  };
  const drivenPlace = (): CarPlace | null =>
    drive && { id: drive.id, x: drive.body.x, y: drive.body.y, z: drive.body.z, yaw: drive.body.yaw, driver: hooks.selfId(), damage: drive.damage };
  const enterCar = (id: number): void => {
    const car = fleet.get(id);
    if (!car || drive) return;
    drive = { id, body: carBody(id, car.x, car.y, car.z, car.yaw), damage: car.damage };
    fleet.place({ ...car, driver: hooks.selfId() });
    const p = camera.position;
    topView = { t: 0, x: p.x, y: p.y, z: p.z, pitch: camera.rotation.x, yaw: camera.rotation.y, height: topCameraHeight(0, gearOf(id) !== null) };
    teddy.setVisible(true);
    teddy.pose(teddyPose({ speed: 0, onGround: true, vy: 0 }, 0, 0));
    document.body.classList.add('driving');
    document.body.classList.toggle('geared', gearOf(id) !== null);
    fireTap = false;
  };
  /** Move a car; one that is broken falls apart (REQ-097). */
  const placeCar = (car: CarPlace): void => {
    if (!fleet.place(car)) return;
    crashView.wreck(car);
    hear('wreck', car);
  };
  /**
   * A hard crash (REQ-097): break the pieces in the way, each as an edit
   * so group games see the same, and damage the car.
   */
  const crashed = (crash: Crash): boolean => {
    if (!drive) return false;
    let broke = 0;
    for (const [x, y, z] of crash.cells) {
      // Pieces cover several cells: those already gone are skipped.
      const id = getBlock(world, x, y, z);
      if (y <= UNBREAKABLE_Y || !smashable(id)) continue;
      const edit: Edit = { op: id === BLOCK_IDS.wood ? 'fell' : 'break', x, y, z };
      crashView.bricks(x + 0.5, y * PLATE_HEIGHT, z + 0.5, blockColor(id), 2);
      applyEdit(edit);
      hooks.onEdit(edit);
      broke++;
    }
    hear('crash', drive.body);
    drive.damage = Math.min(WRECKED, drive.damage + crashDamage(drive.id, crash.impact, broke > 0));
    return broke > 0;
  };
  /** Out of the car: it stays, the view is the player's own again. */
  const dropCar = (): CarPlace | null => {
    const place = drivenPlace();
    if (!drive || !place) return null;
    const parked = { ...place, driver: null };
    placeCar(parked);
    carView.setOnTop(drive.id, false);
    for (const m of teddy.root.getChildMeshes()) m.renderingGroupId = 0;
    drive = null;
    camera.rotation.set(0, parked.yaw, 0);
    teddy.setVisible(cameraMode === 'behind');
    document.body.classList.remove('driving', 'geared');
    return parked;
  };
  /** Get out at `spot` and tell the others. */
  const leaveCar = (spot: { x: number; y: number; z: number }): void => {
    const parked = dropCar();
    if (!parked) return;
    player = createPlayer(spot.x, spot.y, spot.z);
    hooks.onCarExit(parked);
  };
  const useCar = (): void => {
    // Not behind the menu, and not while a gingerbread man holds on.
    if (document.body.classList.contains('inMenu') || heldFor > 0) return;
    if (!drive) {
      const car = fleet.reachable(player.x, player.y, player.z);
      if (car) hooks.requestCar(car);
      return;
    }
    const spot = exitSpot(world, drive.body);
    if (!spot) {
      carNote = { text: 'Kein Platz zum Aussteigen / No room to get out', left: 2 };
      return;
    }
    leaveCar(spot);
  };
  /** Draw the cars near the player, the driven one with its driver. */
  const updateCars = (dt: number): void => {
    // Spread out: looking for newly loaded streets twice a second.
    settleIn -= dt;
    if (settleIn <= 0) {
      settleIn = 0.5;
      fleet.settle(player.x, player.z, CAR_DISTANCE);
    }
    fleet.update(dt);
    crashView.update(dt);
    const near = fleet.within(player.x, player.z, CAR_DISTANCE);
    carView.keep(new Set(near.map((c) => c.id)));
    for (const c of near) {
      const stance = carStance(world, c);
      carView.show(c.id, c.x, stance.y, c.z, c.yaw, stance.pitch, dt);
      // Up to six puffs a second from the bonnet, the more the worse.
      if (c.damage >= SMOKING && !vehicleLook(c.id).spec.animal && Math.random() < (c.damage / WRECKED) * 6 * dt) {
        crashView.smoke(c.x + 3.5 * Math.sin(c.yaw), stance.y + 2.6, c.z + 3.5 * Math.cos(c.yaw));
      }
    }
    const place = drivenPlace();
    if (place) {
      const seat = carView.seat(place);
      placeTeddy(teddy, seat.x, seat.y, seat.z, place.yaw);
      // Under a tree crown or a bridge the own car shows through.
      const layer = Math.ceil(place.y / PLATE_HEIGHT) + 12;
      let covered = false;
      for (let y = layer; y < layer + 60 && !covered; y++) {
        covered = isSolid(getBlock(world, Math.floor(place.x), y, Math.floor(place.z)));
      }
      carView.setOnTop(place.id, covered);
      for (const m of teddy.root.getChildMeshes()) m.renderingGroupId = covered ? 1 : 0;
    }
    carNote.left = Math.max(0, carNote.left - dt);
    const reachable = !drive && heldFor <= 0 ? fleet.reachable(player.x, player.y, player.z) : null;
    document.body.classList.toggle('nearCar', reachable !== null);
    const isAnimal = (id: number): boolean => vehicleLook(id).spec.animal;
    if (carHint) {
      carHint.classList.toggle('hidden', !drive && !reachable && carNote.left <= 0);
      // Touch screens have a car button instead of the key.
      const key = document.body.classList.contains('touch') ? '' : 'C: ';
      const gear = drive && gearOf(drive.id);
      const fire = gear && key ? `T: ${tr(GEAR[gear].label)} – ` : '';
      const text = carNote.left > 0
        ? tr(carNote.text)
        : drive
          ? `${tr('Zustand / condition')} ${Math.ceil(WRECKED - drive.damage)} % – ${Math.round(Math.abs(forwardSpeed(drive.body)) * METERS_PER_STUD * 3.6)} km/h – ${fire}${key}${tr(isAnimal(drive.id) ? 'Absteigen / get off' : 'Aussteigen / get out')}`
          : `${key}${tr(reachable && isAnimal(reachable.id) ? 'Aufsteigen / ride' : 'Einsteigen / get in')}`;
      if (carHint.textContent !== text) carHint.textContent = text;
    }
  };
  /** The camera above the car, north up; it glides up from the eyes. */
  const cameraAbove = (body: CarBody, dt: number): void => {
    topView.height += (topCameraHeight(forwardSpeed(body), gearOf(body.id) !== null) - topView.height) * (1 - Math.exp(-dt * 2));
    topView.t = Math.min(1, topView.t + dt / 0.7);
    const k = topView.t * topView.t * (3 - 2 * topView.t);
    // Kerbs do not shake the picture.
    const goal = body.y + topView.height;
    const y = topView.t < 1 ? topView.y + (goal - topView.y) * k : camera.position.y + (goal - camera.position.y) * (1 - Math.exp(-dt * 8));
    camera.position.set(topView.x + (body.x - topView.x) * k, y, topView.z + (body.z - topView.z) * k);
    camera.rotation.set(topView.pitch + (MAX_PITCH - topView.pitch) * k, topView.yaw + turnTo(topView.yaw, 0) * k, 0);
    cameraBack = 0;
  };
  // Gingerbread men at the school (REQ-087), around the start point.
  const gingerbreadOn = new URLSearchParams(window.location.search).get('gingerbread') !== '0';
  const horde = new Horde(world, { x: 0, y: floorY, z: 0 });
  const gingerView = new GingerbreadView(scene);
  let mobStates: MobState[] = [];
  /** Single player: on once the game starts (not behind the menu). */
  let mobsActive = false;
  /** Seconds the player is still held by a gingerbread man. */
  let heldFor = 0;
  const heldNote = document.getElementById('held');
  const holdSelf = (seconds: number): void => {
    // Pulled out of the car, which stays there (REQ-096).
    if (drive) leaveCar(exitSpot(world, drive.body) ?? drive.body);
    heldFor = Math.max(heldFor, seconds);
    hear('caught');
    hooks.score(POINTS.held);
  };
  /** A throw by player `by` hit gingerbread man `id` run here. */
  const mobHit = (id: number, by: number, smash = false): void => {
    if (horde.hit(id, smash)?.kind === 'broken') mobBroken(by);
  };
  /** A bonus point for breaking one (REQ-091). */
  const mobBroken = (by: number): void => {
    if (by === hooks.selfId()) hooks.score(POINTS.broken);
    hooks.onMobBroken(by);
  };
  const mobTargets = (): Target[] =>
    hooks.mobMode() === 'local'
      ? horde.targets()
      : hooks.mobMode() === 'remote'
        ? mobStates.filter((m) => m.alive).map((m) => ({ id: m.id, x: m.x, y: m.y, z: m.z }))
        : [];
  const updateMobs = (dt: number): void => {
    const mode = hooks.mobMode();
    if (mode === 'local') {
      const self: MobPlayer = {
        id: hooks.selfId(),
        x: player.x,
        y: player.y,
        z: player.z,
        ...(drive ? { car: { id: drive.id, yaw: drive.body.yaw, speed: forwardSpeed(drive.body) } } : {}),
      };
      const events = horde.step(dt, [self, ...hooks.mobPlayers()]);
      for (const e of events) {
        if (e.kind === 'hold' && e.player === self.id) holdSelf(e.seconds);
        // Broken by a car (REQ-096): the bonus point as for a throw.
        if (e.kind === 'broken' && e.by !== undefined) mobBroken(e.by);
      }
      mobStates = horde.states();
      hooks.onMobEvents(events, mobStates);
    }
    const standing = new Set(mobStates.filter((m) => m.alive).map((m) => m.id));
    for (const m of mobStates) if (!m.alive && mobsStanding.has(m.id)) hear('crumble', m);
    mobsStanding = standing;
    gingerView.setVisible(mode !== 'off');
    if (mode !== 'off') gingerView.update(mobStates, dt);
    heldFor = Math.max(0, heldFor - dt);
    if (heldNote) {
      heldNote.classList.toggle('hidden', heldFor <= 0);
      if (heldFor > 0) {
        heldNote.textContent = tr(
          `Ein Lebkuchenmann hält dich fest! ${Math.ceil(heldFor)} / A gingerbread man is holding you! ${Math.ceil(heldFor)}`,
        );
      }
    }
  };
  /** Motion of the player for the animation, every frame (REQ-056). */
  let motion = { speed: 0, onGround: true, vy: 0 };
  /** Others' edits whose area is not loaded yet (REQ-060). */
  let pendingEdits: Edit[] = [];
  /** An own throw, jet or shot hit a gingerbread man: a point (REQ-091). */
  const ownMobHit = (id: number, smash = false): void => {
    hooks.score(POINTS.hit);
    hooks.onMobHit(id, smash);
    if (hooks.mobMode() === 'local') mobHit(id, hooks.selfId(), smash);
  };
  /** What a tank shot at this cell does to cars, also far from bricks. */
  const blastCars = (e: { x: number; y: number; z: number }, own: boolean): void => {
    const at = { x: e.x + 0.5, y: e.y * PLATE_HEIGHT, z: e.z + 0.5 };
    if (Math.hypot(at.x - player.x, at.z - player.z) < CAR_DISTANCE) {
      for (let i = 0; i < 6; i++) crashView.smoke(at.x, at.y + 1, at.z);
    }
    for (const c of fleet.within(at.x, at.z, BLAST_RADIUS + LONGEST)) {
      const damage = shotDamage(c, at, BLAST_RADIUS);
      if (damage === 0) continue;
      // The own tank stands its own shots; other drivers count theirs.
      if (c.id === drive?.id) {
        if (!own) drive.damage = Math.min(WRECKED, drive.damage + damage);
      } else if (c.driver === null) {
        const hit = { ...c, damage: Math.min(WRECKED, c.damage + damage) };
        placeCar(hit);
        if (own && hit.damage >= WRECKED) hooks.onCarWrecked(c.id);
      }
    }
  };
  /** The own tank shot burst here (REQ-101); teddies are never hurt. */
  const shotBurst = (burst: Exclude<Burst, { kind: 'gone' }>): void => {
    for (const p of hooks.mobPlayers()) {
      const d = p.car
        ? distanceToCar({ id: p.car.id, x: p.x, z: p.z, yaw: p.car.yaw }, burst.x, burst.z)
        : Math.hypot(p.x - burst.x, p.z - burst.z);
      if (d <= BLAST_RADIUS && Math.abs(p.y - burst.y) < 2 * BLAST_RADIUS) hooks.onHit(p.id);
    }
    for (const t of mobTargets()) {
      if (Math.hypot(t.x - burst.x, t.z - burst.z) <= BLAST_RADIUS && Math.abs(t.y - burst.y) < 2 * BLAST_RADIUS) ownMobHit(t.id, true);
    }
    const edit: Edit = { op: 'blast', x: Math.floor(burst.x), y: Math.floor(burst.y / PLATE_HEIGHT), z: Math.floor(burst.z) };
    blastCars(edit, true);
    applyEdit(edit);
    hooks.onEdit(edit);
  };
  /** Shoot, spray or throw from the driven car (REQ-101). */
  const updateGear = (held: boolean, dt: number): void => {
    jetHits.update(dt);
    const gear = drive && gearOf(drive.id);
    const on = gear !== null && (held || fireTap) && hooks.canThrow() && !document.body.classList.contains('inMenu');
    fireTap = false;
    spraying = on && gear === 'spray';
    if (spraying && drive) vehicleSounds.jet({ id: drive.id, x: player.x, z: player.z });
    for (const n of trigger.update(gear, on, dt)) {
      if (!drive || !gear) break;
      const { body } = drive;
      const p = shoot(body, gear, n, body.vx, body.vz);
      const t = { x: p.x, y: p.y, z: p.z, vx: p.vx, vy: p.vy, vz: p.vz };
      if (gear === 'spray') {
        // The others see the jet from this car's pose.
        addFlying({ kind: 'spray', ...t }, true);
        continue;
      }
      const shot: Throw = { kind: gear === 'shell' ? 'shell' : season, ...t };
      addFlying(shot, true);
      hooks.onThrow(shot);
      if (gear === 'shell') crashView.smoke(body.x + Math.sin(body.yaw) * 7, p.y, body.z + Math.cos(body.yaw) * 7);
    }
  };
  const addFlying = (t: Omit<Throw, 'kind'> & { kind: BallKind }, own: boolean): void => {
    const mesh = throwFx.ball(t.kind);
    if (t.kind !== 'spray') hear(t.kind === 'shell' ? 'shot' : 'throw', t);
    mesh.position.set(t.x, t.y, t.z);
    flying.push({ p: { x: t.x, y: t.y, z: t.z, vx: t.vx, vy: t.vy, vz: t.vz, age: 0 }, mesh, kind: t.kind, own, from: fleet.at(t.x, t.y, t.z) });
  };
  /** A throw bursts; the water jet only drips. */
  const burstBall = (wet: Season, at: { x: number; y: number; z: number }, drops?: number): void => {
    throwFx.burst(wet, at.x, at.y, at.z, drops);
    if (drops === undefined) hear(wet === 'winter' ? 'snow' : 'splash', at);
  };
  const updateFlying = (dt: number): void => {
    throwTimer.update(dt);
    throwFx.update(dt);
    if (flying.length === 0) return;
    const targets = [...hooks.targets(), ...mobTargets()];
    for (let i = flying.length - 1; i >= 0; i--) {
      const f = flying[i]!;
      // Others' throws only show; their thrower decides hits.
      // Tank shots and the water jet do not go through cars (REQ-101).
      const fromCar = f.kind === 'shell' || f.kind === 'spray';
      const inCar = (x: number, y: number, z: number): boolean => fleet.at(x, y, z).some((id) => !f.from.includes(id));
      const burst = stepProjectile(f.p, dt, world, f.own ? targets : [], fromCar ? inCar : undefined);
      f.mesh.position.set(f.p.x, f.p.y, f.p.z);
      if (!burst) continue;
      if (f.kind === 'shell') {
        // Others' holes come as their edit.
        if (f.own && burst.kind !== 'gone') shotBurst(burst);
        f.mesh.dispose();
        flying.splice(i, 1);
        continue;
      }
      const jet = f.kind === 'spray';
      const wet: Season = f.kind === 'winter' ? 'winter' : 'summer';
      if (burst.kind !== 'gone') burstBall(wet, burst, jet ? 3 : undefined);
      // Negative ids are gingerbread men (REQ-087).
      if (burst.kind === 'player' && burst.id < 0) {
        if (!jet || jetHits.counts(burst.id, JET_MOB_PAUSE)) ownMobHit(burst.id);
      } else if (burst.kind === 'player') {
        if (!jet || jetHits.counts(burst.id, BUMP_PAUSE)) hooks.onHit(burst.id);
      }
      // Own throws leave a snow or water tile (REQ-066); others' tiles
      // come as their thrower's edit.
      if (burst.kind !== 'gone' && f.own && (!jet || jetHits.counts('puddle', JET_PUDDLE_PAUSE))) {
        // A player hit falls to the ground at the player's feet.
        const cell = tileCell(world, burst.kind === 'block' ? burst.air : [burst.x, burst.y, burst.z], wet);
        if (cell) {
          const id = wet === 'winter' ? BLOCK_IDS.snowtile : BLOCK_IDS.water;
          const edit: Edit = { op: 'place', piece: { id, x: cell[0], y: cell[1], z: cell[2], w: 1, h: 1, d: 1 } };
          applyEdit(edit);
          hooks.onEdit(edit);
        }
      }
      f.mesh.dispose();
      flying.splice(i, 1);
    }
  };
  let clock = 0;
  /** How far the camera is behind the eyes (0 in first person). */
  let cameraBack = 0;
  /** Extra camera height for overview screenshots (debug only). */
  let eyeLift = 0;
  /** Camera offset that smooths step climbs (negative, decays to 0). */
  let stepLift = 0;
  /** Where the selected piece would go against the targeted face. */
  const planNext = (): Piece | null =>
    target &&
    planPlacement(world, target, (picker.yaw = camera.rotation.y, picker.choice), PLATES_PER_BRICK, (p) =>
      pieceOverlapsPlayer(player, p),
    );
  const updateTarget = (): void => {
    // Nothing to build with from inside a car (REQ-094).
    if (drive) {
      target = null;
      highlightPiece(highlight, null);
      framePiece(preview, null);
      return;
    }
    const dir = camera.getDirection(Vector3.Forward());
    const p = camera.position;
    // From behind, aim through the screen centre with the same reach
    // from the character (REQ-057).
    target = raycastBlock(world, [p.x, p.y, p.z], [dir.x, dir.y, dir.z], RAYCAST_REACH + cameraBack);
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
    const dt = engine.getDeltaTime() / 1000;
    // Touch stick (REQ-034) and gamepad (REQ-046) add analog input; keys
    // win when several are used.
    const keys = mx !== 0 || mz !== 0;
    const pad = readGamepad();
    if (!keys) {
      mx = touch.mx;
      mz = touch.mz;
      if (mx === 0 && mz === 0 && pad) {
        mx = pad.mx;
        mz = pad.mz;
      }
    }
    if (pad) {
      camera.rotation.y += pad.lookX * PAD_LOOK_SPEED * dt;
      camera.rotation.x += pad.lookY * PAD_LOOK_SPEED * dt;
    }
    if (pad?.car && !padCarDown) useCar();
    padCarDown = pad?.car ?? false;
    // Walk on the horizontal plane relative to the view direction; Shift
    // runs, sticks run at full push (REQ-046).
    const run = pressed.has('ShiftLeft') || pressed.has('ShiftRight');
    let { vx, vz } = walkVelocity(mx, mz, camera.rotation.y, topSpeed(!keys, run));
    // Held by a gingerbread man (REQ-087): no walking or jumping.
    const held = heldFor > 0;
    if (held) {
      vx = 0;
      vz = 0;
    }

    const prevY = player.y;
    const prevX = player.x;
    const prevZ = player.z;
    // In the surroundings (REQ-038) wait until the ground there is loaded;
    // after a teleport, land on it.
    const groundTop = outsideTop(player.x, player.z);
    if (drive) {
      // The car moves the player (REQ-094). Keys steer the car itself,
      // sticks point where it should go on the screen.
      const up = Number(pressed.has('KeyW') || pressed.has('ArrowUp'));
      const down = Number(pressed.has('KeyS') || pressed.has('ArrowDown'));
      const lefts = Number(pressed.has('KeyA') || pressed.has('ArrowLeft'));
      const rights = Number(pressed.has('KeyD') || pressed.has('ArrowRight'));
      const byKeys = up + down + lefts + rights > 0;
      const wheel = byKeys ? { throttle: up - down, steer: rights - lefts } : stickDrive(mx, mz, drive.body);
      const { id, body } = drive;
      const others = fleet.within(body.x, body.z, 30).filter((c) => c.id !== id);
      const handbrake = pressed.has('Space') || touch.jump || (pad?.jump ?? false);
      drive.body = stepCar(world, body, { ...wheel, handbrake }, dt, others, crashed);
      fleet.place({ ...drivenPlace()!, damage: Math.min(drive.damage, WRECKED - 1) });
      // Hitting another player's teddy scores like a throw (REQ-096).
      const onFoot = hooks.mobPlayers().filter((p) => !p.car);
      for (const hit of bumps.update(drive.body, onFoot, dt)) hooks.onHit(hit);
      player = { ...createPlayer(drive.body.x, drive.body.y, drive.body.z), onGround: true };
      if (drive.damage >= WRECKED) {
        // The driver steps out unharmed (REQ-097).
        const [de = '', en = ''] = vehicleLook(drive.id).spec.label.split(' / ');
        carNote = {
          text: `${de} ist in seine Steine zerfallen! / ${en[0]!.toUpperCase()}${en.slice(1)} fell apart into its bricks!`,
          left: 4,
        };
        leaveCar(exitSpot(world, drive.body) ?? drive.body);
      }
    } else if (groundTop === null) {
      // Not loaded yet: hold still.
    } else {
      if (dropPending) {
        player = createPlayer(player.x, Math.max(groundTop, 0) * PLATE_HEIGHT, player.z);
        dropPending = false;
      }
      // Out of snow or bricks that appeared where the player stands.
      player = liftOutOfBlocks(world, player);
      player = stepPlayer(
        world,
        player,
        { vx, vz, jump: !held && (pressed.has('Space') || touch.jump || (pad?.jump ?? false)) },
        dt,
      );
      // Around the cars, not through them (REQ-094).
      player = { ...player, ...fleet.walkAround({ x: prevX, z: prevZ }, player) };
      player = { ...player, ...fleet.pushAside(player) };
    }
    if (legoTiles) {
      // Bricks close by, column tops for the middle distance.
      const radius = legoRadius(renderer.distances.near);
      const topsRadius = Math.max(renderer.distances.mid, renderer.distances.near) + TILE_SPAN;
      const lt = legoTiles;
      frameStats.time('request', () => lt.request(player.x, player.z, radius, topsRadius));
      // Often: tiles loaded only for their tops hold bricks until then.
      if (evictFrames % 20 === 0) {
        frameStats.time('evict', () => lt.evict(player.x, player.z, radius + LEGO_SLACK, topsRadius + TILE_SPAN));
      }
      const { arrived, thinned, left } = legoTiles.takeChanges();
      if (snowy) frameStats.time('snow', () => arrived.forEach(([cx, cz]) => scatterSnow(world, cx, cz, snow.amount)));
      if (arrived.length > 0 && pendingEdits.length > 0) {
        const waiting = pendingEdits;
        pendingEdits = [];
        for (const e of waiting) applyEdit(e);
      }
      if (arrived.length + thinned.length + left.length > 0) {
        frameStats.time('tops', () => renderer.chunksChanged(arrived, left, thinned));
      }
    }
    if (surroundings && ++evictFrames % 120 === 0) {
      const sur = surroundings;
      frameStats.time('duploEvict', () => {
        sur.evict(player.x, player.z, renderer.surroundingsDistances.far + 2 * TILE_STUDS);
        if (world.outer instanceof DuploChunks) {
          world.outer.evict(player.x, player.z, renderer.distances.near + 4 * CHUNK_SIZE);
        }
      });
    }
    // Ease the view up after walking onto a step (REQ-024) instead of
    // popping: the lift starts below and decays within about 0.2 s.
    if (player.onGround && player.y - prevY > 0.2) stepLift -= player.y - prevY;
    stepLift *= Math.exp(-dt * 18);
    const eye: [number, number, number] = [player.x, player.y + EYE_HEIGHT + stepLift + eyeLift, player.z];
    motion = motionFilter.update(
      {
        speed: dt > 0 ? Math.hypot(player.x - prevX, player.z - prevZ) / dt : 0,
        onGround: player.onGround,
        vy: player.vy,
      },
      dt,
    );
    if (drive) {
      stepLift = 0;
      cameraAbove(drive.body, dt);
    } else if (cameraMode === 'first') {
      camera.position.set(...eye);
      cameraBack = 0;
    } else {
      const f = camera.getDirection(Vector3.Forward());
      const behind = behindCamera(world, eye, [f.x, f.y, f.z]);
      camera.position.set(...behind.position);
      cameraBack = behind.distance;
      // Animate the teddy by its walking speed (REQ-056).
      walkPhase = advancePhase(walkPhase, motion, dt);
      clock += dt;
      placeTeddy(teddy, player.x, player.y + stepLift, player.z, camera.rotation.y);
      teddy.pose(teddyPose(motion, walkPhase, clock));
    }
    frameStats.time('mobs', () => updateMobs(dt));
    updateGear(pressed.has('KeyT') || mouseFire || touch.throwing || (pad?.fire ?? false), dt);
    frameStats.time('throws', () => updateFlying(dt));
    hooks.frame(dt);
    frameStats.time('cars', () => updateCars(dt));
    updateSounds(pressed.has('KeyH') || touch.horn || (pad?.horn ?? false), dt);
    updateTarget();
    frameStats.time('meshes', () => renderer.update(player.x, player.z));
    frameStats.time('shadows', () => {
      const chunks = renderer.chunkMeshes;
      const reach = SHADOW_RADIUS + 24;
      const casters: AbstractMesh[] = chunks.filter((m) => {
        const c = m.getBoundingInfo().boundingBox.centerWorld;
        return Math.abs(c.x - player.x) < reach && Math.abs(c.z - player.z) < reach;
      });
      casters.push(...teddy.root.getChildMeshes(), ...carView.meshes);
      sun.update(player.x, player.y, player.z, casters, [...chunks, ...renderer.studMeshes]);
    });
  });

  /** Keep changed Duplo chunks and show the change far away (REQ-040). */
  const duploEdited = (p: Piece): void => {
    // Changed toy-brick tiles stay loaded (REQ-047).
    for (const [x, z] of [[p.x, p.z], [p.x + p.w - 1, p.z], [p.x, p.z + p.d - 1], [p.x + p.w - 1, p.z + p.d - 1]]) {
      legoTiles?.markEdited(x!, z!);
    }
    if (world.outer instanceof DuploChunks) {
      world.outer.edited(world, p.x, p.z, p.x + p.w - 1, p.z + p.d - 1);
    }
  };

  const breakTarget = (): boolean => {
    updateTarget();
    if (!target) return false;
    // Whole pieces come out together (REQ-028, REQ-029).
    const piece = pieceAt(world, target.x, target.y, target.z, PLATES_PER_BRICK);
    if (!piece || piece.y <= UNBREAKABLE_Y) return false;
    removePiece(world, target.x, target.y, target.z, PLATES_PER_BRICK);
    duploEdited(piece);
    const edit: Edit = { op: 'break', x: piece.x, y: piece.y, z: piece.z };
    hooks.onEdit(edit);
    hearEdit(edit);
    renderer.areaChanged(
      piece.x,
      piece.z,
      piece.x + piece.w - 1,
      piece.z + piece.d - 1,
    );
    updateTarget();
    return true;
  };

  /** Another player's edit (REQ-060), once its columns are loaded. */
  const applyEdit = (e: Edit): void => {
    const reach = e.op === 'fell' ? FELL_REACH : e.op === 'blast' ? BLAST_REACH : 0;
    const area =
      e.op === 'place' ? e.piece : { x: e.x - reach, z: e.z - reach, w: 2 * reach + 1, d: 2 * reach + 1 };
    const corners = [
      [area.x, area.z],
      [area.x + area.w - 1, area.z + area.d - 1],
    ] as const;
    if (!corners.every(([x, z]) => hasColumn(world, x, z))) {
      pendingEdits.push(e);
      return;
    }
    hearEdit(e);
    if (e.op === 'fell') {
      const pieces = fellTree(world, e.x, e.y, e.z);
      pieces.forEach(duploEdited);
      if (pieces.length > 0) renderer.areaChanged(area.x, area.z, area.x + area.w - 1, area.z + area.d - 1);
      return;
    }
    if (e.op === 'blast') {
      const pieces = blast(world, e.x, e.y, e.z, UNBREAKABLE_Y);
      pieces.forEach(duploEdited);
      if (pieces.length === 0) return;
      if (Math.hypot(e.x - player.x, e.z - player.z) < CAR_DISTANCE) {
        for (let i = 0; i < 6; i++) {
          const p = pieces[Math.floor((i / 6) * pieces.length)]!;
          crashView.bricks(e.x + 0.5, e.y * PLATE_HEIGHT, e.z + 0.5, blockColor(p.id), 3);
        }
      }
      renderer.areaChanged(
        Math.min(...pieces.map((p) => p.x)),
        Math.min(...pieces.map((p) => p.z)),
        Math.max(...pieces.map((p) => p.x + p.w - 1)),
        Math.max(...pieces.map((p) => p.z + p.d - 1)),
      );
      return;
    }
    let piece: Piece | null;
    if (e.op === 'place') {
      piece = e.piece;
      placePiece(world, piece);
    } else {
      piece = pieceAt(world, e.x, e.y, e.z, PLATES_PER_BRICK);
      if (!piece || piece.y <= UNBREAKABLE_Y) return;
      removePiece(world, e.x, e.y, e.z, PLATES_PER_BRICK);
    }
    duploEdited(piece);
    renderer.areaChanged(piece.x, piece.z, piece.x + piece.w - 1, piece.z + piece.d - 1);
  };

  const placeTarget = (hit?: RayHit): boolean => {
    updateTarget();
    if (hit) target = hit;
    const planned = planNext();
    if (!planned) return false;
    placePiece(world, planned);
    duploEdited(planned);
    const edit: Edit = { op: 'place', piece: planned };
    hooks.onEdit(edit);
    hearEdit(edit);
    renderer.areaChanged(
      planned.x,
      planned.z,
      planned.x + planned.w - 1,
      planned.z + planned.d - 1,
    );
    updateTarget();
    return true;
  };

  // Piece picker keys: 1-7 toy sizes, 8-9 Duplo (REQ-040), Q/E material,
  // R rotate (REQ-030).
  window.addEventListener('keydown', (e) => {
    const digit = /^Digit([1-9])$/.exec(e.code);
    if (digit) picker.setSize(Number(digit[1]) - 1);
    else if (e.code === 'Digit0') picker.nextSlope();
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
    setSunShadows: (strength: number) => {
      sun.setStrength(shadowsWanted ? strength : 0);
      renderer.refreshMaterials();
    },
    setCornerShading: (strength: number) => {
      setAmbientOcclusion(strength);
      renderer.rebuildNear(player.x, player.z);
    },
    getPlayer: () => player,
    teleport: (x: number, z: number, y?: number) => {
      const parked = dropCar();
      if (parked) hooks.onCarExit(parked);
      // Landing happens in the frame loop once the ground there is known.
      player = createPlayer(x, y ?? player.y, z);
      dropPending = y === undefined;
    },
    setViewDistance,
    getTarget: () => target,
    breakTarget,
    placeTarget,
    setEyeLift: (units: number) => {
      eyeLift = units;
    },
    picker,
    toggleCamera: () => {
      // Always from above in a car (REQ-094).
      if (drive) return cameraMode;
      cameraMode = nextCameraMode(cameraMode);
      teddy.setVisible(cameraMode === 'behind');
      return cameraMode;
    },
    throwBall: () => {
      if (drive) {
        // From a car the loop shoots, as long as the button is held.
        fireTap = true;
        return false;
      }
      if (!hooks.canThrow() || !throwTimer.tryThrow()) return false;
      // From the teddy's eyes toward the screen centre.
      const eye = [player.x, player.y + EYE_HEIGHT, player.z];
      const f = camera.getDirection(Vector3.Forward());
      const p = launch(eye, [f.x, f.y, f.z]);
      const t: Throw = { kind: season, x: p.x, y: p.y, z: p.z, vx: p.vx, vy: p.vy, vz: p.vz };
      addFlying(t, true);
      hooks.onThrow(t);
      return true;
    },
    showThrow: (t: Throw) => addFlying(t, false),
    burstAt: (x: number, y: number, z: number) => burstBall(season, { x, y, z }),
    setSeason: (s: Season) => {
      season = s;
    },
    setSnow: (amount: number) => {
      const next = clampSnow(amount);
      if (next === snow.amount) return;
      snow.amount = next;
      if (!snow.on) return;
      // Chunks laid out already get the new amount now; the others when
      // they are laid out.
      const hx = world.sizeX / 2;
      const hz = world.sizeZ / 2;
      for (let cz = 0; cz < world.chunksZ; cz++) {
        for (let cx = 0; cx < world.chunksX; cx++) {
          const chunk = world.chunks[cz * world.chunksX + cx];
          if (!chunk || (!chunk.tiled && !snowy)) continue;
          rescatterSnow(world, cx, cz, next);
          const x0 = cx * CHUNK_SIZE - hx;
          const z0 = cz * CHUNK_SIZE - hz;
          renderer.areaChanged(x0, z0, x0 + CHUNK_SIZE - 1, z0 + CHUNK_SIZE - 1);
        }
      }
    },
    applyEdit: (e: Edit) => {
      if (e.op === 'blast') blastCars(e, false);
      applyEdit(e);
    },
    getPose: () => ({
      x: player.x,
      y: player.y,
      z: player.z,
      yaw: drive ? drive.body.yaw : camera.rotation.y,
      speed: motion.speed,
      air: !motion.onGround,
      ...(drive ? { car: drive.id, damage: drive.damage, ...(spraying ? { spray: true } : {}), ...(hornLeft > 0 ? { horn: true } : {}) } : {}),
    }),
    setFur: (rgb) => teddy.setFur(rgb),
    hooks,
    mobs: {
      start: () => {
        mobsActive = true;
      },
      setStates: (states) => {
        mobStates = states;
      },
      load: (states) => horde.load(states),
      hit: (id, by, smash) => mobHit(id, by, smash),
      hold: holdSelf,
      states: () => mobStates,
    },
    cars: {
      parkAlong: (streets) => fleet.parkAt(streetParking(streets)),
      use: useCar,
      place: placeCar,
      sync: (cars, keep) => fleet.sync(cars, keep),
      enter: enterCar,
      driven: drivenPlace,
      speed: () => (drive ? forwardSpeed(drive.body) : 0),
      drop: () => {
        dropCar();
      },
      seat: (car) => carView.seat(car),
      spray: (car, speed, dt) => {
        vehicleSounds.jet(car);
        let jet = jets.get(car.id);
        if (!jet) jets.set(car.id, (jet = new Trigger()));
        for (const n of jet.update('spray', true, dt)) {
          addFlying({ kind: 'spray', ...shoot(car, 'spray', n, Math.sin(car.yaw) * speed, Math.cos(car.yaw) * speed) }, false);
        }
      },
      horn: (car) => vehicleSounds.horn(car),
      honk,
      near: (radius) => fleet.within(player.x, player.z, radius),
    },
  };
}

/** Fetch a gzip-compressed file (REQ-037) and unpack it. */
async function fetchGzip(url: string): Promise<Uint8Array> {
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
  const unzipped = response.body.pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(unzipped).arrayBuffer());
}

/**
 * Duplo surroundings of a map (REQ-038), if it has them: the meta file
 * and overview now, tiles later as the player approaches.
 */
async function loadSurroundings(mapName: string): Promise<SurroundingsWorld | null> {
  try {
    const response = await fetch(`maps/${mapName}/meta.json`);
    if (!response.ok) return null;
    const meta = (await response.json()) as SurroundingsMeta;
    const overview = decodeOverview(await fetchGzip(`maps/${mapName}/overview.bin`));
    return new SurroundingsWorld(meta, overview, (i, j) =>
      fetchGzip(`maps/${mapName}/t${i}_${j}.bin`),
    );
  } catch {
    // The toy-brick area works on its own.
    return null;
  }
}

/**
 * Studs around the player within which toy-brick tiles hold their bricks
 * (REQ-047): the near distance plus half a tile, so a tile is there
 * before its chunks are drawn. Bricks go again LEGO_SLACK studs farther.
 */
function legoRadius(near: number): number {
  return near + TILE_SPAN / 2;
}
const LEGO_SLACK = 64;

function showHintError(message: string): void {
  const hint = document.getElementById('hint');
  if (hint) hint.textContent = tr(message);
  // The loading screen still covers the page (REQ-050).
  showLoadingError(message);
}

/**
 * Start menu (REQ-061): single player, or a group game on the test
 * server (REQ-059, REQ-060). After a round the page reloads into the
 * menu, so the next round starts with an unchanged world.
 */
function startMenu(game: Game, season: Season, settings: Settings, onSettings: (change: Partial<Settings>) => void, sound: GameSound): void {
  // Snowball or water bomb battle (REQ-063); winter preselects snowballs.
  const menu = new Menu(season, settings, sound);
  // A newer published version (REQ-074): the menu offers it, and going
  // back to the menu loads it. Checked now and every few minutes.
  let newer: string | null = null;
  const checkVersion = async (): Promise<void> => {
    void checkOtherCopy();
    const published = await publishedVersion();
    if (!published || !isNewer(APP_VERSION, published.version) || published.version === newer) return;
    newer = published.version;
    menu.setUpdate(newer);
  };
  // The other copy of the site (REQ-102): the released game offers the
  // pre-release version while that is newer, and that one the way back.
  const checkOtherCopy = async (): Promise<void> => {
    const other = await publishedVersion(IS_PREVIEW ? '../' : PREVIEW_PATH);
    if (other && (IS_PREVIEW || isNewer(APP_VERSION, other.version))) menu.setOtherCopy(other.version);
  };
  void checkVersion();
  window.setInterval(() => void checkVersion(), 5 * 60_000);
  const back = (): void => {
    if (newer) window.location.replace(reloadUrl(window.location.href, newer));
    else window.location.reload();
  };
  // Back to the main menu from the game (REQ-074): the page loads anew,
  // which also leaves a group game.
  document.getElementById('home')?.addEventListener('click', () => {
    document.exitPointerLock?.();
    back();
  });
  const handlers = {
    single: (battle: Season) => {
      game.setSeason(battle);
      game.mobs.start();
      // Points in single player too (REQ-091).
      let points = 0;
      game.hooks.score = (delta) => {
        // Never below zero (REQ-091).
        points = Math.max(0, points + delta);
        menu.showHud('', points);
      };
      menu.showHud('', 0);
      menu.hide();
    },
    // The same app version for everyone in a game (REQ-074).
    create: (maxPlayers: number, minutes: number, battle: Season) =>
      void connect({ t: 'create', maxPlayers, minutes, season: battle, version: APP_VERSION }),
    join: (code: string) => void connect({ t: 'join', code, version: APP_VERSION }),
    settings: onSettings,
  };
  const connect = async (first: ClientMessage): Promise<void> => {
    menu.showMessage('Verbinde … / Connecting …', () => menu.showStart(handlers));
    const url = serverUrl(window.location.search, window.location.hostname, window.location.protocol === 'https:');
    // A sleeping hosted server takes about a minute to wake (REQ-084).
    const waking = window.setTimeout(() => {
      menu.showMessage(
        'Der Server startet, das kann bis zu einer Minute dauern … / The server is starting, this can take up to a minute …',
        () => menu.showStart(handlers),
      );
    }, 5000);
    let session: Session | null = null;
    let client: NetClient;
    const open = () =>
      NetClient.connect(
        url,
        (msg) => session?.handle(msg),
        () => session?.lost(),
      );
    try {
      client = await open();
    } catch {
      window.clearTimeout(waking);
      menu.showStart(
        handlers,
        'Der Spiele-Server ist nicht erreichbar (npm run server). / The game server cannot be reached (npm run server).',
      );
      return;
    }
    window.clearTimeout(waking);
    session = new Session(game, menu, client, (message) => menu.showStart(handlers, message), back, open);
    client.send(first);
  };
  menu.showStart(handlers);
  // An invitation link (REQ-085) joins its game right away; the code
  // leaves the address so a reload after the round shows the menu.
  const invited = joinCodeFrom(window.location.search);
  if (invited) {
    window.history.replaceState(null, '', withoutJoin(window.location.href));
    handlers.join(invited);
  }
}

async function main(): Promise<void> {
  const canvas = document.getElementById('renderCanvas') as HTMLCanvasElement;
  // Settings kept on this device (REQ-067): language first.
  const storage = (() => {
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  })();
  let settings = loadSettings(storage);
  setLang(settings.lang);
  translatePage(document.body);
  const sound = new GameSound(!settings.sound);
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

  // The real Goldberg area (REQ-036) by default; ?map=goldberg loads the
  // earlier hand-made map.
  const mapName = mapFromQuery(window.location.search);
  // ?ao=0 switches corner shading off, for comparisons (REQ-077).
  const aoOff = new URLSearchParams(window.location.search).get('ao') === '0';
  setAmbientOcclusion(aoOff ? 0 : settings.cornerShade / 100);
  // Phones start with low quality and fewer bricks (REQ-054).
  // A quality chosen in the settings (REQ-067) unless the address sets one.
  const firstQuality: Quality =
    qualityFromQuery(window.location.search) ??
    (settings.quality === 'auto'
      ? startQuality(
          window.location.search,
          window.matchMedia?.('(pointer: coarse)').matches ?? false,
          Math.min(window.innerWidth, window.innerHeight),
        )
      : settings.quality);
  // Winter brings snow plates and snowballs (REQ-063, REQ-064).
  const winter = seasonFor(new Date(), window.location.search) === 'winter';
  showLoading('Karte wird geladen … / Loading the map …', 0.15);
  let world: VoxelWorld;
  // The area map comes in toy-brick tiles (REQ-047), other maps whole.
  let legoMeta: LegoMeta | null = null;
  try {
    if (mapName === AREA_MAP) {
      const response = await fetch(`maps/${mapName}/lego/meta.json`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      legoMeta = (await response.json()) as LegoMeta;
      world = worldFromMeta(legoMeta);
    } else {
      // Map files are gzip-compressed (REQ-037).
      world = decodeWorld(await fetchGzip(`maps/${mapName}.gmb`));
    }
  } catch {
    showHintError(
      'Karte konnte nicht geladen werden. / The map could not be loaded.',
    );
    return;
  }

  let surroundings: SurroundingsWorld | null = null;
  if (mapName === AREA_MAP) {
    document.getElementById('attribution')?.classList.remove('hidden');
    showLoading('Umgebung wird geladen … / Loading the surroundings …', 0.25);
    surroundings = await loadSurroundings(mapName);
    if (surroundings) {
      const sur = surroundings;
      world.outside = (x, z) => sur.topAt(x, z);
      world.outsideWater = (x, z) => sur.waterAt(x, z);
      // Duplo bricks near the player are voxel chunks (REQ-040); room for
      // the highest surroundings plus building headroom.
      world.outer = new DuploChunks(sur, world.sizeX / 2);
      world.height = Math.max(world.height, sur.maxTop() + 120);
    }
  }
  // Toy-brick tiles (REQ-047): those around the start now, the rest while
  // walking. Without Duplo data inside the toy-brick region nothing else
  // could show it from afar, so then every tile stays.
  let legoTiles: LegoTiles | null = null;
  // Snow plates (REQ-064) go on with the piece layout when the world has
  // one; otherwise on each chunk as it arrives.
  let snowOnArrival = false;
  // How much snow (REQ-071): ?snow= for one player, the server's amount in
  // a group game.
  const snow = { amount: snowFromQuery(window.location.search) ?? SNOW_SHARE, on: winter };
  if (legoMeta) {
    const keepAll = !surroundings || surroundings.innerHalfStuds > 0;
    legoTiles = new LegoTiles(world, legoMeta, (i, j) => fetchGzip(`maps/${mapName}/lego/c${i}_${j}.bin`), keepAll);
    await legoTiles.loadAround(
      0,
      0,
      keepAll ? Infinity : legoRadius(QUALITY_SETTINGS[firstQuality].nearDistance),
      (done, total) =>
        showLoading(
          tr(`Steine werden geladen … ${done} von ${total} / Loading bricks … ${done} of ${total}`),
          stepFraction(0.35, 0.8, done, total),
        ),
    );
    // The renderer reads what is loaded when it starts; snow first
    // (REQ-064).
    const first = legoTiles.takeChanges().arrived;
    if (winter && !snowWhenTiled(world, () => snow.amount)) {
      snowOnArrival = true;
      for (const [cx, cz] of first) scatterSnow(world, cx, cz, snow.amount);
    }
    if (legoTiles.loadedTiles === 0) {
      showHintError('Karte konnte nicht geladen werden. / The map could not be loaded.');
      return;
    }
  }

  const pickerBar = document.getElementById('picker');
  const showPicker = (picker: PiecePicker): void => {
    if (!pickerBar) return;
    const { w: a, d: b, duplo, slope } = picker.entry;
    const w = picker.rotated && !slope ? b : a;
    const d = picker.rotated && !slope ? a : b;
    const shape = slope
      ? slope.label
      : duplo
        ? 'Duplo'
        : blockShape(picker.choice.id) === 'plate'
          ? 'Platte / plate'
          : 'Stein / brick';
    pickerBar.replaceChildren();
    const swatch = document.createElement('span');
    swatch.className = 'swatch';
    swatch.style.background = BLOCK_SWATCH[picker.name];
    const label = document.createElement('span');
    label.textContent = `${w}×${d} ${tr(shape)} – ${tr(MATERIAL_LABELS[picker.name])}`;
    pickerBar.append(swatch, label);
  };
  // Touch overlay (REQ-034); its callbacks only fire after the game exists.
  let gameRef: Game | null = null;
  const touchOverlay = document.getElementById('touch');
  const touchInput = { mx: 0, mz: 0, jump: false, throwing: false, horn: false };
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
          else if (act === 'size') g.picker.setSize((g.picker.size + 1) % PICKER_SIZES.length);
          else if (act === 'rotate') g.picker.rotate();
          else if (act === 'materialPrev') g.picker.cycleMaterial(-1);
          else if (act === 'materialNext') g.picker.cycleMaterial(1);
          else if (act === 'camera') g.toggleCamera();
          else if (act === 'throw') g.throwBall();
          else if (act === 'car') g.cars.use();
          else if (act === 'horn') g.cars.honk();
        },
        activated: () => {
          hint?.classList.add('hidden');
          crosshair?.classList.remove('hidden');
        },
      })
    : touchInput;
  // Building the first meshes takes a moment: show that first.
  showLoading('Welt wird aufgebaut … / Building the world …', 0.9);
  await nextPaint();
  const game = createGame(
    engine,
    canvas,
    world,
    showPicker,
    touch,
    surroundings,
    legoTiles,
    firstQuality,
    snowOnArrival,
    snow,
    winter ? 'winter' : 'summer',
    sound,
  );
  gameRef = game;
  // World meshes keep no copy of their vertices (REQ-089): after a lost
  // graphics context (e.g. an iPhone app switch) they are built anew.
  engine.onContextRestoredObservable.add(() => game.renderer.rebuildAll());
  // Remove the loading screen once the first frame is on screen.
  void nextPaint().then(hideLoading);
  const locked = (): boolean => document.pointerLockElement === canvas;

  canvas.addEventListener('pointerdown', (e) => {
    // Touch looks by dragging; no pointer lock on phones (REQ-034).
    if (e.pointerType === 'touch') return;
    if (locked()) {
      if (e.button === 0) game.breakTarget();
      else if (e.button === 2) game.placeTarget();
      // Middle button throws (REQ-062).
      else if (e.button === 1) game.throwBall();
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
  let quality: Quality = firstQuality;
  let autoQuality = forced === null && settings.quality === 'auto';
  // The fog moves out while the frame rate allows it (owner request).
  // Anti-aliasing where the frame rate allows it (owner request 2026-12-12).
  const sharpness = new SharpnessTuner(sharpScaling(window.devicePixelRatio));
  const tuner = new ViewDistanceTuner(
    QUALITY_SETTINGS[quality].viewDistance,
    QUALITY_SETTINGS[quality].viewDistance,
    QUALITY_SETTINGS[quality].maxViewDistance,
  );
  // Adjusted during the whole game from the last minute (REQ-070).
  const auto = new AutoQuality(quality);
  const applyQuality = (q: Quality, announce: boolean): void => {
    quality = q;
    auto.set(q);
    const level = QUALITY_SETTINGS[q];
    game.setSunShadows(q === 'high' ? settings.sunShade / 100 : 0);
    game.renderer.studsEnabled = level.studs;
    game.renderer.studDistance = level.studDistance;
    game.renderer.distances = {
      near: level.nearDistance,
      mid: level.midDistance,
    };
    game.renderer.surroundingsDistances = {
      far: level.farDistance,
      view: level.viewDistance,
    };
    game.setViewDistance(level.viewDistance);
    tuner.reset(level.viewDistance, level.viewDistance, level.maxViewDistance);
    engine.setHardwareScalingLevel(level.hardwareScaling);
    sharpness.reset();
    if (announce && toast) {
      toast.textContent = tr(QUALITY_LABELS[q]);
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

  // Fullscreen (REQ-035): button and F key; the whole page goes fullscreen
  // so the overlays stay visible. iPhone Safari cannot, so the button
  // explains the home screen app there; it is hidden inside that app.
  const showNote = (text: string, ms: number): void => {
    if (!toast) return;
    toast.textContent = tr(text);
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
    // Camera behind the character (REQ-057).
    if (e.code === 'KeyV' && !e.repeat) game.toggleCamera();
    if (e.code === 'KeyT' && !e.repeat) game.throwBall();
    // Into and out of a car (REQ-094).
    if (e.code === 'KeyC' && !e.repeat) game.cars.use();
    if (e.code === 'KeyH' && !e.repeat) game.cars.honk();
  });

  // Debug overlay (REQ-032): off by default, F3 toggles, ?debug=1 starts on.
  const debugBox = document.getElementById('debug');
  let debugOn = debugFromQuery(window.location.search) || settings.debug;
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
      minFps: frameStats.minFps(),
      avgFps: auto.averageFps(),
      position: (() => {
        const p = game.getPlayer();
        return { x: p.x, y: p.y / PLATE_HEIGHT, z: p.z };
      })(),
      slowest: formatSlowest(frameStats.slowest()),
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

  // The name of the street underfoot (REQ-072), shown while on it. The
  // street file is optional; without it nothing shows.
  const streetBox = document.getElementById('street');
  if (streetBox) {
    void fetch(`maps/${mapName}/streets.json`)
      .then((r) => (r.ok ? (r.json() as Promise<{ streets: NamedStreet[] }>) : null))
      .then((data) => {
        if (!data) return;
        game.cars.parkAlong(data.streets);
        const names = new StreetNames(data.streets);
        let shown: string | null = null;
        window.setInterval(() => {
          const p = game.getPlayer();
          const name = names.nameAt(p.x * METERS_PER_STUD, p.z * METERS_PER_STUD);
          if (name === shown) return;
          shown = name;
          // Keep the last name while it fades out.
          if (name) streetBox.textContent = name;
          streetBox.classList.toggle('off', name === null);
        }, 250);
      })
      .catch(() => {});
  }

  // Start menu with the gear settings (REQ-061, REQ-067).
  startMenu(game, winter ? 'winter' : 'summer', settings, (change) => {
    const before = settings;
    const next = { ...settings, ...change };
    settings = next;
    saveSettings(storage, settings);
    if (next.lang !== before.lang) {
      setLang(next.lang);
      translatePage(document.body);
      showPicker(game.picker);
    }
    if (next.debug !== before.debug) showDebug(next.debug);
    if (next.sunShade !== before.sunShade) game.setSunShadows(quality === 'high' ? next.sunShade / 100 : 0);
    if (next.cornerShade !== before.cornerShade && !aoOff) game.setCornerShading(next.cornerShade / 100);
    if (next.quality !== before.quality) {
      autoQuality = next.quality === 'auto';
      if (next.quality !== 'auto') applyQuality(next.quality, true);
    }
  }, sound);
  const muteButton = document.getElementById('sound');
  if (muteButton) {
    setUpMuteButton(muteButton, settings.sound, (on) => {
      settings = { ...settings, sound: on };
      saveSettings(storage, settings);
      sound.setMuted(!on);
    });
  }

  engine.runRenderLoop(() => {
    const t0 = performance.now();
    game.scene.render();
    frameStats.add('frame', performance.now() - t0);
    frameStats.frame(engine.getDeltaTime());
    if (autoQuality && !document.hidden) {
      const next = auto.frame(engine.getDeltaTime());
      if (next) applyQuality(next, true);
    }
    if (!document.hidden && quality === 'high') {
      const scaling = sharpness.frame(engine.getDeltaTime());
      if (scaling !== null) engine.setHardwareScalingLevel(scaling);
    }
    if (!document.hidden) {
      const view = tuner.frame(engine.getDeltaTime());
      if (view !== null) {
        game.renderer.surroundingsDistances = { ...game.renderer.surroundingsDistances, view };
        game.setViewDistance(view);
      }
    }
  });
  window.addEventListener('resize', () => {
    engine.resize();
  });

  // Diagnostics hook for smoke tests and support.
  (window as unknown as Record<string, unknown>)['__goldbergDebug'] = {
    getMobs: () => game.mobs.states(),
    getPlayerState: () => ({
      ...game.getPlayer(),
      rotX: game.camera.rotation.x,
      rotY: game.camera.rotation.y,
    }),
    teleport: (x: number, z: number, y?: number) => game.teleport(x, z, y),
    toggleCamera: () => game.toggleCamera(),
    throwBall: () => game.throwBall(),
    /** Cars near the player, and the driven one with its speed (REQ-094). */
    getCars: (radius: number) => game.cars.near(radius),
    getDriven: () => {
      const car = game.cars.driven();
      return car && { ...car, speed: game.cars.speed() };
    },
    useCar: () => game.cars.use(),
    /** Put a car or animal somewhere (debug, screenshot checks). */
    placeCar: (car: CarPlace) => game.cars.place(car),
    /** How often each sound started (REQ-106). */
    getSounds: () => ({ ...sound.started }),
    /** Frame statistics: lowest fps and the slowest frame (REQ-032). */
    frameStats: () => ({ minFps: frameStats.minFps(), slowest: frameStats.slowest() }),
    /** Record frames slower than `over` ms with their parts (measuring). */
    logSlowFrames: (over: number) => {
      frameStats.log = { over, frames: [] };
      return frameStats.log.frames;
    },
    getCamera: () => {
      const p = game.camera.position;
      return { x: p.x, y: p.y, z: p.z };
    },
    setView: (rotX: number, rotY: number) => {
      game.camera.rotation.x = rotX;
      game.camera.rotation.y = rotY;
    },
    getTarget: () => game.getTarget(),
    /** Material at a cell, 0 for air (smoke test, REQ-101). */
    getBlock: (x: number, y: number, z: number) => getBlock(world, x, y, z),
    /** Place or break a piece directly (debug, screenshot checks). */
    applyEdit: (e: Edit) => game.applyEdit(e),
    breakTarget: () => game.breakTarget(),
    placeTarget: () => game.placeTarget(),
    setEyeLift: (units: number) => game.setEyeLift(units),
    /** Place the picked piece on top of cell (x, y, z). */
    placeOn: (x: number, y: number, z: number) =>
      game.placeTarget({ x, y, z, normal: [0, 1, 0], distance: 0 }),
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
    getViewDistance: () => game.scene.fogEnd,
    /** Chunks near the player still drawn coarse (REQ-082). */
    nearGaps: (radius: number) => {
      const p = game.getPlayer();
      return game.renderer.nearGaps(p.x, p.z, radius);
    },
    getRenderStats: () => ({
      drawnTriangles: game.scene.getActiveIndices() / 3,
      activeMeshes: game.scene.getActiveMeshes().length,
      fps: Math.round(engine.getFps()),
      quality,
      // Scene objects, to spot leaks while playing for long.
      meshes: game.scene.meshes.length,
      geometries: game.scene.geometries.length,
      materials: game.scene.materials.length,
      textures: game.scene.textures.length,
      ...game.renderer.stats(),
    }),
    getWorldInfo: () => ({
      sizeX: world.sizeX,
      sizeZ: world.sizeZ,
      height: world.height,
      groundTop: world.groundTop,
      // Toy-brick chunks held now and their bytes (REQ-047).
      heldChunks: world.chunks.reduce((n, c) => n + (c ? 1 : 0), 0),
      heldMB: Math.round(world.chunks.reduce((n, c) => n + (c ? c.data.length * 3 : 0), 0) / 1e6),
    }),
  };
}

void main();
