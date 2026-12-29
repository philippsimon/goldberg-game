/**
 * A group game seen from one player (REQ-059 to REQ-062, REQ-065): other
 * players as teddies, edits and throws from and to the server, hits and
 * the round timer and the ranking.
 */

import type { Scene } from '@babylonjs/core/scene.js';
import { advancePhase, MotionFilter, teddyPose } from '../character.ts';
import type { CarPlace } from '../cars.ts';
import type { MobEvent, MobPlayer, MobState } from '../gingerbread.ts';
import type { Menu } from '../menu.ts';
import { createTeddy, placeTeddy, type Teddy } from '../render/teddy.ts';
import type { Target } from '../throwing.ts';
import type { NetClient } from './client.ts';
import { formatTime } from './client.ts';
import {
  type Edit,
  type JoinError,
  type PlayerInfo,
  type Pose,
  PROTOCOL,
  RESUME_GRACE_MS,
  type Season,
  type ServerMessage,
  TEDDY_COLORS,
  type Throw,
} from './protocol.ts';

/** What the session needs from the game (main.ts's Game fits). */
export interface SessionGame {
  scene: Scene;
  hooks: {
    targets: () => Target[];
    canThrow: () => boolean;
    onThrow: (t: Throw) => void;
    onHit: (target: number) => void;
    onEdit: (e: Edit) => void;
    frame: (dt: number) => void;
    mobMode: () => 'local' | 'remote' | 'off';
    selfId: () => number;
    mobPlayers: () => MobPlayer[];
    onMobEvents: (events: MobEvent[], states: MobState[]) => void;
    onMobHit: (id: number, smash: boolean) => void;
    onMobBroken: (by: number) => void;
    score: (delta: number) => void;
    requestCar: (car: CarPlace) => void;
    onCarExit: (car: CarPlace) => void;
    onCarWrecked: (id: number) => void;
  };
  /** Cars (REQ-095). */
  cars: {
    /** A car's place from the server or its driver. */
    place: (car: CarPlace) => void;
    /** Every car the server knows, after a reconnect. */
    sync: (cars: CarPlace[], keep: number | null) => void;
    /** Sit down in a car the server gave this player. */
    enter: (id: number) => void;
    /** The car this player drives, or null. */
    driven: () => CarPlace | null;
    /** Out of the car at once, without telling the others. */
    drop: () => void;
    /** Where a car's driver stands. */
    seat: (car: CarPlace) => { x: number; y: number; z: number };
    /** Water from another player's fire engine (REQ-101). */
    spray: (car: CarPlace, speed: number, dt: number) => void;
    /** Another player's horn (REQ-106). */
    horn: (car: CarPlace) => void;
  };
  /** Gingerbread men (REQ-087). */
  mobs: {
    setStates: (states: MobState[]) => void;
    load: (states: MobState[]) => void;
    hit: (id: number, by: number, smash?: boolean) => void;
    hold: (seconds: number) => void;
    states: () => MobState[];
  };
  applyEdit: (e: Edit) => void;
  getPose: () => Pose;
  showThrow: (t: Throw) => void;
  burstAt: (x: number, y: number, z: number) => void;
  setSeason: (s: Season) => void;
  /** Snow amount of the round (REQ-071). */
  setSnow: (amount: number) => void;
  setFur: (rgb: readonly [number, number, number]) => void;
}

/** Position updates sent per second. */
const POSE_RATE = 10;
/** A jump this far (studs) is a teleport: no gliding. */
const SNAP_DISTANCE = 30;
/** Pause between reconnection attempts (REQ-086). */
const RETRY_MS = 2000;

const JOIN_ERRORS: Record<JoinError, string> = {
  unknown: 'Diesen Code gibt es nicht. / There is no game with this code.',
  full: 'Das Spiel ist schon voll. / The game is full.',
  started: 'Die Runde hat schon begonnen. / The round has already started.',
  busy: 'Gerade laufen zu viele Spiele. Versucht es später noch einmal. / Too many games are running. Please try again later.',
  invalid: 'Der Code hat 6 Ziffern. / The code has six digits.',
  version:
    'Dieses Spiel läuft mit einer anderen Version. Ladet alle das Spiel neu (Knopf oben links). / This game runs a different version. Everyone please reload the game (button at the top left).',
};

interface Remote {
  teddy: Teddy;
  target: Pose;
  shown: { x: number; y: number; z: number; yaw: number };
  filter: MotionFilter;
  phase: number;
  clock: number;
  /** Whether a position arrived yet. */
  seen: boolean;
}

/** Smallest turn from angle a to b. */
function angleDelta(a: number, b: number): number {
  return Math.atan2(Math.sin(b - a), Math.cos(b - a));
}

export class Session {
  private you = 0;
  private code = '';
  private maxPlayers = 0;
  private minutes = 0;
  private battle: Season = 'summer';
  private players: PlayerInfo[] = [];
  private readonly remotes = new Map<number, Remote>();
  private endsAt: number | null = null;
  private poseTimer = 0;
  private hudTimer = 0;
  private ended = false;
  /** Resume secret from the server (REQ-086). */
  private token = '';
  /** Edits of the round this game has, to catch up after a reconnect. */
  private knownEdits = 0;
  /** Give up reconnecting after this time (performance.now), 0 = connected. */
  private reconnectUntil = 0;
  private retryTimer = 0;
  private retrying = false;
  /** Whether this player ran the gingerbread men last frame (REQ-087). */
  private ranMobs = false;
  /** The server is older than the game (REQ-092). */
  private outdated = false;

  constructor(
    private readonly game: SessionGame,
    private readonly menu: Menu,
    private client: NetClient,
    /** Joining failed: back to the start menu with a message. */
    private readonly onFail: (message: string) => void,
    /** After the ranking or a lost connection. */
    private readonly onBack: () => void,
    /** A new connection to the same server, for reconnecting (REQ-086). */
    private readonly reopen: () => Promise<NetClient>,
  ) {
    const h = game.hooks;
    h.targets = () => this.targets();
    h.canThrow = () => true;
    h.onThrow = (t) => this.client.send({ t: 'throw', throw: t });
    h.onHit = (target) => this.client.send({ t: 'hit', target });
    h.onEdit = (edit) => {
      this.knownEdits++;
      this.client.send({ t: 'edit', edit });
    };
    h.frame = (dt) => this.frame(dt);
    // Gingerbread men (REQ-087): the host runs them for everyone during
    // the round; the others show the host's states.
    h.mobMode = () => {
      if (this.endsAt === null || this.ended || this.reconnectUntil) return 'off';
      return this.isHost() ? 'local' : 'remote';
    };
    h.selfId = () => this.you;
    h.mobPlayers = () => {
      const out: MobPlayer[] = [];
      for (const [id, r] of this.remotes) {
        if (!r.seen) continue;
        const { x, y, z, yaw, speed, car } = r.target;
        out.push({ id, x, y, z, ...(car === undefined ? {} : { car: { id: car, yaw, speed } }) });
      }
      return out;
    };
    h.onMobEvents = (events) => {
      for (const e of events) {
        // Every hold, also the host's own: the server takes the points.
        if (e.kind === 'hold') this.client.send({ t: 'hold', target: e.player, seconds: e.seconds });
      }
    };
    h.onMobHit = (mob, smash) => this.client.send({ t: 'mobhit', mob, ...(smash ? { smash } : {}) });
    h.onMobBroken = (by) => this.client.send({ t: 'mobbroken', by });
    // The server decides who gets a car (REQ-095).
    h.requestCar = (car) => this.client.send({ t: 'enter', car });
    h.onCarExit = (car) => this.client.send({ t: 'exit', car });
    h.onCarWrecked = (car) => this.client.send({ t: 'wreck', car });
    // The server counts points in group games (REQ-091).
    h.score = () => undefined;
    // Back in the app (e.g. after sharing the link): a connection the
    // phone closed meanwhile is noticed and restored at once (REQ-086).
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible' || this.ended) return;
      if (this.reconnectUntil) this.retry(0);
      else if (!this.client.open) this.lost();
    });
    // Leaving the page for good frees the place right away.
    window.addEventListener('pagehide', (e) => {
      if (!e.persisted && !this.ended) this.client.send({ t: 'leave' });
    });
  }

  private targets(): Target[] {
    const out: Target[] = [];
    for (const [id, r] of this.remotes) {
      const p = this.players.find((q) => q.id === id);
      if (p && r.seen) out.push({ id, x: r.shown.x, y: r.shown.y, z: r.shown.z });
    }
    return out;
  }

  /**
   * The connection closed. In a game the session reconnects and takes
   * its place back while the server keeps it (REQ-086).
   */
  lost(): void {
    // A stale connection closing late does not matter once a new one runs.
    if (this.ended || this.client.open) return;
    if (!this.token) {
      this.fail();
      return;
    }
    if (!this.reconnectUntil) {
      this.reconnectUntil = performance.now() + RESUME_GRACE_MS - 5000;
      this.menu.hideHud();
      document.exitPointerLock?.();
      this.menu.showMessage('Verbindung unterbrochen, verbinde neu … / Connection lost, reconnecting …', () => {
        this.ended = true;
        window.clearTimeout(this.retryTimer);
        this.client.close();
        this.onBack();
      });
    }
    this.retry(RETRY_MS / 2);
  }

  private fail(): void {
    this.ended = true;
    window.clearTimeout(this.retryTimer);
    this.menu.hideHud();
    document.exitPointerLock?.();
    this.menu.showMessage('Verbindung zum Server verloren. / Lost the connection to the server.', this.onBack);
  }

  private retry(delay: number): void {
    window.clearTimeout(this.retryTimer);
    this.retryTimer = window.setTimeout(() => void this.tryResume(), delay);
  }

  private async tryResume(): Promise<void> {
    if (this.ended || this.retrying || !this.reconnectUntil) return;
    if (performance.now() > this.reconnectUntil) {
      this.fail();
      return;
    }
    this.retrying = true;
    try {
      const client = await this.reopen();
      if (this.ended) {
        client.close();
        return;
      }
      this.client.close();
      this.client = client;
      client.send({ t: 'resume', code: this.code, token: this.token });
    } catch {
      this.retry(RETRY_MS);
    } finally {
      this.retrying = false;
    }
  }

  handle(msg: ServerMessage): void {
    switch (msg.t) {
      case 'error':
        if (msg.reason === 'gone') {
          // The game ended or the place expired meanwhile (REQ-086).
          this.client.close();
          this.fail();
          return;
        }
        if (!this.code) {
          this.client.close();
          this.onFail(msg.reason in JOIN_ERRORS ? JOIN_ERRORS[msg.reason as JoinError] : '');
        }
        return;
      case 'joined':
        if (this.reconnectUntil) {
          this.resumed(msg);
          return;
        }
        this.token = msg.token;
        // An older hosted server (REQ-092): say so in the waiting room.
        this.outdated = (msg.protocol ?? 1) < PROTOCOL;
        this.knownEdits = msg.edits.length;
        this.you = msg.you;
        this.code = msg.code;
        this.maxPlayers = msg.maxPlayers;
        this.minutes = msg.minutes;
        this.battle = msg.season;
        this.game.setSeason(msg.season);
        // The round's snow before its edits (REQ-071).
        this.game.setSnow(msg.snow);
        // Bricks built and broken earlier in the round (REQ-060).
        for (const e of msg.edits) this.game.applyEdit(e);
        this.setPlayers(msg.players);
        return;
      case 'players':
        this.setPlayers(msg.players);
        return;
      case 'started':
        this.endsAt = performance.now() + msg.remaining;
        for (const p of this.players) p.points = 0;
        this.menu.hide();
        this.menu.showHud(formatTime(msg.remaining), 0);
        return;
      case 'pos': {
        const r = this.remotes.get(msg.id);
        if (!r) return;
        if (!r.seen || Math.hypot(msg.pose.x - r.shown.x, msg.pose.z - r.shown.z) > SNAP_DISTANCE) {
          r.seen = true;
          r.shown = { x: msg.pose.x, y: msg.pose.y, z: msg.pose.z, yaw: msg.pose.yaw };
        }
        r.target = msg.pose;
        return;
      }
      case 'edit':
        this.knownEdits++;
        this.game.applyEdit(msg.edit);
        return;
      case 'throw':
        this.game.showThrow(msg.throw);
        return;
      case 'hit': {
        const by = this.players.find((p) => p.id === msg.by);
        if (by) by.points = msg.points;
        if (msg.target === this.you) {
          const pose = this.game.getPose();
          this.game.burstAt(pose.x, pose.y + 4, pose.z);
          this.menu.showHit(this.battle);
        } else if (msg.by !== this.you) {
          // The thrower already showed their own splash.
          const r = this.remotes.get(msg.target);
          if (r) this.game.burstAt(r.shown.x, r.shown.y + 3, r.shown.z);
        }
        this.updateHud();
        return;
      }
      case 'mobs':
        if (!this.isHost()) this.game.mobs.setStates(msg.mobs);
        return;
      case 'mobhit':
        if (this.isHost()) this.game.mobs.hit(msg.mob, msg.by, msg.smash);
        return;
      case 'score': {
        // Points come from the server (REQ-091).
        const p = this.players.find((q) => q.id === msg.id);
        if (p) p.points = msg.points;
        this.updateHud();
        return;
      }
      case 'hold':
        this.game.mobs.hold(msg.seconds);
        return;
      case 'car': {
        const mine = this.game.cars.driven();
        // Whoever got out no longer moves it, even before their next pose.
        for (const [id, r] of this.remotes) {
          if (r.target.car === msg.car.id && id !== msg.car.driver) delete r.target.car;
        }
        if (msg.car.driver === this.you) {
          this.game.cars.place(msg.car);
          this.game.cars.enter(msg.car.id);
        } else if (mine?.id !== msg.car.id) this.game.cars.place(msg.car);
        return;
      }
      case 'left':
        this.remotes.get(msg.id)?.teddy.dispose();
        this.remotes.delete(msg.id);
        return;
      case 'ended':
        this.ended = true;
        this.endsAt = null;
        this.client.close();
        document.exitPointerLock?.();
        this.menu.showRanking(msg.ranking, this.you, this.onBack);
        return;
    }
  }

  private isHost(): boolean {
    return this.players.some((p) => p.id === this.you && p.host);
  }

  /** Back in the game after a reconnect (REQ-086). */
  private resumed(msg: Extract<ServerMessage, { t: 'joined' }>): void {
    this.reconnectUntil = 0;
    window.clearTimeout(this.retryTimer);
    this.you = msg.you;
    // Bricks built and broken while away.
    for (const e of msg.edits.slice(this.knownEdits)) this.game.applyEdit(e);
    this.knownEdits = msg.edits.length;
    // The server parked this player's car meanwhile (REQ-095): take it
    // back if it is still free.
    const mine = this.game.cars.driven();
    this.game.cars.sync(msg.cars ?? [], mine?.id ?? null);
    for (const car of msg.cars ?? []) {
      if (car.id !== mine?.id) continue;
      if (car.driver === null) this.client.send({ t: 'enter', car: mine });
      else {
        this.game.cars.drop();
        this.game.cars.place(car);
      }
    }
    if (msg.remaining !== null) {
      this.endsAt = performance.now() + msg.remaining;
      this.menu.hide();
    }
    this.setPlayers(msg.players);
  }

  private setPlayers(players: PlayerInfo[]): void {
    this.players = players.map((p) => ({ ...p }));
    // Became host during the round: go on from the last states shown.
    const host = this.isHost();
    if (host && !this.ranMobs && this.endsAt !== null) this.game.mobs.load(this.game.mobs.states());
    this.ranMobs = host;
    const me = this.players.find((p) => p.id === this.you);
    if (me) this.game.setFur(TEDDY_COLORS[me.slot % TEDDY_COLORS.length]!);
    // Teddies for everyone else.
    for (const p of this.players) {
      if (p.id === this.you || this.remotes.has(p.id)) continue;
      const teddy = createTeddy(this.game.scene, [...TEDDY_COLORS[p.slot % TEDDY_COLORS.length]!]);
      const pose = this.game.getPose();
      this.remotes.set(p.id, {
        teddy,
        target: { ...pose, speed: 0, air: false },
        shown: { x: pose.x, y: pose.y, z: pose.z, yaw: pose.yaw },
        filter: new MotionFilter(),
        phase: 0,
        clock: 0,
        seen: false,
      });
      // Hidden until its first position arrives.
      teddy.setVisible(false);
    }
    for (const [id, r] of this.remotes) {
      if (!this.players.some((p) => p.id === id)) {
        r.teddy.dispose();
        this.remotes.delete(id);
      }
    }
    if (this.endsAt === null && !this.ended) {
      this.menu.showWaiting(
        this.code,
        this.players,
        this.you,
        this.maxPlayers,
        this.minutes,
        this.battle,
        () => this.client.send({ t: 'start' }),
        this.outdated
          ? 'Der Spiele-Server ist älter als das Spiel: Neue Funktionen wie Autos funktionieren erst nach einem Neustart des Servers. / The game server is older than the game: new features such as cars work only after the server is redeployed.'
          : undefined,
      );
    } else {
      this.updateHud();
    }
  }

  private updateHud(): void {
    if (this.endsAt === null) return;
    const points = this.players.find((p) => p.id === this.you)?.points ?? 0;
    this.menu.showHud(formatTime(this.endsAt - performance.now()), points);
  }

  private frame(dt: number): void {
    if (this.ended) return;
    this.poseTimer += dt;
    if (this.poseTimer >= 1 / POSE_RATE) {
      this.poseTimer = 0;
      this.client.send({ t: 'pos', pose: this.game.getPose() });
      if (this.game.hooks.mobMode() === 'local') this.client.send({ t: 'mobs', mobs: this.game.mobs.states() });
    }
    const k = 1 - Math.exp(-dt * 12);
    for (const [id, r] of this.remotes) {
      if (!r.seen) continue;
      const t = r.target;
      r.shown.x += (t.x - r.shown.x) * k;
      r.shown.y += (t.y - r.shown.y) * k;
      r.shown.z += (t.z - r.shown.z) * k;
      r.shown.yaw += angleDelta(r.shown.yaw, t.yaw) * k;
      const driving = t.car !== undefined;
      const motion = r.filter.update({ speed: driving ? 0 : t.speed, onGround: !t.air, vy: 0 }, dt);
      r.phase = advancePhase(r.phase, motion, dt);
      r.clock += dt;
      r.teddy.setVisible(true);
      let at: { x: number; y: number; z: number } = r.shown;
      if (t.car !== undefined) {
        // The car follows its driver's pose (REQ-095).
        const car: CarPlace = { ...r.shown, id: t.car, driver: id, damage: t.damage ?? 0 };
        this.game.cars.place(car);
        at = this.game.cars.seat(car);
        if (t.spray) this.game.cars.spray(car, t.speed, dt);
        if (t.horn) this.game.cars.horn(car);
      }
      placeTeddy(r.teddy, at.x, at.y, at.z, r.shown.yaw);
      r.teddy.pose(teddyPose(motion, r.phase, r.clock));
    }
    this.hudTimer += dt;
    if (this.hudTimer >= 0.25) {
      this.hudTimer = 0;
      this.updateHud();
    }
  }
}
