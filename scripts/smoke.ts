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

/** The game's diagnostics hook, as far as it is used here. */
interface Debug {
  teleport(x: number, z: number): void;
  placeCar(car: CarPlace): void;
  getCars(radius: number): CarPlace[];
  getDriven(): (CarPlace & { speed: number }) | null;
  getCamera(): { x: number; y: number; z: number };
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
  await page.waitForFunction(read, null, { timeout: 30_000 }).catch(() => assert.fail(`waited for: ${what}`));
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
  await page.keyboard.down('w');
  await until(page, 'damage from breaking the fence', () => (globalThis.__goldbergDebug.getDriven()?.damage ?? 0) > 0);
  await page.keyboard.up('w');
  await page.screenshot({ path: 'smoke/crash.png' });
  await page.keyboard.press('c');
  await until(page, 'getting out', () => globalThis.__goldbergDebug.getDriven() === null);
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
  await host.keyboard.down('s');
  await until(host, 'two points for hitting the guest', () => document.getElementById('hud')!.innerText.includes('2 Punkte'));
  await host.keyboard.up('s');
  await host.context().close();
  await until(guest, 'the car is free again', () => globalThis.__goldbergDebug.getCars(200).every((c) => c.driver === null));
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
  console.log('ok: single player, in a car, through a fence, out again');
  await together(browser);
  console.log('ok: group game, shared car, points for a hit');
  assert.deepEqual(errors, [], 'no errors in the page');
} finally {
  await browser?.close();
  for (const child of children) child.kill();
}
