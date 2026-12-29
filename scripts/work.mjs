#!/usr/bin/env node
/**
 * One-click Workstation Launcher (`npm run work`):
 * 1. Builds dist/ if not already built
 * 2. Starts the local-only GielinorCode bridge (127.0.0.1:4196)
 * 3. Automatically opens Varrock Square in your browser (supports --project <dir>)
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_INDEX = path.join(ROOT_DIR, 'dist', 'index.html');
const PORT = Number(process.env.GIELINOR_PORT || 4196);
const URL = `http://127.0.0.1:${PORT}`;

if (!fs.existsSync(DIST_INDEX) || process.argv.includes('--rebuild')) {
  console.log('[GielinorCode] Building 3D Varrock Square UI...');
  const build = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build'], {
    cwd: ROOT_DIR,
    stdio: 'inherit',
  });
  if (build.status !== 0) process.exit(build.status || 1);
}

const bridgeArgs = [path.join(ROOT_DIR, 'server', 'bridge.mjs'), ...process.argv.slice(2).filter((a) => a !== '--rebuild')];
const bridge = spawn(process.execPath, bridgeArgs, {
  cwd: ROOT_DIR,
  stdio: 'inherit',
});

setTimeout(() => {
  console.log('');
  console.log('==============================================================');
  console.log(`  Varrock Square is live at: ${URL}`);
  console.log('  Tip: In Chrome/Edge, click ⋮ -> Cast, save, and share ->');
  console.log('       Install page as app for a borderless RuneLite window!');
  console.log('  Hotkeys: 1-4 Follow | A Auto-Follow | W Weather | M Sound');
  console.log('==============================================================');
  console.log('');

  if (!process.argv.includes('--no-open')) {
    const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open';
    const args = process.platform === 'win32' ? ['/c', 'start', '', URL] : [URL];
    try {
      const opener = spawn(cmd, args, { stdio: 'ignore', detached: true });
      opener.unref();
    } catch {
      // ignore if headless
    }
  }
}, 900);

bridge.on('exit', (code) => process.exit(code ?? 0));
process.on('SIGINT', () => {
  bridge.kill('SIGINT');
  process.exit(0);
});
