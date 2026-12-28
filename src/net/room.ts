/**
 * Group games on the test server (REQ-059, REQ-060, REQ-065): players,
 * the round's edits, hits and the round timer, in memory only.
 * Pure logic: the server passes messages in and gets messages out.
 */

import type { CarPlace } from '../cars.ts';
import type { MobState } from '../gingerbread.ts';
import { clampSnow, SNOW_SHARE } from '../map/snow.ts';
import {
  type ClientMessage,
  type Edit,
  MAX_MINUTES,
  MAX_PLAYERS,
  MIN_MINUTES,
  MIN_PLAYERS,
  newCode,
  type PlayerInfo,
  type Pose,
  POINTS,
  PROTOCOL,
  ranking,
  RESUME_GRACE_MS,
  type Season,
  type ServerMessage,
  validCode,
  WRECKED,
} from './protocol.ts';

/** Where an outgoing message goes. */
export interface Outgoing {
  to: number;
  msg: ServerMessage;
}

interface Game {
  code: string;
  maxPlayers: number;
  minutes: number;
  season: Season;
  snow: number;
  /** App version of the creator (REQ-074); joining needs the same. */
  version: string;
  players: PlayerInfo[];
  edits: Edit[];
  /** Cars someone has driven this round (REQ-095); the others are parked. */
  cars: Map<number, CarPlace>;
  /** Round end time (ms) once started. */
  endsAt: number | null;
  /** Resume secret of each player (REQ-086). */
  tokens: Map<number, string>;
  /** Players whose connection dropped, and since when (REQ-086). */
  away: Map<number, number>;
}

/** Most edits kept per round, so a game cannot grow without bound. */
const MAX_EDITS = 20000;

export class Rooms {
  private games = new Map<string, Game>();
  /** Which game each connected client is in. */
  private gameOf = new Map<number, Game>();

  constructor(
    private now: () => number = Date.now,
    private random: () => number = Math.random,
    /** Snow amount for new games (REQ-071), e.g. from the weather later. */
    private snow: () => number = () => SNOW_SHARE,
    /** Unguessable resume secrets (REQ-086). */
    private token: () => string = () => globalThis.crypto.randomUUID(),
  ) {}

  get gameCount(): number {
    return this.games.size;
  }

  /** Handle one message from a client; returns what to send to whom. */
  handle(client: number, msg: ClientMessage): Outgoing[] {
    const game = this.gameOf.get(client);
    switch (msg.t) {
      case 'create': {
        if (game) return [];
        const maxPlayers = clamp(Math.round(msg.maxPlayers), MIN_PLAYERS, MAX_PLAYERS);
        const minutes = clamp(Math.round(msg.minutes), MIN_MINUTES, MAX_MINUTES);
        const season: Season = msg.season === 'winter' ? 'winter' : 'summer';
        const code = newCode((c) => this.games.has(c), this.random);
        const snow = clampSnow(this.snow());
        const version = typeof msg.version === 'string' ? msg.version.slice(0, 32) : '';
        const g: Game = {
          code,
          maxPlayers,
          minutes,
          season,
          snow,
          version,
          players: [],
          edits: [],
          cars: new Map(),
          endsAt: null,
          tokens: new Map(),
          away: new Map(),
        };
        this.games.set(code, g);
        return this.add(g, client, true);
      }
      case 'join': {
        if (game) return [];
        if (!validCode(msg.code)) return [{ to: client, msg: { t: 'error', reason: 'invalid' } }];
        const g = this.games.get(msg.code);
        if (!g) return [{ to: client, msg: { t: 'error', reason: 'unknown' } }];
        if ((msg.version ?? '') !== g.version) return [{ to: client, msg: { t: 'error', reason: 'version' } }];
        if (g.endsAt !== null) return [{ to: client, msg: { t: 'error', reason: 'started' } }];
        if (g.players.length >= g.maxPlayers) return [{ to: client, msg: { t: 'error', reason: 'full' } }];
        return this.add(g, client, false);
      }
      case 'resume': {
        if (game) return [];
        const g = typeof msg.code === 'string' ? this.games.get(msg.code) : undefined;
        const old = g && [...g.tokens].find(([, token]) => token === msg.token)?.[0];
        if (!g || old === undefined) return [{ to: client, msg: { t: 'error', reason: 'gone' } }];
        return this.resume(g, old, client);
      }
      case 'start': {
        if (!game || game.endsAt !== null) return [];
        const me = game.players.find((p) => p.id === client);
        if (!me?.host) return [{ to: client, msg: { t: 'error', reason: 'not-host' } }];
        if (game.players.length < MIN_PLAYERS) return [{ to: client, msg: { t: 'error', reason: 'too-few' } }];
        const remaining = game.minutes * 60_000;
        game.endsAt = this.now() + remaining;
        for (const p of game.players) p.points = 0;
        return this.all(game, { t: 'started', remaining });
      }
      case 'pos':
        if (game) this.drove(game, client, msg.pose);
        return game ? this.others(game, client, { t: 'pos', id: client, pose: msg.pose }) : [];
      case 'edit': {
        if (!game || game.edits.length >= MAX_EDITS) return [];
        game.edits.push(msg.edit);
        return this.others(game, client, { t: 'edit', id: client, edit: msg.edit });
      }
      case 'throw':
        return game ? this.others(game, client, { t: 'throw', id: client, throw: msg.throw }) : [];
      case 'hit': {
        // Counted only in a running round; there are no lives, everyone
        // plays until the time is up (REQ-062).
        if (!game || game.endsAt === null || msg.target === client) return [];
        const by = game.players.find((p) => p.id === client);
        const target = game.players.find((p) => p.id === msg.target);
        if (!by || !target) return [];
        by.points += POINTS.player;
        return this.all(game, { t: 'hit', by: client, target: target.id, points: by.points });
      }
      // Gingerbread men (REQ-087): the host runs them during a round; the
      // server passes on numbers only.
      case 'mobs': {
        if (!game || game.endsAt === null || !this.isHost(game, client) || !Array.isArray(msg.mobs)) return [];
        const mobs = msg.mobs.slice(0, MAX_MOBS).map(cleanMob);
        return this.others(game, client, { t: 'mobs', mobs });
      }
      case 'mobhit': {
        // A point for the thrower (REQ-091); the host counts the damage.
        if (!game || game.endsAt === null || !Number.isInteger(msg.mob) || msg.mob >= 0) return [];
        const out = this.score(game, client, POINTS.hit);
        const host = game.players.find((p) => p.host);
        if (host && host.id !== client) out.push({ to: host.id, msg: { t: 'mobhit', mob: msg.mob, by: client, ...(msg.smash === true ? { smash: true } : {}) } });
        return out;
      }
      case 'mobbroken': {
        if (!game || game.endsAt === null || !this.isHost(game, client)) return [];
        return this.score(game, msg.by, POINTS.broken);
      }
      case 'hold': {
        if (!game || game.endsAt === null || !this.isHost(game, client)) return [];
        if (!game.players.some((p) => p.id === msg.target)) return [];
        const seconds = clamp(Number(msg.seconds), 0, MAX_HOLD);
        const out = this.score(game, msg.target, POINTS.held);
        // The host holds itself without a message.
        if (msg.target !== client) out.push({ to: msg.target, msg: { t: 'hold', seconds } });
        return out;
      }
      // Cars (REQ-095): the server decides who gets in, so two players
      // cannot take the same car.
      case 'enter': {
        const car = cleanCar(msg.car);
        if (!game || game.endsAt === null || !car) return [];
        const known = game.cars.get(car.id);
        // Taken, or already driving another one: tell only the asker.
        if (known && known.driver !== null) return [{ to: client, msg: { t: 'car', car: known } }];
        if ([...game.cars.values()].some((c) => c.driver === client)) return [];
        if (!known && game.cars.size >= MAX_CARS) return [];
        // Tank shots damage parked cars in every game (REQ-101).
        const taken = { ...(known ?? car), damage: Math.max(known?.damage ?? 0, Math.min(car.damage, WRECKED - 1)), driver: client };
        game.cars.set(car.id, taken);
        return this.all(game, { t: 'car', car: taken });
      }
      case 'exit': {
        const car = cleanCar(msg.car);
        if (!game || !car || game.cars.get(car.id)?.driver !== client) return [];
        // A broken car is forgotten: its replacement is parked anew by
        // every game (REQ-097).
        if (car.damage >= WRECKED) game.cars.delete(car.id);
        else game.cars.set(car.id, car);
        return this.all(game, { t: 'car', car });
      }
      case 'wreck': {
        // Its replacement is parked anew by every game, as after a crash.
        if (game?.cars.get(msg.car)?.driver === null) game.cars.delete(msg.car);
        return [];
      }
      case 'leave': {
        if (!game) return [];
        this.gameOf.delete(client);
        return this.remove(game, client);
      }
    }
    return [];
  }

  /**
   * A connection dropped: the player keeps their place for
   * RESUME_GRACE_MS so the game can reconnect (REQ-086).
   */
  disconnect(client: number): Outgoing[] {
    const game = this.gameOf.get(client);
    if (!game) return [];
    this.gameOf.delete(client);
    game.away.set(client, this.now());
    return this.release(game, client);
  }

  /** Back in after a dropped connection, under the new connection id. */
  private resume(g: Game, old: number, client: number): Outgoing[] {
    // The old connection may not have been noticed as closed yet.
    this.gameOf.delete(old);
    g.away.delete(old);
    const released = this.release(g, old);
    const player = g.players.find((p) => p.id === old)!;
    player.id = client;
    const token = g.tokens.get(old)!;
    g.tokens.delete(old);
    g.tokens.set(client, token);
    this.gameOf.set(client, g);
    return [
      { to: client, msg: this.joinedMessage(g, client) },
      ...this.others(g, client, { t: 'left', id: old }),
      ...this.others(g, client, { t: 'players', players: g.players }),
      ...released,
    ];
  }

  /** The player's car stays where it is, for others to take (REQ-095). */
  private release(g: Game, client: number): Outgoing[] {
    const out: Outgoing[] = [];
    for (const car of g.cars.values()) {
      if (car.driver !== client) continue;
      const parked = { ...car, driver: null };
      g.cars.set(car.id, parked);
      out.push(...this.others(g, client, { t: 'car', car: parked }));
    }
    return out;
  }

  /** Remember where a driven car is, in case its driver drops out. */
  private drove(g: Game, client: number, pose: Pose): void {
    const car = typeof pose?.car === 'number' ? g.cars.get(pose.car) : undefined;
    if (!car || car.driver !== client) return;
    const place = cleanCar({ ...car, x: pose.x, y: pose.y, z: pose.z, yaw: pose.yaw, damage: pose.damage ?? car.damage });
    if (place) g.cars.set(car.id, { ...place, driver: client });
  }

  /** A player leaves the game for good. */
  private remove(game: Game, client: number): Outgoing[] {
    const released = this.release(game, client);
    game.tokens.delete(client);
    game.away.delete(client);
    const wasHost = game.players.find((p) => p.id === client)?.host ?? false;
    game.players = game.players.filter((p) => p.id !== client);
    if (game.players.length === 0) {
      this.games.delete(game.code);
      return [];
    }
    // Someone else becomes the creator so the game can still start.
    if (wasHost) game.players[0]!.host = true;
    return [
      ...released,
      ...this.all(game, { t: 'left', id: client }),
      ...this.all(game, { t: 'players', players: game.players }),
    ];
  }

  /** End rounds whose time is up (REQ-065); call about once a second. */
  tick(): Outgoing[] {
    const out: Outgoing[] = [];
    for (const game of [...this.games.values()]) {
      // Players who did not come back in time leave (REQ-086).
      for (const [id, since] of [...game.away]) {
        if (this.now() - since >= RESUME_GRACE_MS) out.push(...this.remove(game, id));
      }
      if (!this.games.has(game.code)) continue;
      if (game.endsAt === null || this.now() < game.endsAt) continue;
      out.push(...this.all(game, { t: 'ended', ranking: ranking(game.players) }));
      // The round is over: its bricks and players are forgotten.
      for (const p of game.players) this.gameOf.delete(p.id);
      this.games.delete(game.code);
    }
    return out;
  }

  private add(g: Game, client: number, host: boolean): Outgoing[] {
    const used = new Set(g.players.map((p) => p.slot));
    let slot = 0;
    while (used.has(slot)) slot++;
    g.players.push({ id: client, slot, points: 0, host });
    g.tokens.set(client, this.token());
    this.gameOf.set(client, g);
    return [
      { to: client, msg: this.joinedMessage(g, client) },
      ...this.others(g, client, { t: 'players', players: g.players }),
    ];
  }

  private joinedMessage(g: Game, client: number): ServerMessage {
    return {
      t: 'joined',
      code: g.code,
      you: client,
      maxPlayers: g.maxPlayers,
      minutes: g.minutes,
      season: g.season,
      snow: g.snow,
      players: g.players,
      edits: g.edits,
      cars: [...g.cars.values()],
      remaining: g.endsAt === null ? null : Math.max(0, g.endsAt - this.now()),
      token: g.tokens.get(client) ?? '',
      protocol: PROTOCOL,
    };
  }

  /** Add points to a player of the game and tell everyone (REQ-091). */
  private score(g: Game, id: unknown, delta: number): Outgoing[] {
    const p = g.players.find((q) => q.id === id);
    if (!p) return [];
    // Never below zero (owner, 2026-12-14).
    p.points = Math.max(0, p.points + delta);
    return this.all(g, { t: 'score', id: p.id, points: p.points });
  }

  private isHost(g: Game, client: number): boolean {
    return g.players.some((p) => p.id === client && p.host);
  }

  private all(g: Game, msg: ServerMessage): Outgoing[] {
    return g.players.map((p) => ({ to: p.id, msg }));
  }

  private others(g: Game, client: number, msg: ServerMessage): Outgoing[] {
    return g.players.filter((p) => p.id !== client).map((p) => ({ to: p.id, msg }));
  }
}

/** Most cars moved in one round (REQ-095). */
const MAX_CARS = 1000;

/** A parked car with numbers only, or null when it is none (REQ-095). */
function cleanCar(c: CarPlace): CarPlace | null {
  if (!Number.isInteger(c?.id) || c.id < 0) return null;
  if (![c.x, c.y, c.z, c.yaw].every((v) => typeof v === 'number' && Number.isFinite(v))) return null;
  return { id: c.id, x: c.x, y: c.y, z: c.z, yaw: c.yaw, driver: null, damage: clamp(Number(c.damage), 0, WRECKED) };
}

/** Most gingerbread men passed on, and the longest hold (REQ-087). */
const MAX_MOBS = 16;
const MAX_HOLD = 10;

/** A gingerbread man's state with numbers and flags only. */
function cleanMob(m: MobState): MobState {
  const n = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  return {
    id: n(m?.id),
    x: n(m?.x),
    y: n(m?.y),
    z: n(m?.z),
    yaw: n(m?.yaw),
    speed: n(m?.speed),
    alive: m?.alive === true,
    holding: m?.holding === true,
    hits: n(m?.hits),
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;
}
