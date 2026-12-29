#!/usr/bin/env node
/**
 * One-step local installer for GielinorCode (OpenCode + Google Antigravity `agy`).
 *
 * Usage:
 *   node scripts/install.mjs                        # OpenCode: auto-detect V1/V2; installs plugin + 4 agents + 3 language skills
 *   node scripts/install.mjs --agy                  # Antigravity: installs global lifecycle hooks into ~/.gemini/config/hooks.json
 *   node scripts/install.mjs --all                  # Installs BOTH OpenCode (plugin + squad + skills) and Antigravity hooks globally
 *   node scripts/install.mjs --agy-workspace <dir>  # Antigravity: installs project-scoped hooks into <dir>/.agents/hooks.json
 *   node scripts/install.mjs --plugin-only          # OpenCode: installs only the telemetry plugin (keeps only existing/default agent)
 *   node scripts/install.mjs --init-project <dir>   # Drops a starter AGENTS.md into <dir> if missing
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
const AGY_GLOBAL_CFG = path.join(os.homedir(), '.gemini', 'config');

const argv = process.argv.slice(2);
const flags = new Set(argv);
const pluginOnly = flags.has('--plugin-only');

function getFlagValue(flag) {
  const idx = argv.indexOf(flag);
  return idx !== -1 && argv[idx + 1] ? argv[idx + 1] : null;
}

const agyWorkspace = getFlagValue('--agy-workspace');
const installAll = flags.has('--all');
const installAgyGlobal = flags.has('--agy') || installAll;
const installAgyOnly = (flags.has('--agy') || Boolean(agyWorkspace)) && !installAll && !pluginOnly && !flags.has('--v1') && !flags.has('--v2');
const installOpenCode = installAll || !installAgyOnly;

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

function installAntigravityHooks(targetCfgDir, scopeLabel) {
  const hooksFile = path.join(targetCfgDir, 'hooks.json');
  const hookScriptDest = path.join(targetCfgDir, 'gielinorcode', 'hook.mjs');
  const hookScriptSrc = path.join(ROOT, 'plugins', 'antigravity', 'hook.mjs');
  const hooksTemplateSrc = path.join(ROOT, 'plugins', 'antigravity', 'hooks.json');

  const template = JSON.parse(fs.readFileSync(hooksTemplateSrc, 'utf8'));

  // Non-destructive merge into hooks.json (never overwrites user's other hooks)
  let merged = {};
  if (fs.existsSync(hooksFile)) {
    const raw = fs.readFileSync(hooksFile, 'utf8').trim();
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error('Root JSON value must be an object');
        }
        merged = parsed;
      } catch (err) {
        console.error(
          `[GielinorCode] Refusing to overwrite invalid JSON in ${hooksFile} (${err.message}). Fix it first and re-run.`
        );
        process.exit(1);
      }
    }
  }

  const hadExisting = Object.prototype.hasOwnProperty.call(merged, 'gielinorcode');
  merged.gielinorcode = template.gielinorcode;

  fs.mkdirSync(path.dirname(hookScriptDest), { recursive: true });
  fs.copyFileSync(hookScriptSrc, hookScriptDest);
  fs.chmodSync(hookScriptDest, 0o755);

  fs.mkdirSync(targetCfgDir, { recursive: true });
  fs.writeFileSync(hooksFile, `${JSON.stringify(merged, null, 2)}\n`, 'utf8');

  console.log(`[GielinorCode] Installed Antigravity hook script (${scopeLabel}) → ${hookScriptDest}`);
  console.log(
    `[GielinorCode] ${hadExisting ? 'Updated' : 'Merged'} "gielinorcode" into ${hooksFile} (preserved existing hooks)`
  );
}

// --- OpenCode Setup ---
if (installOpenCode) {
  const major = detectMajorVersion();

  // 1. Install telemetry plugin (always updated to latest bridge protocol)
  if (major >= 2) {
    const destDir = path.join(OPENCODE_CFG, 'plugins', 'gielinorcode');
    fs.mkdirSync(destDir, { recursive: true });
    fs.copyFileSync(path.join(ROOT, 'plugins', 'opencode-v2', 'index.ts'), path.join(destDir, 'index.ts'));
    console.log(`[GielinorCode] Installed OpenCode V2 plugin → ${path.join(destDir, 'index.ts')}`);
  } else {
    const destDir = path.join(OPENCODE_CFG, 'plugin');
    fs.mkdirSync(destDir, { recursive: true });
    fs.copyFileSync(path.join(ROOT, 'plugins', 'opencode-v1', 'index.ts'), path.join(destDir, 'gielinorcode.ts'));
    console.log(`[GielinorCode] Installed OpenCode V1 plugin → ${path.join(destDir, 'gielinorcode.ts')}`);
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
}

// --- Google Antigravity (`agy` CLI / App / IDE) Setup ---
if (installAgyGlobal) {
  installAntigravityHooks(AGY_GLOBAL_CFG, 'global');
}

if (agyWorkspace) {
  const wsDir = path.join(path.resolve(agyWorkspace), '.agents');
  installAntigravityHooks(wsDir, 'workspace');
}

// --- Optional AGENTS.md drop-in ---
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
if (installOpenCode) {
  console.log('  • OpenCode: Press Tab inside `opencode` to switch primary agents (developer / threat-modeler / build / plan).');
  console.log('  • OpenCode: Use `@tester` (test files only) and `@reviewer` (read-only code + security audit).');
}
if (installAgyGlobal || agyWorkspace) {
  console.log('  • Antigravity (`agy` CLI / App / IDE): Lifecycle hooks active! Run `/hooks` inside `agy` to verify `gielinorcode`.');
  console.log('  • Spawned Antigravity subagents automatically appear as separate Varrock heroes with Messenger Owl handoffs.');
}
console.log('  • Launch Varrock Square visualizer anytime with:');
console.log(`      npm run work${installAgyOnly ? ' -- --agy' : ''}`);
