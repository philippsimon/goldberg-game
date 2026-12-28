/**
 * Vite build settings: the app version and build time (REQ-074) go into
 * the code as constants, read here from package.json's version field
 * only (the app does not import package.json), and into version.json
 * next to the page, which running copies check for a newer version.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { defineConfig, type Plugin, type ResolvedConfig } from 'vite';

const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
const built = new Date().toISOString();
// The public multiplayer test server (REQ-084), e.g. wss://….onrender.com,
// from the GAME_SERVER environment variable of the build; empty: none.
const gameServer = process.env.GAME_SERVER ?? '';
if (gameServer && !/^wss:\/\//.test(gameServer)) throw new Error('GAME_SERVER must start with wss://');

// Released or pre-release copy (REQ-102), from GAME_CHANNEL; empty: released.
const channel = process.env.GAME_CHANNEL || 'stable';
if (channel !== 'stable' && channel !== 'preview') throw new Error('GAME_CHANNEL must be stable or preview');

const versionFile: Plugin = {
  name: 'goldberg-version-file',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: `${JSON.stringify({ version, built })}\n` });
  },
};

// Another name for the pre-release copy (REQ-102), so the two can be told
// apart in browser tabs and on the home screen.
let config: ResolvedConfig;
const previewNames: Plugin = {
  name: 'goldberg-preview-names',
  apply: 'build',
  configResolved(resolved) {
    config = resolved;
  },
  transformIndexHtml(html) {
    return html
      .replace('<title>Goldberg Game</title>', '<title>Goldberg Game – Vorabversion</title>')
      .replace('content="Goldberg"', 'content="Goldberg Vorab"');
  },
  closeBundle() {
    const file = resolve(config.root, config.build.outDir, 'manifest.webmanifest');
    const manifest = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
    writeFileSync(file, JSON.stringify({ ...manifest, name: 'Goldberg Game – Vorabversion', short_name: 'Goldberg Vorab' }));
  },
};

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(version),
    __APP_BUILT__: JSON.stringify(built),
    __GAME_SERVER__: JSON.stringify(gameServer),
    __APP_CHANNEL__: JSON.stringify(channel),
  },
  plugins: channel === 'preview' ? [versionFile, previewNames] : [versionFile],
});
