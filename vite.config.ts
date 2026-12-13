/**
 * Vite build settings: the app version and build time (REQ-074) go into
 * the code as constants, read here from package.json's version field
 * only (the app does not import package.json), and into version.json
 * next to the page, which running copies check for a newer version.
 */

import { readFileSync } from 'node:fs';

import { defineConfig, type Plugin } from 'vite';

const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
const built = new Date().toISOString();
// The public multiplayer test server (REQ-084), e.g. wss://….onrender.com,
// from the GAME_SERVER environment variable of the build; empty: none.
const gameServer = process.env.GAME_SERVER ?? '';
if (gameServer && !/^wss:\/\//.test(gameServer)) throw new Error('GAME_SERVER must start with wss://');

const versionFile: Plugin = {
  name: 'goldberg-version-file',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: `${JSON.stringify({ version, built })}\n` });
  },
};

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(version),
    __APP_BUILT__: JSON.stringify(built),
    __GAME_SERVER__: JSON.stringify(gameServer),
  },
  plugins: [versionFile],
});
