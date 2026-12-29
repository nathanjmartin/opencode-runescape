#!/usr/bin/env node
/**
 * GielinorCode Localhost Telemetry Bridge
 *
 * - Strictly binds to 127.0.0.1 (never exposed to LAN/internet)
 * - Strictly sanitizes incoming telemetry (metadata only; never stores prompts, code, or paths)
 * - Auto-discovers agents from .opencode/agents/*.md, ~/.config/opencode/agents/*.md, and opencode.json(c)
 * - Serves the built Three.js visualizer from dist/ and streams SSE updates on /events
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

const HOST = '127.0.0.1';
const PORT = Number(process.env.GIELINOR_PORT || 4196);

function getArg(flag) {
  const idx = process.argv.indexOf(flag);
  return idx !== -1 && process.argv[idx + 1] ? process.argv[idx + 1] : null;
}

const PROJECT_DIR = path.resolve(
  getArg('--project') || process.env.OPENCODE_PROJECT_DIR || process.cwd()
);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

const DEFAULT_COLORS = ['#e67e22', '#38bdf8', '#a855f7', '#22c55e', '#f43f5e', '#eab308'];

// Strip JSONC comments and trailing commas safely
function parseJsonc(raw) {
  const noBlock = raw.replace(/\/\*[\s\S]*?\*\//g, '');
  const noLine = noBlock.replace(/(^|[^:\\])\/\/.*$/gm, '$1');
  const noTrailing = noLine.replace(/,\s*([}\]])/g, '$1');
  return JSON.parse(noTrailing);
}

// Lightweight YAML frontmatter parser for .opencode/agents/*.md
function parseFrontmatter(md) {
  const match = md.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return {};
  const meta = {};
  for (const line of match[1].split(/\r?\n/)) {
    const kv = line.match(/^([a-zA-Z0-9_-]+)\s*:\s*(.+)$/);
    if (!kv) continue;
    const key = kv[1].trim();
    let val = kv[2].trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (val === 'true') val = true;
    else if (val === 'false') val = false;
    meta[key] = val;
  }
  return meta;
}

function titleCase(id) {
  return String(id)
    .replace(/[-_/]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function scanMarkdownAgents(dir, map, prefix = '') {
  if (!fs.existsSync(dir)) return;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      scanMarkdownAgents(full, map, prefix ? `${prefix}/${entry.name}` : entry.name);
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      try {
        const raw = fs.readFileSync(full, 'utf8');
        const fm = parseFrontmatter(raw);
        if (fm.disabled === true || fm.hidden === true) continue;
        const baseId = entry.name.replace(/\.md$/, '');
        const id = typeof fm.name === 'string' && fm.name ? fm.name : prefix ? `${prefix}/${baseId}` : baseId;
        map.set(id, {
          id,
          name: titleCase(id),
          mode: typeof fm.mode === 'string' ? fm.mode : 'primary',
          color: typeof fm.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(fm.color) ? fm.color : undefined,
          description: typeof fm.description === 'string' ? fm.description.slice(0, 140) : '',
        });
      } catch {
        // ignore unreadable markdown
      }
    }
  }
}

function scanConfigAgents(filePath, map) {
  if (!fs.existsSync(filePath)) return;
  try {
    const cfg = parseJsonc(fs.readFileSync(filePath, 'utf8'));
    const agentsObj = cfg.agents || cfg.agent;
    if (!agentsObj || typeof agentsObj !== 'object') return;
    for (const [id, def] of Object.entries(agentsObj)) {
      if (!def || typeof def !== 'object') continue;
      if (def.disabled === true || def.hidden === true) {
        map.delete(id);
        continue;
      }
      const prev = map.get(id) || { id, name: titleCase(id), mode: 'primary', description: '' };
      map.set(id, {
        ...prev,
        mode: typeof def.mode === 'string' ? def.mode : prev.mode,
        color: typeof def.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(def.color) ? def.color : prev.color,
        description: typeof def.description === 'string' ? def.description.slice(0, 140) : prev.description,
      });
    }
  } catch {
    // ignore malformed config
  }
}

const AGY_FLAG = process.argv.includes('--agy');
let usedDefaultBuildFallback = false;

function hasAgyHookInstalled() {
  try {
    const globalHooks = path.join(os.homedir(), '.gemini', 'config', 'hooks.json');
    const localHooks = path.join(PROJECT_DIR, '.agents', 'hooks.json');
    for (const file of [globalHooks, localHooks]) {
      if (!fs.existsSync(file)) continue;
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (parsed && typeof parsed === 'object' && parsed.gielinorcode) return true;
    }
  } catch {
    // ignore malformed hooks.json
  }
  return false;
}

function discoverConfiguredAgents() {
  const globalDir = path.join(os.homedir(), '.config', 'opencode');
  const map = new Map();
  usedDefaultBuildFallback = false;

  // Lowest to highest precedence: global -> project root -> project .opencode (V1 agent/ + V2 agents/)
  scanConfigAgents(path.join(globalDir, 'opencode.json'), map);
  scanConfigAgents(path.join(globalDir, 'opencode.jsonc'), map);
  scanMarkdownAgents(path.join(globalDir, 'agent'), map);
  scanMarkdownAgents(path.join(globalDir, 'agents'), map);

  scanConfigAgents(path.join(PROJECT_DIR, 'opencode.json'), map);
  scanConfigAgents(path.join(PROJECT_DIR, 'opencode.jsonc'), map);
  scanConfigAgents(path.join(PROJECT_DIR, '.opencode', 'opencode.json'), map);
  scanConfigAgents(path.join(PROJECT_DIR, '.opencode', 'opencode.jsonc'), map);
  scanMarkdownAgents(path.join(PROJECT_DIR, '.opencode', 'agent'), map);
  scanMarkdownAgents(path.join(PROJECT_DIR, '.opencode', 'agents'), map);

  // If --agy is passed (or Antigravity hooks are installed), include Antigravity when no custom agents exist
  if (map.size === 0) {
    if (AGY_FLAG || hasAgyHookInstalled()) {
      map.set('antigravity', {
        id: 'antigravity',
        name: 'Antigravity',
        mode: 'primary',
        color: '#38bdf8',
        description: 'Google Antigravity agent (agy CLI / App / IDE).',
      });
    } else {
      usedDefaultBuildFallback = true;
      map.set('build', {
        id: 'build',
        name: 'Build',
        mode: 'primary',
        color: '#e67e22',
        description: 'Default OpenCode coding agent.',
      });
    }
  } else if (AGY_FLAG && !map.has('antigravity')) {
    map.set('antigravity', {
      id: 'antigravity',
      name: 'Antigravity',
      mode: 'primary',
      color: '#38bdf8',
      description: 'Google Antigravity agent (agy CLI / App / IDE).',
    });
  }

  return Array.from(map.values()).map((agent, i) => ({
    ...agent,
    color: agent.color || DEFAULT_COLORS[i % DEFAULT_COLORS.length],
  }));
}

// Strict metadata-only sanitizer (never accepts prompts, code, args, or file paths)
function sanitizeAgent(raw, idx = 0) {
  const id = String(raw?.id || 'build').slice(0, 48).replace(/[^a-zA-Z0-9_/-]/g, '');
  return {
    id: id || 'build',
    name: String(raw?.name || titleCase(id || 'build')).slice(0, 48).replace(/[^a-zA-Z0-9 _.-]/g, ''),
    mode: ['primary', 'subagent', 'all'].includes(raw?.mode) ? raw.mode : 'primary',
    color:
      typeof raw?.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.color)
        ? raw.color
        : DEFAULT_COLORS[idx % DEFAULT_COLORS.length],
    description: typeof raw?.description === 'string' ? raw.description.replace(/[\r\n]+/g, ' ').slice(0, 140) : '',
  };
}

function sanitizeEvent(raw) {
  const type = String(raw?.type || 'agent.activity').slice(0, 40);
  if (type === 'roster' && Array.isArray(raw.agents)) {
    return {
      type: 'roster',
      agents: raw.agents.slice(0, 16).map((a, i) => sanitizeAgent(a, i)),
      timestamp: Date.now(),
    };
  }
  const evt = {
    type,
    agentId: String(raw?.agentId || 'build').slice(0, 48).replace(/[^a-zA-Z0-9_/-]/g, ''),
    status: ['idle', 'thinking', 'busy', 'permission', 'error'].includes(raw?.status)
      ? raw.status
      : 'busy',
    tool: typeof raw?.tool === 'string' ? raw.tool.slice(0, 32).replace(/[^a-zA-Z0-9_.-]/g, '') : '',
    ok: raw?.ok !== false,
    timestamp: Date.now(),
  };
  if (typeof raw?.source === 'string' && ['opencode', 'antigravity'].includes(raw.source)) {
    evt.source = raw.source;
  }
  if (typeof raw?.agentName === 'string' && raw.agentName.trim()) {
    evt.agentName = raw.agentName.trim().slice(0, 48).replace(/[^a-zA-Z0-9 _.-]/g, '');
  }
  if (typeof raw?.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.color)) {
    evt.color = raw.color;
  }
  if (typeof raw?.description === 'string' && raw.description.trim()) {
    evt.description = raw.description.replace(/[\r\n]+/g, ' ').slice(0, 100);
  }
  if (raw?.contextPct !== undefined && raw?.contextPct !== null) {
    const pct = Math.round(Number(raw.contextPct));
    if (Number.isFinite(pct)) {
      evt.contextPct = Math.max(0, Math.min(100, pct));
    }
  }
  return evt;
}

// In-memory state
let roster = discoverConfiguredAgents();
const agentStates = new Map();
let contextPct = 0;
let hasExactContext = false;
const sseClients = new Set();

function broadcast(payload) {
  const data = `data: ${JSON.stringify(payload)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(data);
    } catch {
      sseClients.delete(res);
    }
  }
}

// Watch .opencode/agents if present so new agent markdown files appear live
const projectAgentsDir = path.join(PROJECT_DIR, '.opencode', 'agents');
if (fs.existsSync(projectAgentsDir)) {
  try {
    fs.watch(projectAgentsDir, () => {
      roster = discoverConfiguredAgents();
      broadcast({ type: 'roster', agents: roster, timestamp: Date.now() });
    });
  } catch {
    // non-fatal on filesystems without fs.watch
  }
}

function serveStatic(reqPath, res) {
  if (!fs.existsSync(DIST_DIR)) {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('GielinorCode bridge is running. Run "npm run build" or "npm run dev" to view the 3D UI.');
    return;
  }

  const clean = reqPath === '/' ? '/index.html' : reqPath.split('?')[0];
  const filePath = path.normalize(path.join(DIST_DIR, clean));
  if (!filePath.startsWith(DIST_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  const target = fs.existsSync(filePath) && fs.statSync(filePath).isFile()
    ? filePath
    : path.join(DIST_DIR, 'index.html');
  const ext = path.extname(target);
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  fs.createReadStream(target).pipe(res);
}

// Local numeric-only XP stats persistence (never stores prompts, code, or paths)
const STATS_DIR = path.join(os.homedir(), '.local', 'share', 'gielinorcode');
const STATS_FILE = path.join(STATS_DIR, 'stats.json');
const ALLOWED_SKILLS = ['Smithing', 'Mining', 'Runecrafting', 'Defence', 'Woodcutting', 'Fishing', 'Firemaking', 'Construction'];

function loadStats() {
  try {
    if (fs.existsSync(STATS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STATS_FILE, 'utf8'));
      const skills = {};
      for (const s of ALLOWED_SKILLS) skills[s] = Math.max(0, Math.floor(Number(parsed?.skills?.[s] || 0)));
      const byAgent = {};
      if (parsed?.byAgent && typeof parsed.byAgent === 'object') {
        for (const [aid, map] of Object.entries(parsed.byAgent).slice(0, 24)) {
          const cleanId = String(aid).slice(0, 48).replace(/[^a-zA-Z0-9_/-]/g, '');
          if (!cleanId || !map || typeof map !== 'object') continue;
          byAgent[cleanId] = {};
          for (const s of ALLOWED_SKILLS) byAgent[cleanId][s] = Math.max(0, Math.floor(Number(map[s] || 0)));
        }
      }
      return { skills, byAgent, completedLoops: Math.max(0, Math.floor(Number(parsed?.completedLoops || 0))) };
    }
  } catch {
    // ignore corrupt stats file
  }
  const skills = {};
  for (const s of ALLOWED_SKILLS) skills[s] = 0;
  return { skills, byAgent: {}, completedLoops: 0 };
}

function saveStats(raw) {
  const cur = loadStats();
  for (const s of ALLOWED_SKILLS) {
    const val = Math.floor(Number(raw?.skills?.[s] || 0));
    if (Number.isFinite(val) && val > cur.skills[s]) cur.skills[s] = val;
  }
  if (raw?.byAgent && typeof raw.byAgent === 'object') {
    for (const [aid, map] of Object.entries(raw.byAgent).slice(0, 24)) {
      const cleanId = String(aid).slice(0, 48).replace(/[^a-zA-Z0-9_/-]/g, '');
      if (!cleanId || !map || typeof map !== 'object') continue;
      if (!cur.byAgent[cleanId]) {
        cur.byAgent[cleanId] = {};
        for (const s of ALLOWED_SKILLS) cur.byAgent[cleanId][s] = 0;
      }
      for (const s of ALLOWED_SKILLS) {
        const val = Math.floor(Number(map[s] || 0));
        if (Number.isFinite(val) && val > cur.byAgent[cleanId][s]) cur.byAgent[cleanId][s] = val;
      }
    }
  }
  const loops = Math.floor(Number(raw?.completedLoops || 0));
  if (Number.isFinite(loops) && loops > cur.completedLoops) cur.completedLoops = loops;
  try {
    fs.mkdirSync(STATS_DIR, { recursive: true });
    fs.writeFileSync(STATS_FILE, JSON.stringify(cur, null, 2));
  } catch {
    // non-fatal
  }
  return cur;
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', `http://${HOST}:${PORT}`);

  if (req.method === 'GET' && url.pathname === '/api/stats') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(loadStats()));
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/stats') {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 8192) req.destroy();
    });
    req.on('end', () => {
      try {
        const updated = saveStats(JSON.parse(body || '{}'));
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(updated));
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end('{"ok":false}');
      }
    });
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/state') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(
      JSON.stringify({
        projectDir: path.basename(PROJECT_DIR),
        agents: roster,
        states: Object.fromEntries(agentStates),
        contextPct,
      })
    );
    return;
  }

  if (req.method === 'GET' && url.pathname === '/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });
    res.write(`data: ${JSON.stringify({ type: 'roster', agents: roster })}\n\n`);
    if (contextPct > 0) {
      res.write(`data: ${JSON.stringify({ type: 'context.update', contextPct, timestamp: Date.now() })}\n\n`);
    }
    sseClients.add(res);
    req.on('close', () => sseClients.delete(res));
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/ingest') {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 32_768) {
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        const parsed = JSON.parse(body || '{}');
        const evt = sanitizeEvent(parsed);
        if (typeof evt.contextPct === 'number') {
          hasExactContext = true;
          contextPct = evt.contextPct;
        } else if (evt.type === 'session.compacted') {
          contextPct = 12;
          evt.contextPct = contextPct;
        } else if (!hasExactContext && evt.type !== 'roster' && evt.type !== 'context.update') {
          if (evt.type === 'tool.before' || (evt.status === 'busy' && evt.tool)) {
            contextPct = Math.min(92, contextPct + 3);
            evt.contextPct = contextPct;
          } else if (evt.status === 'thinking' && evt.type === 'agent.activity') {
            contextPct = Math.min(92, contextPct + 4);
            evt.contextPct = contextPct;
          }
        }
        if (evt.type === 'roster' && evt.agents.length > 0) {
          usedDefaultBuildFallback = false;
          roster = evt.agents;
        } else if (evt.type !== 'context.update' && evt.agentId) {
          if (!roster.some((a) => a.id === evt.agentId)) {
            const liveAgent = sanitizeAgent(
              {
                id: evt.agentId,
                name: evt.agentName || titleCase(evt.agentId),
                mode: evt.agentId.startsWith('agy-sub-') ? 'subagent' : 'primary',
                color: evt.color,
                description:
                  evt.description ||
                  (evt.source === 'antigravity'
                    ? 'Google Antigravity agent (agy CLI / App / IDE).'
                    : 'Active coding agent.'),
              },
              roster.length
            );
            if (usedDefaultBuildFallback && agentStates.size === 0 && evt.source === 'antigravity') {
              usedDefaultBuildFallback = false;
              roster = [liveAgent];
            } else if (roster.length < 16) {
              roster = [...roster, liveAgent];
            }
            broadcast({ type: 'roster', agents: roster, timestamp: evt.timestamp });
          }
          agentStates.set(evt.agentId, {
            status: evt.status,
            tool: evt.tool,
            ok: evt.ok,
            timestamp: evt.timestamp,
          });
        }
        broadcast(evt);
        res.writeHead(202, { 'Content-Type': 'application/json' });
        res.end('{"ok":true}');
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end('{"ok":false,"error":"invalid_json"}');
      }
    });
    return;
  }

  if (req.method === 'GET') {
    serveStatic(url.pathname, res);
    return;
  }

  res.writeHead(404);
  res.end('Not found');
});

// Periodic keepalive ping for SSE clients
setInterval(() => {
  broadcast({ type: 'ping', timestamp: Date.now() });
}, 20_000).unref();

server.listen(PORT, HOST, () => {
  console.log(`[GielinorCode] Bridge running locally at http://${HOST}:${PORT}`);
  console.log(`[GielinorCode] Scanning OpenCode config from: ${PROJECT_DIR}`);
  console.log(`[GielinorCode] Discovered ${roster.length} agent(s): ${roster.map((a) => a.id).join(', ')}`);
});
