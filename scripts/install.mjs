#!/usr/bin/env node
/**
 * One-step local installer for GielinorCode (plugin + starter OpenCode agents).
 *
 * Usage:
 *   node scripts/install.mjs                 # Auto-detects OpenCode V1 vs V2, installs plugin + 3 starter agents globally
 *   node scripts/install.mjs --plugin-only   # Installs only the telemetry plugin (keeps only your existing/default agent)
 *   node scripts/install.mjs --v1            # Force OpenCode V1 layout (~/.config/opencode/plugin & agent)
 *   node scripts/install.mjs --v2            # Force OpenCode V2 layout (~/.config/opencode/plugins & agents)
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OPENCODE_CFG = path.join(os.homedir(), '.config', 'opencode');

const args = new Set(process.argv.slice(2));
const pluginOnly = args.has('--plugin-only');

function detectMajorVersion() {
  if (args.has('--v2')) return 2;
  if (args.has('--v1')) return 1;
  try {
    const out = execSync('opencode --version', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const match = out.match(/(\d+)\.\d+/);
    if (match) {
      const major = Number(match[1]);
      console.log(`[GielinorCode] Detected OpenCode version: ${out} (V${major})`);
      return major >= 2 ? 2 : 1;
    }
  } catch {
    console.log('[GielinorCode] Could not run `opencode --version`; defaulting to OpenCode V2 layout (pass --v1 if on V1.x).');
  }
  return 2;
}

const major = detectMajorVersion();

// 1. Install telemetry plugin
if (major >= 2) {
  const destDir = path.join(OPENCODE_CFG, 'plugins', 'gielinorcode');
  fs.mkdirSync(destDir, { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'plugins', 'opencode-v2', 'index.ts'), path.join(destDir, 'index.ts'));
  console.log(`[GielinorCode] Installed V2 plugin → ${path.join(destDir, 'index.ts')}`);
} else {
  const destDir = path.join(OPENCODE_CFG, 'plugin');
  fs.mkdirSync(destDir, { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'plugins', 'opencode-v1', 'index.ts'), path.join(destDir, 'gielinorcode.ts'));
  console.log(`[GielinorCode] Installed V1 plugin → ${path.join(destDir, 'gielinorcode.ts')}`);
}

// 2. Install starter agents (non-destructive: skips any agent file you already customized)
if (!pluginOnly) {
  const srcAgentsDir =
    major >= 2
      ? path.join(ROOT, 'starter-agents', '.opencode', 'agents')
      : path.join(ROOT, 'starter-agents-v1', '.opencode', 'agent');
  const destAgentsDir = path.join(OPENCODE_CFG, major >= 2 ? 'agents' : 'agent');
  fs.mkdirSync(destAgentsDir, { recursive: true });

  for (const file of fs.readdirSync(srcAgentsDir).filter((f) => f.endsWith('.md'))) {
    const src = path.join(srcAgentsDir, file);
    const dst = path.join(destAgentsDir, file);
    if (fs.existsSync(dst)) {
      console.log(`[GielinorCode] Skipped existing agent (kept yours): ${dst}`);
    } else {
      fs.copyFileSync(src, dst);
      console.log(`[GielinorCode] Installed starter agent → ${dst}`);
    }
  }
}

console.log('\n[GielinorCode] Setup complete!');
console.log('  • Press Tab inside `opencode` to switch primary agents (developer / threat-modeler / build / plan).');
console.log('  • Type `@security-auditor` (or ask developer to use security-auditor) to invoke your read-only auditor.');
console.log('  • Launch Varrock Square visualizer anytime with:');
console.log(`      node ${path.join(ROOT, 'server', 'bridge.mjs')} --project /path/to/your/repo`);
