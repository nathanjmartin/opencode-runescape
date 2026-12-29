#!/usr/bin/env node
/**
 * One-step local installer for GielinorCode + the 4-Agent SWE/Security OpenCode Loop.
 *
 * Usage:
 *   node scripts/install.mjs                        # Auto-detect V1/V2; installs plugin + 4 agents + 3 language skills globally
 *   node scripts/install.mjs --plugin-only          # Installs only the telemetry plugin (keeps only your existing/default agent)
 *   node scripts/install.mjs --init-project <dir>   # Also drops a starter AGENTS.md into <dir> if missing
 *   node scripts/install.mjs --v1 | --v2            # Force OpenCode V1 or V2 config layout
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OPENCODE_CFG = path.join(os.homedir(), '.config', 'opencode');

const argv = process.argv.slice(2);
const flags = new Set(argv);
const pluginOnly = flags.has('--plugin-only');

function getFlagValue(flag) {
  const idx = argv.indexOf(flag);
  return idx !== -1 && argv[idx + 1] ? argv[idx + 1] : null;
}

function detectMajorVersion() {
  if (flags.has('--v2')) return 2;
  if (flags.has('--v1')) return 1;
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

function copyIfMissing(src, dst, label) {
  if (fs.existsSync(dst)) {
    console.log(`[GielinorCode] Skipped existing ${label} (kept yours): ${dst}`);
  } else {
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
    console.log(`[GielinorCode] Installed ${label} → ${dst}`);
  }
}

const major = detectMajorVersion();

// 1. Install telemetry plugin (always updated to latest bridge protocol)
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

// 2. Install 4-agent SWE/Security squad + 3 language skills (non-destructive)
if (!pluginOnly) {
  const srcAgentsDir =
    major >= 2
      ? path.join(ROOT, 'starter-agents', '.opencode', 'agents')
      : path.join(ROOT, 'starter-agents-v1', '.opencode', 'agent');
  const destAgentsDir = path.join(OPENCODE_CFG, major >= 2 ? 'agents' : 'agent');

  for (const file of fs.readdirSync(srcAgentsDir).filter((f) => f.endsWith('.md'))) {
    copyIfMissing(path.join(srcAgentsDir, file), path.join(destAgentsDir, file), 'agent');
  }

  const srcSkillsDir = path.join(ROOT, 'starter-skills');
  const destSkillsDir = path.join(OPENCODE_CFG, 'skills');
  if (fs.existsSync(srcSkillsDir)) {
    for (const entry of fs.readdirSync(srcSkillsDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const skillFile = path.join(srcSkillsDir, entry.name, 'SKILL.md');
      if (fs.existsSync(skillFile)) {
        copyIfMissing(skillFile, path.join(destSkillsDir, entry.name, 'SKILL.md'), `skill (${entry.name})`);
      }
    }
  }
}

// 3. Optionally drop starter AGENTS.md into a target repository
const initProject = getFlagValue('--init-project');
if (initProject) {
  const targetDir = path.resolve(initProject);
  copyIfMissing(
    path.join(ROOT, 'starter-templates', 'AGENTS.md'),
    path.join(targetDir, 'AGENTS.md'),
    'AGENTS.md template'
  );
}

console.log('\n[GielinorCode] Setup complete!');
console.log('  • Press Tab inside `opencode` to switch primary agents (developer / threat-modeler / build / plan).');
console.log('  • Use `@tester` for adversarial edge-case/sanitizer testing (locked to test files).');
console.log('  • Use `@reviewer` for fresh-context Code Review + Security Audit (read-only).');
console.log('  • Language skills installed globally: c-safety, python-dev, bash-hardening.');
console.log('  • Launch Varrock Square visualizer anytime with:');
console.log(`      node ${path.join(ROOT, 'server', 'bridge.mjs')} --project /path/to/your/repo`);
