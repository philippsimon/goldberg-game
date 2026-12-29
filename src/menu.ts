/**
 * Start menu, waiting room, round display and ranking (REQ-059,
 * REQ-061, REQ-062, REQ-065). Plain DOM; no free text input apart from
 * the six-digit code field (REQ-059).
 */

import {
  COLOR_NAMES,
  MAX_MINUTES,
  MAX_PLAYERS,
  MIN_MINUTES,
  MIN_PLAYERS,
  type PlayerInfo,
  TEDDY_COLORS,
  type Season,
  validCode,
} from './net/protocol.ts';
import { inviteLink } from './net/client.ts';
import { currentLang, type Lang, type QualityChoice, type Settings, t, tr } from './settings.ts';
import type { Sounds } from './sound/gameSound.ts';
import { APP_BUILT, APP_VERSION, IS_PREVIEW, otherCopyUrl, reloadUrl, versionLabel } from './version.ts';

export interface MenuHandlers {
  single: (battle: Season) => void;
  create: (maxPlayers: number, minutes: number, battle: Season) => void;
  join: (code: string) => void;
  /** Settings changed in the gear menu (REQ-067). */
  settings: (change: Partial<Settings>) => void;
}

/** The two battles (REQ-063): snowballs or water bombs. */
export function battleName(battle: Season): string {
  return battle === 'winter' ? 'Schneeballschlacht / snowball battle' : 'Wasserbombenschlacht / water bomb battle';
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  // Only the chosen language (REQ-067).
  if (text !== undefined) e.textContent = tr(text);
  return e;
}

function button(text: string, onClick: () => void, cls = ''): HTMLButtonElement {
  const b = el('button', cls || undefined, text);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

function swatch(slot: number): HTMLSpanElement {
  const s = el('span', 'swatch');
  const [r, g, b] = TEDDY_COLORS[slot % TEDDY_COLORS.length]!;
  s.style.background = `rgb(${r} ${g} ${b})`;
  return s;
}

export function playerName(slot: number): string {
  return `Teddy ${tr(COLOR_NAMES[slot % COLOR_NAMES.length]!)}`;
}

function select(values: number[], chosen: number, label: (v: number) => string): HTMLSelectElement {
  const s = el('select');
  for (const v of values) {
    const o = el('option', undefined, label(v));
    o.value = String(v);
    o.selected = v === chosen;
    s.append(o);
  }
  return s;
}

function range(lo: number, hi: number): number[] {
  return Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
}

export class Menu {
  private readonly root: HTMLElement;
  private readonly hud: HTMLElement;
  private readonly soak: HTMLElement;
  /** A newer published version (REQ-074), once known. */
  private newVersion: string | null = null;
  /** The version of the site's other copy (REQ-102), once known. */
  private otherCopy: string | null = null;
  /** Points shown last: more of them ring (REQ-106). */
  private points = 0;
  /** The start screen's handlers while it is shown, to redraw it. */
  private start: { h: MenuHandlers; message: string } | null = null;

  /** The chosen battle; winter preselects snowballs (REQ-063). */
  constructor(
    private battle: Season,
    private settings: Settings,
    private readonly sounds: Pick<Sounds, 'play'>,
  ) {
    this.root = document.getElementById('menu')!;
    this.hud = document.getElementById('hud')!;
    this.soak = document.getElementById('soak')!;
    // Typing the code must not change pieces or move the player.
    this.root.addEventListener('keydown', (e) => e.stopPropagation());
    this.root.addEventListener('keyup', (e) => e.stopPropagation());
  }

  private panel(title: string): HTMLElement {
    this.start = null;
    this.root.replaceChildren();
    this.root.classList.remove('hidden');
    document.body.classList.add('inMenu');
    const box = el('div', 'menuBox');
    box.append(el('h1', undefined, 'Goldberg'), el('h2', undefined, title));
    this.root.append(box);
    return box;
  }

  hide(): void {
    this.start = null;
    this.root.classList.add('hidden');
    document.body.classList.remove('inMenu');
  }

  /** The first choice (REQ-061). */
  showStart(h: MenuHandlers, message = ''): void {
    const box = this.panel('Wie willst du spielen? / How do you want to play?');
    // Settings (REQ-067).
    const gear = button('⚙', () => this.showSettings(h), 'gear');
    gear.setAttribute('aria-label', tr('Einstellungen / settings'));
    gear.title = tr('Einstellungen / settings');
    box.prepend(gear);
    if (message) box.append(el('p', 'menuError', message));
    // Snowball or water bomb battle (REQ-063).
    const choice = el('div', 'battle');
    choice.setAttribute('role', 'radiogroup');
    for (const b of ['winter', 'summer'] as const) {
      const opt = button(battleName(b), () => {
        this.battle = b;
        for (const o of choice.children) o.setAttribute('aria-checked', String(o === opt));
      });
      opt.setAttribute('role', 'radio');
      opt.setAttribute('aria-checked', String(b === this.battle));
      opt.classList.add(b === 'winter' ? 'snow' : 'water');
      choice.append(opt);
    }
    box.append(choice);
    box.append(button('Einzelspieler / single player', () => h.single(this.battle), 'big'));
    box.append(button('Gruppenspiel erstellen / create group game', () => this.showCreate(h), 'big'));
    box.append(button('Mit Code beitreten / join with code', () => this.showJoin(h), 'big'));
    // Version and build date; a newer one can be loaded (REQ-074).
    if (this.newVersion) {
      const v = this.newVersion;
      box.append(
        button(
          t(`Neue Version ${v} – jetzt laden`, `New version ${v} – load now`),
          () => window.location.replace(reloadUrl(window.location.href, v)),
          'update',
        ),
      );
    }
    // The pre-release version, or back to the released one (REQ-102).
    if (this.otherCopy) {
      const v = this.otherCopy;
      box.append(
        button(
          IS_PREVIEW
            ? t(`Zurück zur normalen Version ${v}`, `Back to the normal version ${v}`)
            : t(`Vorabversion ${v} ausprobieren`, `Try the pre-release version ${v}`),
          () => window.location.assign(otherCopyUrl(window.location.href, v)),
          'otherCopy',
        ),
      );
    }
    box.append(el('p', 'version', versionLabel(APP_VERSION, APP_BUILT, currentLang())));
    this.start = { h, message };
  }

  /** A newer version was published (REQ-074): offer it on the start screen. */
  setUpdate(version: string): void {
    this.newVersion = version;
    if (this.start) this.showStart(this.start.h, this.start.message);
  }

  /** The site's other copy has this version (REQ-102): offer it on the start screen. */
  setOtherCopy(version: string): void {
    if (version === this.otherCopy) return;
    this.otherCopy = version;
    if (this.start) this.showStart(this.start.h, this.start.message);
  }

  private showCreate(h: MenuHandlers): void {
    const box = this.panel('Gruppenspiel erstellen / create group game');
    box.append(el('p', undefined, battleName(this.battle)));
    const players = select(range(MIN_PLAYERS, MAX_PLAYERS), 4, (v) => t(`${v} Spieler`, `${v} players`));
    const minutes = select(range(MIN_MINUTES, MAX_MINUTES), 5, (v) => t(`${v} Minuten`, `${v} minutes`));
    const row = (label: string, input: HTMLElement) => {
      const l = el('label', 'menuRow', label);
      l.append(input);
      return l;
    };
    box.append(row('Höchstens / at most', players), row('Rundenlänge / round length', minutes));
    box.append(
      button('Erstellen / create', () => h.create(Number(players.value), Number(minutes.value), this.battle), 'big'),
    );
    box.append(button('Zurück / back', () => this.showStart(h)));
  }

  private showJoin(h: MenuHandlers): void {
    const box = this.panel('Mit Code beitreten / join with code');
    const input = el('input', 'codeInput');
    input.inputMode = 'numeric';
    input.maxLength = 6;
    input.autocomplete = 'off';
    input.placeholder = '000000';
    input.setAttribute('aria-label', tr('Code mit 6 Ziffern / six-digit code'));
    // Digits only (REQ-059): no other text can be typed.
    input.addEventListener('input', () => {
      input.value = input.value.replace(/\D/g, '').slice(0, 6);
      go.disabled = !validCode(input.value);
    });
    const go = button('Beitreten / join', () => h.join(input.value), 'big');
    go.disabled = true;
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && validCode(input.value)) h.join(input.value);
    });
    box.append(input, go, button('Zurück / back', () => this.showStart(h)));
    input.focus();
  }

  /** The gear menu (REQ-067): language, debug display, graphics. */
  private showSettings(h: MenuHandlers): void {
    const box = this.panel('Einstellungen / settings');
    const row = (label: string, input: HTMLElement) => {
      const l = el('label', 'menuRow', label);
      l.append(input);
      return l;
    };
    const lang = el('select');
    for (const [v, name] of [
      ['de', 'Deutsch'],
      ['en', 'English'],
    ] as const) {
      const o = el('option', undefined, name);
      o.value = v;
      o.selected = v === this.settings.lang;
      lang.append(o);
    }
    lang.addEventListener('change', () => {
      this.update(h, { lang: lang.value as Lang });
      // Redraw in the new language.
      this.showSettings(h);
    });
    const debug = el('input');
    debug.type = 'checkbox';
    debug.checked = this.settings.debug;
    debug.addEventListener('change', () => this.update(h, { debug: debug.checked }));
    const quality = el('select');
    for (const [v, name] of [
      ['auto', 'Automatisch / automatic'],
      ['high', 'Hoch / high'],
      ['low', 'Niedrig / low'],
    ] as const) {
      const o = el('option', undefined, name);
      o.value = v;
      o.selected = v === this.settings.quality;
      quality.append(o);
    }
    quality.addEventListener('change', () => this.update(h, { quality: quality.value as QualityChoice }));
    // Shadow strengths (REQ-080): 0 % is off.
    const slider = (key: 'cornerShade' | 'sunShade'): HTMLElement => {
      const wrap = el('span', 'menuSlider');
      const input = el('input');
      input.type = 'range';
      input.min = '0';
      input.max = '100';
      input.step = '10';
      input.value = String(this.settings[key]);
      const value = el('span', 'menuSliderValue');
      const show = () => {
        value.textContent = input.value === '0' ? t('aus', 'off') : `${input.value} %`;
      };
      show();
      input.addEventListener('input', show);
      input.addEventListener('change', () => this.update(h, { [key]: Number(input.value) }));
      wrap.append(input, value);
      return wrap;
    };
    box.append(
      row('Sprache / language', lang),
      row('Debug-Anzeige mit Bildrate / debug display with frame rate', debug),
      row('Grafikqualität / graphics quality', quality),
      row('Eckschatten / corner shading', slider('cornerShade')),
      row('Sonnenschatten (hohe Grafik) / sun shadows (high graphics)', slider('sunShade')),
      button('Zurück / back', () => this.showStart(h), 'big'),
    );
  }

  private update(h: MenuHandlers, change: Partial<Settings>): void {
    this.settings = { ...this.settings, ...change };
    h.settings(change);
  }

  showMessage(text: string, back: () => void): void {
    const box = this.panel(text);
    box.append(button('Zurück zum Menü / back to menu', back, 'big'));
  }

  /** The waiting room with the code and the players (REQ-059, REQ-061). */
  showWaiting(
    code: string,
    players: readonly PlayerInfo[],
    you: number,
    maxPlayers: number,
    minutes: number,
    battle: Season,
    onStart: () => void,
    /** A warning, e.g. an outdated server (REQ-092). */
    warning?: string,
  ): void {
    const box = this.panel('Warten auf Mitspieler / waiting for players');
    box.append(el('p', 'battleName', battleName(battle)));
    if (warning) box.append(el('p', 'menuError', tr(warning)));
    box.append(el('p', undefined, 'Sag deinen Mitspielern diesen Code: / Tell the others this code:'));
    box.append(el('div', 'code', code.replace(/(\d{3})(\d{3})/, '$1 $2')));
    // An invitation link (REQ-085): the device's share menu, else copied.
    const link = inviteLink(window.location.href, code);
    const note = el('p', 'menuHint');
    const share = button('Link teilen / share link', () => {
      const text = t(
        `Spiel mit mir auf dem Goldberg! Code ${code}`,
        `Play with me on the Goldberg! Code ${code}`,
      );
      const copied = () => {
        note.textContent = t('Link kopiert.', 'Link copied.');
      };
      const show = () => {
        note.textContent = link;
      };
      if (typeof navigator.share === 'function') {
        navigator.share({ title: 'Goldberg', text, url: link }).catch(() => {});
      } else if (navigator.clipboard) {
        navigator.clipboard.writeText(link).then(copied, show);
      } else {
        show();
      }
    });
    box.append(share, note);
    box.append(
      el(
        'p',
        undefined,
        t(
          `${players.length} von ${maxPlayers} Spielern · ${minutes} Minuten`,
          `${players.length} of ${maxPlayers} players · ${minutes} minutes`,
        ),
      ),
    );
    const list = el('ul', 'players');
    for (const p of players) {
      const li = el('li');
      li.append(swatch(p.slot), el('span', undefined, playerName(p.slot)));
      if (p.id === you) li.append(el('em', undefined, t(' (du)', ' (you)')));
      if (p.host) li.append(el('em', undefined, t(' · Spielleitung', ' · host')));
      list.append(li);
    }
    box.append(list);
    const me = players.find((p) => p.id === you);
    if (me?.host) {
      const start = button('Start', onStart, 'big start');
      start.disabled = players.length < MIN_PLAYERS;
      box.append(start);
      if (start.disabled) box.append(el('p', 'menuHint', 'Mindestens 2 Spieler / at least 2 players'));
    } else {
      box.append(el('p', 'menuHint', 'Die Spielleitung startet die Runde. / The host starts the round.'));
    }
  }

  /**
   * Time left (none in single player) and own points (REQ-062, REQ-065,
   * REQ-091).
   */
  showHud(remainingText: string, points: number): void {
    this.hud.classList.remove('hidden');
    if (points > this.points) this.sounds.play('point');
    this.points = points;
    const score = el('span', 'hits', pointsText(points));
    this.hud.replaceChildren(...(remainingText ? [el('span', 'time', remainingText)] : []), score);
  }

  hideHud(): void {
    this.hud.classList.add('hidden');
  }

  /** A short flash when hit (REQ-062); play goes on. */
  showHit(battle: Season): void {
    this.soak.classList.toggle('snow', battle === 'winter');
    this.soak.classList.remove('hidden', 'flash');
    void this.soak.offsetWidth;
    this.soak.classList.add('flash');
  }

  /** The ranking after a round: hits per player (REQ-065). */
  showRanking(ranking: ReadonlyArray<{ id: number; slot: number; points: number }>, you: number, back: () => void): void {
    this.hideHud();
    this.soak.classList.add('hidden');
    this.sounds.play('fanfare');
    const box = this.panel('Runde vorbei! / Round over!');
    const list = el('ol', 'ranking');
    for (const r of ranking) {
      const li = el('li', r.id === you ? 'you' : '');
      li.append(swatch(r.slot), el('span', 'name', playerName(r.slot) + (r.id === you ? t(' (du)', ' (you)') : '')));
      li.append(el('span', 'hits', pointsText(r.points)));
      list.append(li);
    }
    box.append(list, button('Zurück zum Menü / back to menu', back, 'big'));
  }
}

/** "3 Punkte" / "3 points" (REQ-091). */
export function pointsText(points: number): string {
  return t(`${points} ${points === 1 ? 'Punkt' : 'Punkte'}`, `${points} ${points === 1 ? 'point' : 'points'}`);
}
