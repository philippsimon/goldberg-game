/**
 * Group games on the test server (REQ-059, REQ-060, REQ-065): players,
 * the round's edits, lives, hits and the round timer, in memory only.
 * Pure logic: the server passes messages in and gets messages out.
 */

import {
  type ClientMessage,
  type Edit,
  LIVES,
  MAX_MINUTES,
  SOAKED_SECONDS,
  MAX_PLAYERS,
  MIN_MINUTES,
  MIN_PLAYERS,
  newCode,
  type PlayerInfo,
  ranking,
  type Season,
  type ServerMessage,
  validCode,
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
  players: PlayerInfo[];
  edits: Edit[];
  /** Round end time (ms) once started. */
  endsAt: number | null;
  /** Soaked players and when they come back (ms). */
  soaked: Map<number, number>;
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
        const g: Game = { code, maxPlayers, minutes, season, players: [], edits: [], endsAt: null, soaked: new Map() };
        this.games.set(code, g);
        return this.add(g, client, true);
      }
      case 'join': {
        if (game) return [];
        if (!validCode(msg.code)) return [{ to: client, msg: { t: 'error', reason: 'invalid' } }];
        const g = this.games.get(msg.code);
        if (!g) return [{ to: client, msg: { t: 'error', reason: 'unknown' } }];
        if (g.endsAt !== null) return [{ to: client, msg: { t: 'error', reason: 'started' } }];
        if (g.players.length >= g.maxPlayers) return [{ to: client, msg: { t: 'error', reason: 'full' } }];
        return this.add(g, client, false);
      }
      case 'start': {
        if (!game || game.endsAt !== null) return [];
        const me = game.players.find((p) => p.id === client);
        if (!me?.host) return [{ to: client, msg: { t: 'error', reason: 'not-host' } }];
        if (game.players.length < MIN_PLAYERS) return [{ to: client, msg: { t: 'error', reason: 'too-few' } }];
        const remaining = game.minutes * 60_000;
        game.endsAt = this.now() + remaining;
        for (const p of game.players) {
          p.lives = LIVES;
          p.hits = 0;
        }
        return this.all(game, { t: 'started', remaining });
      }
      case 'pos':
        return game ? this.others(game, client, { t: 'pos', id: client, pose: msg.pose }) : [];
      case 'edit': {
        if (!game || game.edits.length >= MAX_EDITS) return [];
        game.edits.push(msg.edit);
        return this.others(game, client, { t: 'edit', id: client, edit: msg.edit });
      }
      case 'throw':
        return game ? this.others(game, client, { t: 'throw', id: client, throw: msg.throw }) : [];
      case 'hit': {
        // Counted only in a running round, on another player with lives.
        if (!game || game.endsAt === null || msg.target === client) return [];
        const by = game.players.find((p) => p.id === client);
        const target = game.players.find((p) => p.id === msg.target);
        if (!by || !target || target.lives <= 0) return [];
        target.lives--;
        by.hits++;
        if (target.lives === 0) game.soaked.set(target.id, this.now() + SOAKED_SECONDS * 1000);
        return this.all(game, { t: 'hit', by: client, target: target.id, lives: target.lives, hits: by.hits });
      }
      case 'leave':
        return this.disconnect(client);
    }
    return [];
  }

  /** A client went away. */
  disconnect(client: number): Outgoing[] {
    const game = this.gameOf.get(client);
    if (!game) return [];
    this.gameOf.delete(client);
    const wasHost = game.players.find((p) => p.id === client)?.host ?? false;
    game.players = game.players.filter((p) => p.id !== client);
    if (game.players.length === 0) {
      this.games.delete(game.code);
      return [];
    }
    // Someone else becomes the creator so the game can still start.
    if (wasHost) game.players[0]!.host = true;
    return [...this.all(game, { t: 'left', id: client }), ...this.all(game, { t: 'players', players: game.players })];
  }

  /** End rounds whose time is up (REQ-065); call about once a second. */
  tick(): Outgoing[] {
    const out: Outgoing[] = [];
    for (const game of [...this.games.values()]) {
      // Soaked players come back with full lives (REQ-062).
      let revived = false;
      for (const [id, until] of game.soaked) {
        if (this.now() < until) continue;
        game.soaked.delete(id);
        const p = game.players.find((q) => q.id === id);
        if (p) p.lives = LIVES;
        revived = true;
      }
      if (revived) out.push(...this.all(game, { t: 'players', players: game.players }));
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
    g.players.push({ id: client, slot, lives: LIVES, hits: 0, host });
    this.gameOf.set(client, g);
    return [
      {
        to: client,
        msg: {
          t: 'joined',
          code: g.code,
          you: client,
          maxPlayers: g.maxPlayers,
          minutes: g.minutes,
          season: g.season,
          players: g.players,
          edits: g.edits,
          remaining: g.endsAt === null ? null : Math.max(0, g.endsAt - this.now()),
        },
      },
      ...this.others(g, client, { t: 'players', players: g.players }),
    ];
  }

  private all(g: Game, msg: ServerMessage): Outgoing[] {
    return g.players.map((p) => ({ to: p.id, msg }));
  }

  private others(g: Game, client: number, msg: ServerMessage): Outgoing[] {
    return g.players.filter((p) => p.id !== client).map((p) => ({ to: p.id, msg }));
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;
}
