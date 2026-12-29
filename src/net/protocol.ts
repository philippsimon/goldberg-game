/**
 * Messages between the game and the multiplayer test server (REQ-058 to
 * REQ-065): plain JSON over WebSocket. No message carries free text:
 * names are generated, there is no chat (REQ-059).
 */

import type { CarPlace } from '../cars.ts';
import type { MobState } from '../gingerbread.ts';
import type { Piece } from '../map/pieces.ts';
import type { Season } from '../season.ts';

export const DEFAULT_SERVER = 'ws://localhost:8787';
/**
 * Version of the messages (REQ-092): raised whenever the server must
 * change too, so the game can tell when a hosted server is older.
 * 2: gingerbread men (REQ-087) and points (REQ-091).
 * 3: cars and what they can do (REQ-095, REQ-101).
 */
export const PROTOCOL = 3;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;
export const MIN_MINUTES = 5;
export const MAX_MINUTES = 10;
/**
 * How long (ms) a player whose connection dropped keeps their place, so
 * the game can reconnect, e.g. after sharing the link in another app
 * (REQ-086).
 */
export const RESUME_GRACE_MS = 120_000;

export type { Season } from '../season.ts';

/** Teddy fur colours, one per player slot. */
export const TEDDY_COLORS: ReadonlyArray<readonly [number, number, number]> = [
  [150, 100, 60],
  [200, 160, 90],
  [110, 110, 120],
  [190, 120, 140],
  [120, 150, 190],
  [140, 170, 110],
  [210, 210, 200],
  [90, 70, 60],
];

/** Generated player names (German / English), no free text (REQ-059). */
export const COLOR_NAMES: readonly string[] = [
  'Braun / brown',
  'Honig / honey',
  'Grau / grey',
  'Rosa / pink',
  'Blau / blue',
  'Grün / green',
  'Weiß / white',
  'Dunkel / dark',
];

export interface PlayerInfo {
  id: number;
  /** Colour slot: name and fur colour. */
  slot: number;
  /** Points of the round (REQ-091). */
  points: number;
  host: boolean;
}

/** A change to the world in a round (REQ-060). */
export type Edit =
  | { op: 'place'; piece: Piece }
  | { op: 'break'; x: number; y: number; z: number }
  /** A car knocked down the tree with a trunk at this cell (REQ-097). */
  | { op: 'fell'; x: number; y: number; z: number }
  /** A tank shot made a hole around this cell (REQ-101). */
  | { op: 'blast'; x: number; y: number; z: number };

export interface Pose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Horizontal speed and whether in the air, for the animation. */
  speed: number;
  air: boolean;
  /** The car the player drives (REQ-095); the pose is then the car's. */
  car?: number;
  /** That car's damage (REQ-097). */
  damage?: number;
  /** The fire engine sprays water (REQ-101). */
  spray?: boolean;
  /** The horn, siren or animal voice sounds (REQ-106). */
  horn?: boolean;
}

export interface Throw {
  /** 'shell': a tank shot (REQ-101). */
  kind: Season | 'shell';
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

export type ClientMessage =
  /** `version`: the app version (REQ-074); everyone in a game has the same. */
  | { t: 'create'; maxPlayers: number; minutes: number; season: Season; version?: string }
  | { t: 'join'; code: string; version?: string }
  /** Back into a game after a dropped connection (REQ-086). */
  | { t: 'resume'; code: string; token: string }
  | { t: 'start' }
  | { t: 'pos'; pose: Pose }
  | { t: 'edit'; edit: Edit }
  | { t: 'throw'; throw: Throw }
  | { t: 'hit'; target: number }
  /** Gingerbread men (REQ-087): the host runs them and sends their states. */
  | { t: 'mobs'; mobs: MobState[] }
  /** An own throw hit gingerbread man `mob`: a point; the host counts the damage. */
  | { t: 'mobhit'; mob: number; /** Broken at once by a tank shot (REQ-101). */ smash?: boolean }
  /** The host: player `by` broke a gingerbread man (bonus point, REQ-091). */
  | { t: 'mobbroken'; by: number }
  /** The host: a gingerbread man holds player `target` (minus points, REQ-091). */
  | { t: 'hold'; target: number; seconds: number }
  /** Get into a parked car (REQ-095); the answer is a `car` message. */
  | { t: 'enter'; car: CarPlace }
  /** Got out; the car stays at this place, or is broken (REQ-097). */
  | { t: 'exit'; car: CarPlace }
  /** An own tank shot broke this parked car (REQ-101). */
  | { t: 'wreck'; car: number }
  | { t: 'leave' };

export type JoinError = 'unknown' | 'full' | 'started' | 'invalid' | 'version' | 'busy';

export type ServerMessage =
  | {
      t: 'joined';
      code: string;
      you: number;
      maxPlayers: number;
      minutes: number;
      season: Season;
      /** Snow amount of the round (REQ-071), the same for everyone. */
      snow: number;
      players: PlayerInfo[];
      edits: Edit[];
      /** Cars driven so far and where they are (REQ-095). */
      cars?: CarPlace[];
      /** Milliseconds left when the round is running. */
      remaining: number | null;
      /** Secret for `resume` (REQ-086); only this player gets it. */
      token: string;
      /** The server's PROTOCOL (REQ-092); missing on servers before 2. */
      protocol?: number;
    }
  | { t: 'error'; reason: JoinError | 'not-host' | 'too-few' | 'gone' }
  | { t: 'players'; players: PlayerInfo[] }
  | { t: 'started'; remaining: number }
  | { t: 'pos'; id: number; pose: Pose }
  | { t: 'edit'; id: number; edit: Edit }
  | { t: 'throw'; id: number; throw: Throw }
  | { t: 'hit'; by: number; target: number; points: number }
  | { t: 'ended'; ranking: Array<{ id: number; slot: number; points: number }> }
  /** A player's points changed (REQ-091). */
  | { t: 'score'; id: number; points: number }
  | { t: 'left'; id: number }
  | { t: 'mobs'; mobs: MobState[] }
  | { t: 'mobhit'; mob: number; by: number; smash?: boolean }
  | { t: 'hold'; seconds: number }
  /** A car's place and driver changed (REQ-095). */
  | { t: 'car'; car: CarPlace };

/** A random six-digit code not in use (REQ-059). */
export function newCode(taken: (code: string) => boolean, random: () => number = Math.random): string {
  for (;;) {
    const code = String(Math.floor(random() * 1_000_000)).padStart(6, '0');
    if (!taken(code)) return code;
  }
}

/** Whether a typed code has the right form. */
export function validCode(code: string): boolean {
  return /^\d{6}$/.test(code);
}

/**
 * Points (REQ-091): a hit on a player (2, owner 2026-12-14) or a
 * gingerbread man (1), a bonus for breaking one, and a loss for being
 * held by one.
 */
export const POINTS = { player: 2, hit: 1, broken: 1, held: -2 } as const;

/** Damage at which a car falls apart (REQ-097). */
export const WRECKED = 100;

/** Players sorted for the ranking: most points first (REQ-065, REQ-091). */
export function ranking(players: readonly PlayerInfo[]): Array<{ id: number; slot: number; points: number }> {
  return [...players]
    .sort((a, b) => b.points - a.points || a.slot - b.slot)
    .map((p) => ({ id: p.id, slot: p.slot, points: p.points }));
}
