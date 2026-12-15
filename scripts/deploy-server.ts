/**
 * Trigger a deploy of the multiplayer test server on Render (REQ-093)
 * through the service's deploy hook. The hook URL is a secret: it comes
 * from the environment variable RENDER_DEPLOY_HOOK_URL and is never
 * printed or stored in the repository.
 *
 *   RENDER_DEPLOY_HOOK_URL=… npm run server:deploy
 *
 * or with the line RENDER_DEPLOY_HOOK_URL=… in .env.local (not committed).
 *
 * In GitHub Actions a missing secret only gives a notice, so the
 * workflow does not fail before the secret is set up.
 */

import { existsSync, readFileSync } from 'node:fs';

/** The hook from the environment, else from the untracked file .env.local. */
function hookUrl(): string {
  if (process.env.RENDER_DEPLOY_HOOK_URL) return process.env.RENDER_DEPLOY_HOOK_URL;
  if (!existsSync('.env.local')) return '';
  const line = readFileSync('.env.local', 'utf8')
    .split(/\r?\n/)
    .find((l) => l.startsWith('RENDER_DEPLOY_HOOK_URL='));
  return line ? line.slice('RENDER_DEPLOY_HOOK_URL='.length).trim().replace(/^["']|["']$/g, '') : '';
}

const hook = hookUrl();
const inActions = process.env.GITHUB_ACTIONS === 'true';

if (!hook) {
  const message =
    'RENDER_DEPLOY_HOOK_URL is not set: copy the deploy hook from the Render service (Settings → Deploy Hook).';
  if (inActions) {
    console.log(`::notice::${message} Nothing was deployed.`);
    process.exit(0);
  }
  console.error(message);
  process.exit(1);
}

let url: URL;
try {
  url = new URL(hook);
} catch {
  console.error('RENDER_DEPLOY_HOOK_URL is not a valid URL.');
  process.exit(1);
}
if (url.protocol !== 'https:' || !(url.hostname === 'render.com' || url.hostname.endsWith('.render.com'))) {
  console.error('RENDER_DEPLOY_HOOK_URL must be an https address on render.com.');
  process.exit(1);
}

const response = await fetch(url, { method: 'POST' });
if (!response.ok) {
  // 401: key missing; 404: the hook was regenerated (Render docs).
  console.error(`Render refused the deploy hook: HTTP ${response.status}.`);
  process.exit(1);
}
console.log('Render deploy started; the server restarts in a few minutes and running games end.');
