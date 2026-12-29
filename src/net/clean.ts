/**
 * Checks on what players send (REQ-103): the server passes on and keeps
 * only well-formed values with the known fields, so a broken or modified
 * game cannot disturb the others. Each function returns a fresh object,
 * or null when the value is none.
 */

import type { CarPlace } from '../cars.ts';
import type { MobState } from '../gingerbread.ts';
import type { Piece } from '../map/pieces.ts';
import { SLOPE_PIECES, type SlopeDir } from '../map/slopes.ts';
import { type Edit, type Pose, type Throw, WRECKED } from './protocol.ts';

/** Farther out than any map reaches, studs or plates. */
const MAX_COORDINATE = 100_000;
/** Far above any throw or tank shot, studs per second. */
const MAX_SPEED = 1000;
/** Longest side and height of a piece: eight studs, a Duplo brick. */
const MAX_PIECE_SIDE = 8;
const MAX_PIECE_HEIGHT = 6;
/** Block ids are one byte; 0 is air. */
const MAX_BLOCK_ID = 255;
/** Most gingerbread men passed on (REQ-087). */
const MAX_MOBS = 16;

/** A value from a client before it is checked. */
type Raw<T> = { [K in keyof T]?: unknown } | null | undefined;

export function clamp(v: number, lo: number, hi: number): number {
  return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;
}

function within(v: unknown, limit: number): v is number {
  return typeof v === 'number' && Math.abs(v) <= limit;
}

function wholeBetween(v: unknown, lo: number, hi: number): v is number {
  return Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
}

function isCell(v: unknown): v is number {
  return wholeBetween(v, -MAX_COORDINATE, MAX_COORDINATE);
}

export function cleanEdit(raw: unknown): Edit | null {
  const e = raw as Raw<{ op: string; piece: Piece; x: number; y: number; z: number }>;
  if (e?.op === 'place') {
    const piece = cleanPiece(e.piece);
    return piece && { op: 'place', piece };
  }
  if (e?.op !== 'break' && e?.op !== 'fell' && e?.op !== 'blast') return null;
  const { op, x, y, z } = e;
  return isCell(x) && isCell(y) && isCell(z) ? { op, x, y, z } : null;
}

function cleanPiece(raw: unknown): Piece | null {
  const p = raw as Raw<Piece>;
  if (!p) return null;
  const { id, x, y, z, w, h, d } = p;
  if (!isCell(x) || !isCell(y) || !isCell(z) || !wholeBetween(id, 1, MAX_BLOCK_ID)) return null;
  if (!wholeBetween(w, 1, MAX_PIECE_SIDE) || !wholeBetween(d, 1, MAX_PIECE_SIDE)) return null;
  if (!wholeBetween(h, 1, MAX_PIECE_HEIGHT)) return null;
  const piece: Piece = { id, x, y, z, w, h, d };
  if (p.duplo === true) piece.duplo = true;
  if (p.slope !== undefined) {
    const slope = cleanSlope(p.slope);
    if (!slope) return null;
    piece.slope = slope;
  }
  return piece;
}

function cleanSlope(raw: unknown): NonNullable<Piece['slope']> | null {
  const s = raw as Raw<NonNullable<Piece['slope']>>;
  const type = Object.values(SLOPE_PIECES).find((t) => t.kind === s?.kind);
  if (!type || !wholeBetween(s?.dir, 0, 3)) return null;
  return { dir: s.dir as SlopeDir, kind: type.kind };
}

export function cleanPose(raw: unknown): Pose | null {
  const p = raw as Raw<Pose>;
  if (!p) return null;
  const { x, y, z, yaw, speed, car, damage } = p;
  if (![x, y, z, yaw].every((v) => within(v, MAX_COORDINATE)) || !within(speed, MAX_SPEED)) return null;
  const pose = { x, y, z, yaw, speed, air: p.air === true } as Pose;
  if (wholeBetween(car, 0, Number.MAX_SAFE_INTEGER)) pose.car = car;
  if (typeof damage === 'number') pose.damage = clamp(damage, 0, WRECKED);
  if (p.spray === true) pose.spray = true;
  if (p.horn === true) pose.horn = true;
  return pose;
}

export function cleanThrow(raw: unknown): Throw | null {
  const t = raw as Raw<Throw>;
  if (t?.kind !== 'summer' && t?.kind !== 'winter' && t?.kind !== 'shell') return null;
  const { kind, x, y, z, vx, vy, vz } = t;
  if (![x, y, z].every((v) => within(v, MAX_COORDINATE)) || ![vx, vy, vz].every((v) => within(v, MAX_SPEED))) return null;
  return { kind, x, y, z, vx, vy, vz } as Throw;
}

/** A parked car with numbers only (REQ-095). */
export function cleanCar(raw: unknown): CarPlace | null {
  const c = raw as Raw<CarPlace>;
  if (!c || !wholeBetween(c.id, 0, Number.MAX_SAFE_INTEGER)) return null;
  const { id, x, y, z, yaw } = c;
  if (![x, y, z, yaw].every((v) => within(v, MAX_COORDINATE))) return null;
  return { id, x, y, z, yaw, driver: null, damage: clamp(Number(c.damage), 0, WRECKED) } as CarPlace;
}

/** The host's gingerbread men (REQ-087); their ids count down from -1. */
export function cleanMobs(raw: unknown): MobState[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_MOBS).filter((m) => wholeBetween(m?.id, -MAX_MOBS, -1)).map(cleanMob);
}

function cleanMob(m: MobState): MobState {
  const n = (v: unknown): number => (within(v, MAX_COORDINATE) ? v : 0);
  return {
    id: m.id,
    x: n(m.x),
    y: n(m.y),
    z: n(m.z),
    yaw: n(m.yaw),
    speed: n(m.speed),
    alive: m.alive === true,
    holding: m.holding === true,
    hits: n(m.hits),
  };
}
