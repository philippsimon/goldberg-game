/**
 * Browser smoke test (REQ-099): plays the built game (`npm run build`
 * first) in Chromium, alone and as a group game of two, and drives.
 *
 *   npm run smoke
 *   CHROMIUM=/path/to/chrome npm run smoke   # another browser binary
 *
 * Screenshots go to smoke/ (not committed).
 */

import assert from 'node:assert/strict';
import { type ChildProcess, spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';

import { type Browser, chromium, type Page } from 'playwright';
import type { CarPlace } from '../src/cars.ts';

const PAGE = 'http://localhost:4173/?season=summer&quality=low&gingerbread=0';
const SERVER_PORT = 8787;
/** A free stretch of the school's sports field, facing its fence. */
const FIELD = { x: -60, y: 150, z: 50 };
/** Vehicles that stand at the school (src/vehicles.ts). */
const POLICE = 8;
const FIRE = 9;
const TANK = 10;

/** The game's diagnostics hook, as far as it is used here. */
interface Debug {
  teleport(x: number, z: number): void;
  placeCar(car: CarPlace): void;
  getCars(radius: number): CarPlace[];
  getDriven(): (CarPlace & { speed: number }) | null;
  getCamera(): { x: number; y: number; z: number };
  getBlock(x: number, y: number, z: number): number;
  /** How often each sound started (REQ-106). */
  getSounds(): Record<string, number>;
  getPlayerState(): { x: number; y: number; z: number; rotX: number };
}
declare global {
  var __goldbergDebug: Debug;
}

const errors: string[] = [];

async function open(browser: Browser, query = ''): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 640, height: 400 }, locale: 'de-DE' });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(PAGE + query);
  await page.waitForFunction(() => globalThis.__goldbergDebug !== undefined, null, { timeout: 120_000 });
  return page;
}

/** Wait until `read` in the page gives something other than null or false. */
async function until(page: Page, what: string, read: () => unknown): Promise<void> {
  await page.waitForFunction(read, null, { timeout: 30_000 }).catch(async () => {
    await page.screenshot({ path: 'smoke/failed.png' });
    const state = await page.evaluate(() => ({ car: globalThis.__goldbergDebug.getDriven(), me: globalThis.__goldbergDebug.getPlayerState() }));
    assert.fail(`waited for: ${what} ${JSON.stringify(state)}`);
  });
}

/** Press `key` until one of `names` sounds in `listener`: a browser takes a moment to start the sound. */
async function pressUntilHeard(page: Page, key: string, names: string[], listener = page): Promise<void> {
  const deadline = Date.now() + 30_000;
  while (!(await listener.evaluate((names) => names.some((name) => globalThis.__goldbergDebug.getSounds()[name]), names))) {
    assert.ok(Date.now() < deadline, `${names.join(' or ')} sounds after pressing ${key}`);
    await page.keyboard.press(key);
    await page.waitForTimeout(500);
  }
}

/** The mute button silences the game, also after loading it again (REQ-106). */
async function muted(page: Page): Promise<void> {
  const button = page.locator('#sound');
  await button.click();
  const before = await page.evaluate(() => globalThis.__goldbergDebug.getSounds());
  await page.keyboard.press('t');
  await page.waitForTimeout(500);
  assert.deepEqual(await page.evaluate(() => globalThis.__goldbergDebug.getSounds()), before, 'no sound while muted');
  await page.reload();
  await page.waitForFunction(() => document.getElementById('sound')?.getAttribute('aria-pressed') === 'true', null, { timeout: 120_000 });
  await page.screenshot({ path: 'smoke/muted.png' });
  await button.click();
  await page.locator('#menu button', { hasText: 'Einzelspieler' }).click();
  await pressUntilHeard(page, 't', ['throw']);
}

async function alone(browser: Browser): Promise<void> {
  const page = await open(browser);
  await page.locator('#menu button', { hasText: 'Einzelspieler' }).click();
  await page.evaluate((at) => {
    globalThis.__goldbergDebug.teleport(at.x - 3.5, at.z);
    globalThis.__goldbergDebug.placeCar({ id: 2, ...at, yaw: 0, driver: null, damage: 0 });
  }, FIELD);
  await until(page, 'the hint to get in', () => document.body.classList.contains('nearCar'));
  await page.keyboard.press('c');
  await until(page, 'the camera above the car', () => {
    const d = globalThis.__goldbergDebug;
    return d.getDriven() !== null && d.getPlayerState().rotX > 1.5 && d.getCamera().y > d.getPlayerState().y + 50;
  });
  await page.screenshot({ path: 'smoke/driving.png' });
  await pressUntilHeard(page, 'h', ['horn']);
  await until(page, 'the engine', () => globalThis.__goldbergDebug.getSounds().engine! > 0);
  await page.keyboard.down('w');
  await until(page, 'damage from breaking the fence', () => (globalThis.__goldbergDebug.getDriven()?.damage ?? 0) > 0);
  await page.keyboard.up('w');
  await page.screenshot({ path: 'smoke/crash.png' });
  await until(page, 'the crash and the bricks to sound', () => globalThis.__goldbergDebug.getSounds().crash! > 0 && globalThis.__goldbergDebug.getSounds().brick! > 0);
  await page.keyboard.press('c');
  await until(page, 'getting out', () => globalThis.__goldbergDebug.getDriven() === null);
  await muted(page);
  await page.context().close();
}

/** Cells with bricks in front of the tank: a shot leaves fewer. */
const bricksAhead = (at: { x: number; y: number; z: number; yaw: number }): number => {
  const ground = Math.round(at.y / 0.4);
  let count = 0;
  for (let f = 8; f < 60; f++) {
    for (let r = -4; r <= 4; r++) {
      const x = Math.floor(at.x + f * Math.sin(at.yaw) + r * Math.cos(at.yaw));
      const z = Math.floor(at.z + f * Math.cos(at.yaw) - r * Math.sin(at.yaw));
      for (let y = ground - 9; y < ground + 9; y++) if (globalThis.__goldbergDebug.getBlock(x, y, z) !== 0) count++;
    }
  }
  return count;
};

/** Wait until a tank shot took bricks away in front of `at`. */
async function untilHole(page: Page, at: CarPlace, before: number): Promise<void> {
  const deadline = Date.now() + 30_000;
  while ((await page.evaluate(bricksAhead, at)) > before - 20) {
    if (Date.now() > deadline) await until(page, 'a hole from the shot', () => false);
    await page.waitForTimeout(200);
  }
}

/** The tank, the fire engine and the police car (REQ-101). */
async function special(browser: Browser): Promise<void> {
  const page = await open(browser);
  await page.locator('#menu button', { hasText: 'Einzelspieler' }).click();
  for (const [id, name] of [[FIRE, 'fire'], [POLICE, 'police'], [TANK, 'tank']] as const) {
    await page.evaluate(({ id, at }) => {
      const d = globalThis.__goldbergDebug;
      d.teleport(at.x - 4.5, at.z);
      // The one before drives out of the way.
      for (const c of d.getCars(400)) if (c.id >= 8 && c.id <= 10) d.placeCar({ ...c, x: at.x + 40 + 20 * (c.id - 8), z: at.z });
      d.placeCar({ id, ...at, yaw: 0, driver: null, damage: 0 });
    }, { id, at: FIELD });
    await until(page, `the hint to get into ${name}`, () => document.body.classList.contains('nearCar'));
    await page.keyboard.press('c');
    await until(page, `the camera above ${name}`, () => globalThis.__goldbergDebug.getCamera().y > globalThis.__goldbergDebug.getPlayerState().y + 80);
    const car = (await page.evaluate(() => globalThis.__goldbergDebug.getDriven()))!;
    const before = await page.evaluate(bricksAhead, car);
    await page.keyboard.down('t');
    if (name === 'tank') await untilHole(page, car, before);
    else await page.waitForTimeout(2500);
    await page.screenshot({ path: `smoke/${name}.png` });
    await page.keyboard.up('t');
    await page.keyboard.press('c');
    await until(page, `getting out of ${name}`, () => globalThis.__goldbergDebug.getDriven() === null);
  }
  await page.context().close();
}

async function together(browser: Browser): Promise<void> {
  const host = await open(browser);
  await host.locator('#menu button', { hasText: 'Gruppenspiel' }).click();
  await host.locator('#menu button', { hasText: 'Erstellen' }).click();
  const code = await host.waitForFunction(() => /\b\d{3}\s?\d{3}\b/.exec(document.getElementById('menu')!.innerText)?.[0]);
  const guest = await open(browser, `&join=${String(await code.jsonValue()).replace(/\s/g, '')}`);
  const start = host.locator('#menu button', { hasText: 'Start' });
  await start.click();
  // At a street car far from the gingerbread men, one player on each side.
  for (const page of [host, guest]) await page.evaluate(() => globalThis.__goldbergDebug.teleport(240, 61));
  await until(host, 'a car on the street', () => globalThis.__goldbergDebug.getCars(60).length > 0);
  const car = await host.evaluate(() => globalThis.__goldbergDebug.getCars(60)[0]!);
  await host.evaluate((c) => globalThis.__goldbergDebug.teleport(c.x - 4, c.z), car);
  // The guest stands right behind the car, which backs into them.
  await guest.evaluate((c) => globalThis.__goldbergDebug.teleport(c.x - 22 * Math.sin(c.yaw), c.z - 22 * Math.cos(c.yaw)), car);
  await until(host, 'the hint to get in', () => document.body.classList.contains('nearCar'));
  await host.keyboard.press('c');
  await until(host, 'the car from the server', () => globalThis.__goldbergDebug.getDriven() !== null);
  await until(guest, 'the guest sees the driver', () => globalThis.__goldbergDebug.getCars(100).some((c) => c.driver !== null));
  // The guest hears a short tap on the horn (REQ-106). Browsers allow
  // sound only after a first key press or tap.
  await guest.keyboard.press('x');
  await pressUntilHeard(host, 'h', ['horn', 'bigHorn', 'siren', 'moo', 'neigh', 'cluck'], guest);
  await host.keyboard.down('s');
  await until(host, 'two points for hitting the guest', () => document.getElementById('hud')!.innerText.includes('2 Punkte'));
  await host.keyboard.up('s');
  // A tank shot of the host makes the same hole for the guest (REQ-101).
  await host.keyboard.press('c');
  await until(host, 'the host gets out', () => globalThis.__goldbergDebug.getDriven() === null);
  // Still on that street: at the school gingerbread men pull drivers out.
  const tank = await host.evaluate((id) => globalThis.__goldbergDebug.getCars(60).find((c) => c.id === id)!, car.id);
  // Ahead of the car, whose last place may still arrive from the server.
  const shooter = { ...tank, id: TANK, damage: 0, x: tank.x + 24 * Math.sin(tank.yaw), z: tank.z + 24 * Math.cos(tank.yaw) };
  for (const page of [host, guest]) {
    await page.evaluate((shooter) => {
      const d = globalThis.__goldbergDebug;
      d.placeCar(shooter);
      d.teleport(shooter.x - 5 * Math.cos(shooter.yaw), shooter.z + 5 * Math.sin(shooter.yaw));
    }, shooter);
  }
  await until(host, 'the hint to get into the tank', () => document.body.classList.contains('nearCar'));
  await host.keyboard.press('c');
  await until(host, 'the tank from the server', () => globalThis.__goldbergDebug.getDriven()?.id === 10);
  await until(guest, 'the guest sees the tank', () => globalThis.__goldbergDebug.getCars(100).some((c) => c.id === 10 && c.driver !== null));
  const before = await Promise.all([host, guest].map((page) => page.evaluate(bricksAhead, shooter)));
  await host.keyboard.press('t');
  await untilHole(host, shooter, before[0]!);
  await untilHole(guest, shooter, before[1]!);
  const after = await Promise.all([host, guest].map((page) => page.evaluate(bricksAhead, shooter)));
  assert.equal(after[0], after[1], 'the same hole for both');
  await host.context().close();
  await until(guest, 'the car is free again', () => globalThis.__goldbergDebug.getCars(200).every((c) => c.driver === null));
}

/** The start menu offers the pre-release version while it is newer (REQ-102). */
async function preRelease(browser: Browser): Promise<void> {
  const page = await browser.newPage({ locale: 'de-DE' });
  await page.route('**/preview/version.json?*', (route) => route.fulfill({ json: { version: '999.0.0', built: '' } }));
  await page.goto(PAGE);
  await page.locator('#menu button', { hasText: 'Vorabversion 999.0.0 ausprobieren' }).click({ timeout: 120_000 });
  await page.waitForURL(/\/preview\/\?.*v=999\.0\.0/, { waitUntil: 'commit' });
  await page.close();
}

const children: ChildProcess[] = [];
const run = (command: string, args: string[]): void => {
  children.push(spawn(command, args, { stdio: 'ignore', env: { ...process.env, PORT: String(SERVER_PORT) } }));
};
const answers = async (url: string): Promise<void> => {
  for (let i = 0; i < 100; i++) {
    if (await fetch(url).then((r) => r.ok, () => false)) return;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`${url} does not answer`);
};

mkdirSync('smoke', { recursive: true });
let browser: Browser | null = null;
try {
  run('node_modules/.bin/vite', ['preview', '--port', '4173', '--strictPort']);
  run(process.execPath, ['--import', 'tsx', 'scripts/server.ts']);
  await Promise.all([answers('http://localhost:4173/'), answers(`http://localhost:${SERVER_PORT}/`)]);
  browser = await chromium.launch({
    ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-renderer-backgrounding'],
  });
  await alone(browser);
  console.log('ok: single player, in a car, through a fence, out again, sounds and mute');
  await special(browser);
  console.log('ok: water, throws and a tank shot that makes a hole');
  await together(browser);
  console.log('ok: group game, shared car, points for a hit, the same hole');
  await preRelease(browser);
  console.log('ok: the way to the pre-release version');
  assert.deepEqual(errors, [], 'no errors in the page');
} finally {
  await browser?.close();
  for (const child of children) child.kill();
}
