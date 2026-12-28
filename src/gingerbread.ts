/**
 * Gingerbread men (REQ-087): zombie-like walkers that start at the
 * school, walk to the nearest player, hold them for a few seconds and
 * then go on to the next player nearby. Five hits with a snowball or a
 * water bomb break one; a new one comes from the school later. Pure
 * logic; src/render/gingerbread.ts draws them.
 */

import { carOverlapsPoint, distanceToCar, FAST_CAR } from './cars.ts';
import { getBlock, type VoxelWorld } from './map/model.ts';
import { isSolid } from './map/blocks.ts';
import { PLATE_HEIGHT } from './map/scale.ts';
import { createPlayer, PLAYER_HEIGHT, type PlayerState, stepPlayer, WALK_SPEED } from './player.ts';

/** Gingerbread men around at the same time (proposed). */
export const GINGERBREAD_COUNT = 6;
/** Walking speed: slower than a walking player, so one can get away (proposed). */
export const GINGERBREAD_SPEED = 0.6 * WALK_SPEED;
/** How far (studs) a gingerbread man notices players (proposed). */
export const SIGHT = 80;
/** Distance (studs, horizontal) at which it grabs a player. */
export const REACH = 2.4;
/** Distance (studs) from a car's outline at which it pulls the driver out. */
export const CAR_REACH = 1.6;
/** Seconds a grabbed player cannot move (owner request). */
export const HOLD_SECONDS = 5;
/** Seconds a gingerbread man leaves a player alone after holding them (proposed). */
export const LEAVE_ALONE_SECONDS = 12;
/** Hits with snowballs or water bombs that break one (owner request). */
export const HITS_TO_BREAK = 5;
/** Seconds until a broken one is replaced at the school (proposed). */
export const RESPAWN_SECONDS = 30;
/** Where they start: a ring around the school yard (studs from the start point). */
export const SPAWN_MIN = 30;
export const SPAWN_MAX = 70;
/** Ids of gingerbread men as throw targets: negative, unlike players. */
export const MOB_ID_BASE = -1;

/** What everyone sees of one gingerbread man (sent in group games). */
export interface MobState {
  id: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Horizontal speed, for the walking animation. */
  speed: number;
  alive: boolean;
  /** Holding a player right now. */
  holding: boolean;
  hits: number;
}

/** A player as the gingerbread men see them. */
export interface MobPlayer {
  id: number;
  x: number;
  y: number;
  z: number;
  /** In a car (REQ-096): its direction and speed; x, y, z are the car's. */
  car?: { id: number; yaw: number; speed: number };
}

export type MobEvent =
  | { kind: 'hold'; mob: number; player: number; seconds: number }
  /** `by`: the player whose car broke it (REQ-096). */
  | { kind: 'broken'; mob: number; x: number; y: number; z: number; by?: number };

interface Mob {
  id: number;
  body: PlayerState;
  yaw: number;
  speed: number;
  alive: boolean;
  hits: number;
  /** Seconds left of holding a player. */
  holding: number;
  /** Seconds until it comes back after being broken. */
  respawn: number;
  /** Players it leaves alone until the given horde time. */
  leaveAlone: Map<number, number>;
  /** Seconds of being stuck while walking, and a detour to try. */
  stuck: number;
  detour: number;
}

/** Random numbers in [0, 1). */
export type Random = () => number;

export class Horde {
  private mobs: Mob[] = [];
  /** Players held until the given horde time: they are not chased. */
  private held = new Map<number, number>();
  private time = 0;

  constructor(
    private readonly world: VoxelWorld,
    /** Where the school yard is (the start point) and its ground height. */
    private readonly home: { x: number; y: number; z: number },
    private readonly random: Random = Math.random,
    count = GINGERBREAD_COUNT,
  ) {
    for (let i = 0; i < count; i++) {
      this.mobs.push({
        id: MOB_ID_BASE - i,
        body: createPlayer(home.x, home.y, home.z),
        yaw: 0,
        speed: 0,
        alive: false,
        hits: 0,
        holding: 0,
        // The first ones appear right away, one after the other.
        respawn: i * 0.2,
        leaveAlone: new Map(),
        stuck: 0,
        detour: 0,
      });
    }
  }

  /** Throw targets: the living ones. */
  targets(): MobPlayer[] {
    return this.mobs.filter((m) => m.alive).map((m) => ({ id: m.id, x: m.body.x, y: m.body.y, z: m.body.z }));
  }

  states(): MobState[] {
    return this.mobs.map((m) => ({
      id: m.id,
      x: m.body.x,
      y: m.body.y,
      z: m.body.z,
      yaw: m.yaw,
      speed: m.speed,
      alive: m.alive,
      holding: m.holding > 0,
      hits: m.hits,
    }));
  }

  /** Take over states, e.g. when another player becomes the host. */
  load(states: readonly MobState[]): void {
    for (const s of states) {
      const m = this.mobs.find((q) => q.id === s.id);
      if (!m) continue;
      m.body = { ...createPlayer(s.x, s.y, s.z), onGround: true };
      m.yaw = s.yaw;
      m.alive = s.alive;
      m.hits = s.hits;
      m.holding = 0;
      m.respawn = s.alive ? 0 : RESPAWN_SECONDS;
    }
  }

  /**
   * A throw hit gingerbread man `id`; returns whether it broke. A tank
   * shot breaks it at once (`smash`, REQ-101).
   */
  hit(id: number, smash = false): MobEvent | null {
    const m = this.mobs.find((q) => q.id === id && q.alive);
    if (!m) return null;
    m.hits += smash ? HITS_TO_BREAK : 1;
    if (m.hits < HITS_TO_BREAK) return null;
    return this.crumble(m);
  }

  private crumble(m: Mob): Extract<MobEvent, { kind: 'broken' }> {
    m.alive = false;
    m.respawn = RESPAWN_SECONDS;
    m.holding = 0;
    return { kind: 'broken', mob: m.id, x: m.body.x, y: m.body.y, z: m.body.z };
  }

  /** Advance by `dt` seconds with the players in the game. */
  step(dt: number, players: readonly MobPlayer[]): MobEvent[] {
    this.time += dt;
    for (const [id, until] of this.held) if (until <= this.time) this.held.delete(id);
    const events: MobEvent[] = [];
    for (const m of this.mobs) {
      if (!m.alive) {
        m.respawn -= dt;
        if (m.respawn <= 0) this.spawn(m);
        continue;
      }
      // Run over by a fast car (REQ-096), also while holding someone.
      const over = players.find((p) => p.car && isFast(p) && carOverlapsPoint({ x: p.x, y: p.y, z: p.z, id: p.car.id, yaw: p.car.yaw }, m.body, BODY_RADIUS));
      if (over) {
        events.push({ ...this.crumble(m), by: over.id });
        continue;
      }
      if (m.holding > 0) {
        m.holding -= dt;
        m.speed = 0;
        m.body = stepPlayer(this.world, m.body, { vx: 0, vz: 0, jump: false }, dt);
        continue;
      }
      const target = this.choose(m, players);
      let goal: { x: number; z: number } | null = target;
      if (!goal && Math.hypot(m.body.x - this.home.x, m.body.z - this.home.z) > SPAWN_MAX) goal = this.home;
      if (target && inReach(m.body, target) && Math.abs(target.y - m.body.y) < PLAYER_HEIGHT) {
        m.holding = HOLD_SECONDS;
        m.speed = 0;
        m.leaveAlone.set(target.id, this.time + HOLD_SECONDS + LEAVE_ALONE_SECONDS);
        this.held.set(target.id, this.time + HOLD_SECONDS);
        m.yaw = Math.atan2(target.x - m.body.x, target.z - m.body.z);
        events.push({ kind: 'hold', mob: m.id, player: target.id, seconds: HOLD_SECONDS });
        continue;
      }
      this.walk(m, goal, dt);
    }
    return events;
  }

  /** The nearest player in sight that is neither held nor left alone. */
  private choose(m: Mob, players: readonly MobPlayer[]): MobPlayer | null {
    let best: MobPlayer | null = null;
    let bestD = SIGHT;
    for (const p of players) {
      if (this.held.has(p.id) || (m.leaveAlone.get(p.id) ?? 0) > this.time) continue;
      const d = Math.hypot(p.x - m.body.x, p.z - m.body.z);
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best;
  }

  private walk(m: Mob, goal: { x: number; z: number } | null, dt: number): void {
    if (!goal) {
      m.speed = 0;
      m.body = stepPlayer(this.world, m.body, { vx: 0, vz: 0, jump: false }, dt);
      return;
    }
    let dir = Math.atan2(goal.x - m.body.x, goal.z - m.body.z);
    // Stuck at a wall: walk sideways for a moment.
    if (m.detour > 0) {
      m.detour -= dt;
      dir += Math.PI / 2;
    }
    const vx = Math.sin(dir) * GINGERBREAD_SPEED;
    const vz = Math.cos(dir) * GINGERBREAD_SPEED;
    const before = m.body;
    // Jump when the way is blocked, like a player would.
    const blocked = m.stuck > 0.25;
    m.body = stepPlayer(this.world, m.body, { vx, vz, jump: blocked }, dt);
    const moved = Math.hypot(m.body.x - before.x, m.body.z - before.z);
    m.speed = dt > 0 ? moved / dt : 0;
    m.yaw = dir;
    if (moved < GINGERBREAD_SPEED * dt * 0.3) m.stuck += dt;
    else m.stuck = Math.max(0, m.stuck - dt);
    if (m.stuck > 1.5) {
      m.stuck = 0;
      m.detour = 0.6 + this.random();
    }
  }

  /** Back at the school yard, on open ground near the start point. */
  private spawn(m: Mob): void {
    for (let tries = 0; tries < 12; tries++) {
      const a = this.random() * Math.PI * 2;
      const r = SPAWN_MIN + this.random() * (SPAWN_MAX - SPAWN_MIN);
      const x = this.home.x + Math.sin(a) * r;
      const z = this.home.z + Math.cos(a) * r;
      const y = groundAt(this.world, x, z, this.home.y);
      if (y === null) continue;
      m.body = createPlayer(x, y, z);
      m.alive = true;
      m.hits = 0;
      m.holding = 0;
      m.stuck = 0;
      m.detour = 0;
      m.leaveAlone.clear();
      return;
    }
    // No free spot (area not loaded yet): try again soon.
    m.respawn = 1;
  }
}

/** Room a gingerbread man takes up, studs from its middle. */
const BODY_RADIUS = 0.9;

function isFast(p: MobPlayer): boolean {
  return p.car !== undefined && Math.abs(p.car.speed) >= FAST_CAR;
}

/** Close enough to grab a player; nobody is pulled out of a fast car. */
function inReach(from: { x: number; z: number }, p: MobPlayer): boolean {
  if (!p.car) return Math.hypot(p.x - from.x, p.z - from.z) <= REACH;
  return !isFast(p) && distanceToCar({ id: p.car.id, x: p.x, z: p.z, yaw: p.car.yaw }, from.x, from.z) <= CAR_REACH;
}

/**
 * Open ground near the given height at a point: the first walkable floor
 * within two bricks of `nearY` with room for a figure above; null on
 * roofs, inside buildings or where nothing is loaded.
 */
export function groundAt(world: VoxelWorld, x: number, z: number, nearY: number): number | null {
  const cx = Math.floor(x);
  const cz = Math.floor(z);
  const mid = Math.round(nearY / PLATE_HEIGHT);
  const room = Math.ceil(PLAYER_HEIGHT / PLATE_HEIGHT);
  for (let d = 0; d <= 6; d++) {
    for (const y of d === 0 ? [mid] : [mid + d, mid - d]) {
      if (y <= 0 || !isSolid(getBlock(world, cx, y - 1, cz))) continue;
      let free = true;
      // Open sky above too: not under a roof or in a building.
      for (let k = 0; k < room + 40 && y + k < world.height && free; k++) {
        if (isSolid(getBlock(world, cx, y + k, cz))) free = false;
      }
      if (free) return y * PLATE_HEIGHT;
    }
  }
  return null;
}
