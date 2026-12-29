#!/usr/bin/env node
/**
 * GielinorCode 16-bit Truecolor OSRS Terminal Visualizer (`npm run tui`)
 *
 * Upgraded 24-bit Truecolor half-block (`▀`) pixel-art engine featuring:
 * - Detailed 16-bit architecture across all 5 distinct OSRS city layouts
 *   (Varrock Palace, Lumbridge Castle & River Lum, Kourend Moat & 5 Houses,
 *   Prifddinas Crystal Lagoon & Star Bridges, Morytania Cathedral & Boardwalks)
 * - Real-time 2D dynamic lighting (Golden Hour / Midday / Dusk / Night, key: T)
 *   with flickering bonfire glow, forge firelight, altar aura, torches & lit windows
 * - Organic dithered grass/cobblestone/water shorelines, animated wave glints,
 *   2.5D drop shadows, detailed class-distinct hero sprites, ambient city wildlife,
 *   4 sculpted OSRS bosses, flying Messenger Owls & growing Context Scroll Stack
 * - Framed OSRS HUD (Roster / Skills 1-99 w/ XP bars / Quest Loop tabs)
 * - Smart collision-free label placement + zero-flicker row-by-row diff renderer
 * - 100% single-cell safe glyphs + DECAWM no-wrap mode (rock-solid in tmux & SSH)
 *
 * Usage:
 *   npm run tui
 *   npm run tui -- --project /path/to/repo
 *   npm run tui -- --agy
 *   npm run tui -- --city prifddinas --time night --demo
 */

import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  STATIONS,
  OSRS_CITIES,
  BOSS_CATALOG,
  BOSS_SPAWN_SPOTS,
  ACTIVE_LAYOUT,
  applyCityLayout,
  mapToolToActivity,
  inferArchetype,
} from '../src/state/mapping.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const HOST = '127.0.0.1';
const PORT = Number(process.env.GIELINOR_PORT || 4196);

const argv = process.argv.slice(2);
const SNAPSHOT = argv.includes('--snapshot');
const DEMO_FLAG = argv.includes('--demo');

function getArg(flag) {
  const i = argv.indexOf(flag);
  return i !== -1 && argv[i + 1] ? argv[i + 1] : null;
}

// --- ANSI / Color Helpers ---
const RESET = '\x1b[0m';
const BOLD = '\x1b[1m';
const HIDE_CUR = '\x1b[?25l';
const SHOW_CUR = '\x1b[?25h';
const ALT_ON = '\x1b[?1049h';
const ALT_OFF = '\x1b[?1049l';
const WRAP_OFF = '\x1b[?7l';
const WRAP_ON = '\x1b[?7h';
const SYNC_ON = '\x1b[?2026h';
const SYNC_OFF = '\x1b[?2026l';

const fg = (r, g, b) => `\x1b[38;2;${r | 0};${g | 0};${b | 0}m`;
const bg = (r, g, b) => `\x1b[48;2;${r | 0};${g | 0};${b | 0}m`;

function clamp255(v) {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}
function intToRgb(hex) {
  return [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
}
function strToRgb(hexStr) {
  const clean = String(hexStr || '#e67e22').replace('#', '');
  const n = parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean, 16);
  if (!Number.isFinite(n)) return [230, 126, 34];
  return intToRgb(n);
}
function mixRgb(a, b, t) {
  const k = t < 0 ? 0 : t > 1 ? 1 : t;
  return [
    clamp255(Math.round(a[0] + (b[0] - a[0]) * k)),
    clamp255(Math.round(a[1] + (b[1] - a[1]) * k)),
    clamp255(Math.round(a[2] + (b[2] - a[2]) * k)),
  ];
}
function shadeRgb(c, f) {
  return [clamp255(Math.round(c[0] * f)), clamp255(Math.round(c[1] * f)), clamp255(Math.round(c[2] * f))];
}
function hash2(x, y) {
  let n = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

// Strictly single-column width helpers (code-point safe)
const ANSI_RE = /\x1b\[[0-9;?]*[a-zA-Z]/g;
function visLen(s) {
  return [...String(s).replace(ANSI_RE, '')].length;
}
function padAnsi(s, width) {
  const len = visLen(s);
  if (len >= width) return truncateAnsi(s, width);
  return s + ' '.repeat(width - len);
}
function truncateAnsi(s, width) {
  if (width <= 0) return '';
  let out = '';
  let count = 0;
  let i = 0;
  while (i < s.length && count < width) {
    if (s[i] === '\x1b') {
      const m = s.slice(i).match(/^\x1b\[[0-9;?]*[a-zA-Z]/);
      if (m) {
        out += m[0];
        i += m[0].length;
        continue;
      }
    }
    const cp = s.codePointAt(i);
    const ch = String.fromCodePoint(cp);
    out += ch;
    count += 1;
    i += ch.length;
  }
  return out + RESET;
}

// --- Atmosphere / Time-of-Day Presets (Key: T) ---
const TIMES = [
  { id: 'golden', label: 'GOLDEN', mult: [1.04, 0.98, 0.87], lightBoost: 0.72, windowGlow: 0.55 },
  { id: 'day', label: 'MIDDAY', mult: [1.02, 1.03, 1.02], lightBoost: 0.42, windowGlow: 0.25 },
  { id: 'dusk', label: 'DUSK', mult: [0.82, 0.68, 0.78], lightBoost: 1.05, windowGlow: 0.92 },
  { id: 'night', label: 'NIGHT', mult: [0.45, 0.48, 0.68], lightBoost: 1.38, windowGlow: 1.0 },
];
let timeIdx = Math.max(0, TIMES.findIndex((x) => x.id === (getArg('--time') || 'golden')));

// --- Skills & Quest Loop ---
const SKILL_DEFS = [
  { id: 'Smithing', icon: '#', rgb: [249, 115, 22] },
  { id: 'Mining', icon: '*', rgb: [56, 189, 248] },
  { id: 'Runecrafting', icon: '+', rgb: [168, 85, 247] },
  { id: 'Defence', icon: 'X', rgb: [239, 68, 68] },
  { id: 'Woodcutting', icon: '^', rgb: [132, 204, 22] },
  { id: 'Fishing', icon: '~', rgb: [34, 197, 94] },
  { id: 'Firemaking', icon: '!', rgb: [251, 146, 60] },
  { id: 'Construction', icon: 'H', rgb: [234, 179, 8] },
];
const xpToLvl = (xp) => Math.min(99, 1 + Math.floor(Math.sqrt(Math.max(0, xp) / 24)));
const emptySkillMap = () => Object.fromEntries(SKILL_DEFS.map((s) => [s.id, 0]));

const squadSkills = emptySkillMap();
const agentSkills = new Map();
let completedLoops = 0;
let saveStatsTimer = null;

const questSteps = [
  { id: 'design', label: 'Plan architecture (Altar)', done: false },
  { id: 'patch', label: 'Forge patch (Smithy)', done: false },
  { id: 'test', label: 'Slay bug boss (Tests)', done: false },
  { id: 'review', label: 'Audit diff (Mine)', done: false },
];

function getAgentSkillMap(id) {
  if (!agentSkills.has(id)) agentSkills.set(id, emptySkillMap());
  return agentSkills.get(id);
}

function addSkillXp(agentId, skill, amount) {
  if (!amount || amount <= 0) return false;
  const key = SKILL_DEFS.some((s) => s.id === skill) ? skill : 'Runecrafting';
  const prevLvl = xpToLvl(squadSkills[key]);
  squadSkills[key] += amount;
  const agMap = getAgentSkillMap(agentId);
  const prevAgLvl = xpToLvl(agMap[key]);
  agMap[key] += amount;
  const leveled = xpToLvl(agMap[key]) > prevAgLvl || xpToLvl(squadSkills[key]) > prevLvl;
  scheduleSaveStats();
  return leveled;
}

function scheduleSaveStats() {
  if (SNAPSHOT || saveStatsTimer) return;
  saveStatsTimer = setTimeout(() => {
    saveStatsTimer = null;
    const payload = JSON.stringify({
      skills: squadSkills,
      byAgent: Object.fromEntries(agentSkills),
      completedLoops,
    });
    const req = http.request({
      host: HOST,
      port: PORT,
      path: '/api/stats',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload),
      },
      timeout: 800,
    });
    req.on('error', () => {});
    req.write(payload);
    req.end();
  }, 1500);
}

// --- World State ---
const WEATHERS = ['clear', 'snow', 'rain'];
let weatherIdx = Math.max(0, WEATHERS.indexOf(getArg('--weather') || 'clear'));
let cityIdx = Math.max(0, OSRS_CITIES.findIndex((c) => c.id === (getArg('--city') || 'varrock')));
let curCity = OSRS_CITIES[cityIdx];
applyCityLayout(curCity.id);

let connected = false;
let demoMode = DEMO_FLAG;
let showSidebar = true;
let showLandmarks = false;
let sidebarTab = 'roster'; // 'roster' | 'skills' | 'quest'
let selectedAgentIdx = -1; // -1 = Squad
let contextPct = DEMO_FLAG ? 42 : 0;
let lastActiveAgentId = null;

const agents = new Map();
const chatLog = [];
const floatingTexts = [];
const owls = [];
const sparks = []; // ambient fire/magic/spell sparks: { x, z, vx, vz, rgb, ttl, maxTtl }

// Ambient city-specific wildlife (Stray Dog, Lumbridge Cows, Prif Crystal Implings, Morytania Bats, Kourend Patrol)
const critters = [
  { x: -3.2, z: 3.4, tx: 2.8, tz: 4.0, timer: 2.0 },
  { x: 4.2, z: -2.0, tx: -3.0, tz: -1.0, timer: 3.5 },
  { x: -7.0, z: 8.5, tx: -2.0, tz: 7.2, timer: 1.8 },
];

const boss = {
  active: false,
  hp: 100,
  failing: false,
  def: BOSS_CATALOG[0],
  spot: BOSS_SPAWN_SPOTS[0],
  bIdx: -1,
  sIdx: -1,
  lootTimer: 0,
  lootSpot: BOSS_SPAWN_SPOTS[0],
};

function pushLog(msg, rgb = [235, 220, 188]) {
  const now = new Date();
  const ts = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  chatLog.push({ ts, msg, rgb });
  if (chatLog.length > 40) chatLog.shift();
}

function setRoster(rosterList) {
  const list = Array.isArray(rosterList) && rosterList.length > 0
    ? rosterList
    : [{ id: 'build', name: 'Build', mode: 'primary', color: '#e67e22', description: 'Default agent' }];

  const keep = new Set();
  list.forEach((def, idx) => {
    keep.add(def.id);
    if (agents.has(def.id)) {
      const existing = agents.get(def.id);
      existing.name = def.name || existing.name;
      existing.shortName = existing.name.split(/\s+/)[0].slice(0, 10);
      existing.color = def.color || existing.color;
      existing.rgb = strToRgb(existing.color);
      existing.idx = idx;
      return;
    }
    const camp = STATIONS.campfire;
    const off = camp.standOffsets[idx % camp.standOffsets.length] || { x: 0, z: 2 };
    const startX = camp.x + off.x;
    const startZ = camp.z + off.z;
    const name = def.name || def.id;
    agents.set(def.id, {
      id: def.id,
      name,
      shortName: name.split(/\s+/)[0].slice(0, 10),
      mode: def.mode || 'primary',
      color: def.color || '#e67e22',
      rgb: strToRgb(def.color || '#e67e22'),
      archetype: inferArchetype(def),
      idx,
      x: startX,
      z: startZ,
      tx: startX,
      tz: startZ,
      facing: 1,
      station: 'campfire',
      anim: 'idle',
      skill: 'Firemaking',
      label: 'Warming by Bonfire',
      chat: 'Ready!',
      status: 'idle',
      xp: 0,
      level: 1,
      lastEventAt: Date.now(),
      idleRollAt: Date.now() + 2500 + idx * 1400,
    });
  });

  for (const id of Array.from(agents.keys())) {
    if (!keep.has(id)) agents.delete(id);
  }
}

function getAgentList() {
  return Array.from(agents.values()).sort((a, b) => a.idx - b.idx);
}

function targetForStation(ag, stationId, anim) {
  if (anim === 'attack' && boss.active) {
    const offs = boss.spot.standOffsets || [{ x: -1.7, z: 0 }];
    const off = offs[ag.idx % offs.length];
    return { x: boss.spot.x + off.x, z: boss.spot.z + off.z };
  }
  if (stationId === 'home') {
    const cot = ACTIVE_LAYOUT.cottages[ag.idx % ACTIVE_LAYOUT.cottages.length];
    return { x: cot.door.x, z: cot.door.z };
  }
  if (stationId === 'woodcut') {
    const stands = STATIONS.woodcut.standOffsets;
    const st = stands[ag.idx % stands.length];
    return { x: st.x, z: st.z };
  }
  const st = STATIONS[stationId] || STATIONS.campfire;
  const off = (st.standOffsets || [{ x: 0, z: 1.5 }])[ag.idx % (st.standOffsets?.length || 1)];
  return { x: st.x + off.x, z: st.z + off.z };
}

function burstSparks(wx, wz, rgb, count = 7) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = 1.2 + Math.random() * 2.8;
    sparks.push({
      x: wx,
      z: wz,
      vx: Math.cos(a) * sp,
      vz: Math.sin(a) * sp - 0.8,
      rgb,
      ttl: 0.55 + Math.random() * 0.45,
      maxTtl: 1.0,
    });
  }
  if (sparks.length > 64) sparks.splice(0, sparks.length - 64);
}

function markQuest(stepId) {
  const step = questSteps.find((q) => q.id === stepId);
  if (step) step.done = true;
  if (questSteps.every((q) => q.done)) {
    completedLoops += 1;
    pushLog(`* QUEST COMPLETE! SWE Loop #${completedLoops} finished (+100 Bonus XP)!`, [250, 204, 21]);
    burstSparks(STATIONS.campfire.x, STATIONS.campfire.z, [250, 204, 21], 14);
    for (const q of questSteps) q.done = false;
  }
}

function spawnBoss(failing = false, forceNew = false) {
  if (!boss.active || forceNew) {
    const bChoices = BOSS_CATALOG.map((_, i) => i).filter((i) => i !== boss.bIdx);
    const sChoices = BOSS_SPAWN_SPOTS.map((_, i) => i).filter((i) => i !== boss.sIdx);
    boss.bIdx = bChoices[Math.floor(Math.random() * bChoices.length)] ?? 0;
    boss.sIdx = sChoices[Math.floor(Math.random() * sChoices.length)] ?? 0;
    boss.def = BOSS_CATALOG[boss.bIdx];
    boss.spot = BOSS_SPAWN_SPOTS[boss.sIdx];
    boss.hp = 100;
    burstSparks(boss.spot.x, boss.spot.z, strToRgb(boss.def.color), 10);
    pushLog(`[BOSS] ${boss.def.name} (lvl-${boss.def.level}) spawned at ${boss.spot.name}!`, [248, 113, 113]);
  }
  boss.active = true;
  boss.failing = failing;
}

function handleAgentEvent(evt) {
  if (!evt || typeof evt !== 'object') return;
  if (evt.type === 'ping') return;

  if (typeof evt.contextPct === 'number' && Number.isFinite(evt.contextPct)) {
    const prev = contextPct;
    contextPct = Math.max(0, Math.min(100, Math.round(evt.contextPct)));
    if (prev >= 55 && contextPct <= 30) {
      burstSparks(ACTIVE_LAYOUT.contextDesk.x, ACTIVE_LAYOUT.contextDesk.z, [250, 204, 21], 12);
      pushLog(`* Context compacted (${prev}% -> ${contextPct}%)! Scroll stack cleared!`, [250, 204, 21]);
      floatingTexts.push({
        x: ACTIVE_LAYOUT.contextDesk.x,
        z: ACTIVE_LAYOUT.contextDesk.z,
        text: '* Compacted!',
        rgb: [250, 204, 21],
        ttl: 2.2,
        maxTtl: 2.2,
      });
    } else if (prev < 80 && contextPct >= 80) {
      pushLog(`[CTX] Context at ${contextPct}% -- scroll stack overflowing! Run /compact`, [248, 113, 113]);
    }
  }

  if (evt.type === 'roster' && Array.isArray(evt.agents)) {
    setRoster(evt.agents);
    return;
  }
  if (evt.type === 'context.update') return;

  const id = evt.agentId || 'build';
  if (!agents.has(id)) {
    const cur = getAgentList().map((a) => ({
      id: a.id, name: a.name, mode: a.mode, color: a.color,
    }));
    cur.push({
      id,
      name: evt.agentName || id.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
      mode: id.startsWith('agy-sub-') ? 'subagent' : 'primary',
      color: evt.color || '#38bdf8',
    });
    setRoster(cur);
  }

  const ag = agents.get(id);
  if (!ag) return;

  // Messenger Owl handoff when a different hero takes over
  if (lastActiveAgentId && lastActiveAgentId !== id && evt.status !== 'idle') {
    const prevAg = agents.get(lastActiveAgentId);
    if (prevAg) {
      owls.push({ fx: prevAg.x, fz: prevAg.z, tx: ag.x, tz: ag.z, t: 0 });
    }
  }
  if (evt.status !== 'idle') lastActiveAgentId = id;

  const act = mapToolToActivity(evt.tool || '', evt.status || 'busy');
  ag.station = act.station;
  ag.anim = act.anim;
  ag.skill = act.skill;
  ag.label = act.label;
  ag.chat = act.chat;
  ag.status = evt.status || 'busy';
  ag.lastEventAt = Date.now();

  if (act.anim === 'cast') markQuest('design');
  else if (act.anim === 'smith') markQuest('patch');
  else if (act.anim === 'mine') markQuest('review');

  if (act.anim === 'attack') {
    spawnBoss(evt.ok === false, false);
    const dmg = evt.ok === false ? 0 : 18 + Math.floor(Math.random() * 24);
    boss.hp = Math.max(0, boss.hp - dmg);
    burstSparks(boss.spot.x, boss.spot.z, dmg > 0 ? [239, 68, 68] : [59, 130, 246], 6);
    floatingTexts.push({
      x: boss.spot.x,
      z: boss.spot.z - 0.6,
      text: dmg > 0 ? `-${dmg}` : '0',
      rgb: dmg > 0 ? [254, 202, 202] : [147, 197, 253],
      bgRgb: dmg > 0 ? [153, 27, 27] : [30, 64, 175],
      ttl: 1.5,
      maxTtl: 1.5,
    });
    if (boss.hp <= 0) {
      boss.active = false;
      boss.lootTimer = 3.6;
      boss.lootSpot = boss.spot;
      burstSparks(boss.spot.x, boss.spot.z, [250, 204, 21], 12);
      markQuest('test');
      pushLog(`* ${ag.name} slayed ${boss.def.name}! Loot: ${boss.def.loot}`, [250, 204, 21]);
      floatingTexts.push({
        x: boss.spot.x,
        z: boss.spot.z,
        text: '* LOOT!',
        rgb: [255, 255, 0],
        bgRgb: [100, 62, 12],
        ttl: 2.4,
        maxTtl: 2.4,
      });
    }
  }

  const dest = targetForStation(ag, ag.station, ag.anim);
  ag.tx = dest.x;
  ag.tz = dest.z;
  burstSparks(dest.x, dest.z, ag.rgb, 4);

  if (act.xp > 0) {
    ag.xp += act.xp;
    const prevLvl = ag.level;
    ag.level = xpToLvl(ag.xp);
    const leveled = addSkillXp(ag.id, act.skill, act.xp);
    floatingTexts.push({
      x: ag.tx,
      z: ag.tz - 0.9,
      text: `+${act.xp}xp`,
      rgb: [254, 240, 138],
      bgRgb: [36, 28, 14],
      ttl: 1.35,
      maxTtl: 1.35,
    });
    if (ag.level > prevLvl || leveled) {
      pushLog(`* ${ag.name} leveled ${act.skill} to ${xpToLvl(getAgentSkillMap(ag.id)[act.skill] || 0)}!`, [250, 204, 21]);
    }
  }

  if (evt.status === 'permission') {
    pushLog(`[!] ${ag.name} is awaiting your approval in terminal!`, [250, 204, 21]);
  } else if (evt.status !== 'idle') {
    pushLog(`${ag.name} -> ${act.label}`, ag.rgb);
  }
}

function selectCity(nextIdx, silent = false) {
  cityIdx = ((nextIdx % OSRS_CITIES.length) + OSRS_CITIES.length) % OSRS_CITIES.length;
  curCity = OSRS_CITIES[cityIdx];
  applyCityLayout(curCity.id);
  terrainCacheKey = '';

  if (boss.active) {
    boss.sIdx = 0;
    boss.spot = BOSS_SPAWN_SPOTS[0];
  }
  for (const ag of getAgentList()) {
    const dest = targetForStation(ag, ag.station, ag.anim);
    ag.x = dest.x;
    ag.z = dest.z;
    ag.tx = dest.x;
    ag.tz = dest.z;
  }
  burstSparks(STATIONS.campfire.x, STATIONS.campfire.z, [56, 189, 248], 12);
  if (!silent) {
    pushLog(`* Teleported to ${curCity.name} (${curCity.subtitle.replace(/·/g, '-')})!`, [56, 189, 248]);
  }
}

// --- 16-bit Pixel-Art Framebuffer + Real-Time 2D Lighting Engine ---
const WORLD_MIN_X = -15.5;
const WORLD_MAX_X = 15.5;
const WORLD_MIN_Z = -14.8;
const WORLD_MAX_Z = 13.6;

let terrainCache = null; // { rgb: Uint8Array, waterMask: Uint8Array, lights: Array }
let terrainCacheKey = '';

function worldToPx(wx, wz, W, H) {
  const px = Math.round(((wx - WORLD_MIN_X) / (WORLD_MAX_X - WORLD_MIN_X)) * (W - 1));
  const py = Math.round(((wz - WORLD_MIN_Z) / (WORLD_MAX_Z - WORLD_MIN_Z)) * (H - 1));
  return [px, py];
}

function pxToWorld(px, py, W, H) {
  const wx = WORLD_MIN_X + (px / Math.max(1, W - 1)) * (WORLD_MAX_X - WORLD_MIN_X);
  const wz = WORLD_MIN_Z + (py / Math.max(1, H - 1)) * (WORLD_MAX_Z - WORLD_MIN_Z);
  return [wx, wz];
}

function setPx(buf, W, H, x, y, rgb) {
  const ix = Math.round(x);
  const iy = Math.round(y);
  if (ix < 0 || ix >= W || iy < 0 || iy >= H) return;
  const o = (iy * W + ix) * 3;
  buf[o] = clamp255(rgb[0]);
  buf[o + 1] = clamp255(rgb[1]);
  buf[o + 2] = clamp255(rgb[2]);
}

function blendPx(buf, W, H, x, y, rgb, alpha) {
  const ix = Math.round(x);
  const iy = Math.round(y);
  if (ix < 0 || ix >= W || iy < 0 || iy >= H) return;
  const o = (iy * W + ix) * 3;
  const inv = 1 - alpha;
  buf[o] = clamp255(buf[o] * inv + rgb[0] * alpha);
  buf[o + 1] = clamp255(buf[o + 1] * inv + rgb[1] * alpha);
  buf[o + 2] = clamp255(buf[o + 2] * inv + rgb[2] * alpha);
}

function addLight(buf, W, H, cx, cy, radiusPx, rgb, intensity) {
  const r = Math.ceil(radiusPx);
  const r2 = radiusPx * radiusPx;
  const x0 = Math.max(0, Math.round(cx) - r);
  const x1 = Math.min(W - 1, Math.round(cx) + r);
  const y0 = Math.max(0, Math.round(cy) - r);
  const y1 = Math.min(H - 1, Math.round(cy) + r);
  for (let y = y0; y <= y1; y++) {
    const dy = y - cy;
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx;
      const d2 = dx * dx + dy * dy;
      if (d2 >= r2) continue;
      const falloff = 1 - Math.sqrt(d2) / radiusPx;
      const k = falloff * falloff * intensity;
      const o = (y * W + x) * 3;
      buf[o] = clamp255(buf[o] + rgb[0] * k);
      buf[o + 1] = clamp255(buf[o + 1] + rgb[1] * k);
      buf[o + 2] = clamp255(buf[o + 2] + rgb[2] * k);
    }
  }
}

function fillRect(buf, W, H, x0, y0, w, h, rgb) {
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      setPx(buf, W, H, x0 + dx, y0 + dy, rgb);
    }
  }
}

function fillDisc(buf, W, H, cx, cy, r, rgb) {
  const r2 = r * r;
  for (let dy = -Math.ceil(r); dy <= Math.ceil(r); dy++) {
    for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
      if (dx * dx + dy * dy <= r2) setPx(buf, W, H, cx + dx, cy + dy, rgb);
    }
  }
}

function drawShadedRoof(buf, W, H, x0, y0, rw, rh, roofRgb) {
  const hi = shadeRgb(roofRgb, 1.24);
  const lo = shadeRgb(roofRgb, 0.72);
  const ridge = shadeRgb(roofRgb, 1.38);
  const midY = y0 + Math.floor(rh / 2);
  for (let dy = 0; dy < rh; dy++) {
    const py = y0 + dy;
    const isRidge = py === midY;
    const base = isRidge ? ridge : dy < rh / 2 ? hi : lo;
    for (let dx = 0; dx < rw; dx++) {
      const shingle = ((dx + dy) & 1) === 0 ? 1.04 : 0.94;
      setPx(buf, W, H, x0 + dx, py, shadeRgb(base, shingle));
    }
  }
}

function drawStoneWall(buf, W, H, x0, y0, rw, rh, stoneRgb, darkRgb, battlements = true) {
  // Soft drop shadow beneath & to right
  for (let dy = 1; dy <= rh; dy++) {
    for (let dx = 1; dx <= rw; dx++) {
      blendPx(buf, W, H, x0 + dx, y0 + dy, [10, 12, 14], 0.42);
    }
  }
  for (let dy = 0; dy < rh; dy++) {
    for (let dx = 0; dx < rw; dx++) {
      const brick = (((dx >> 1) + dy) & 1) === 0 ? 1.05 : 0.91;
      const edge = dy === 0 ? 1.15 : dy === rh - 1 ? 0.78 : 1.0;
      setPx(buf, W, H, x0 + dx, y0 + dy, shadeRgb(stoneRgb, brick * edge));
    }
  }
  if (battlements && rw >= 4) {
    for (let dx = 0; dx < rw; dx += 2) {
      setPx(buf, W, H, x0 + dx, y0, shadeRgb(darkRgb, 1.15));
    }
  }
}

function drawDetailedTower(buf, W, H, cx, cy, pr, stoneRgb, roofRgb, flagRgb) {
  // Drop shadow
  for (let dy = -Math.ceil(pr); dy <= Math.ceil(pr); dy++) {
    for (let dx = -Math.ceil(pr); dx <= Math.ceil(pr); dx++) {
      if (dx * dx + dy * dy <= pr * pr) blendPx(buf, W, H, cx + dx + 1, cy + dy + 1, [8, 10, 12], 0.45);
    }
  }
  // Outer stone rim with 3D top-left highlight
  for (let dy = -Math.ceil(pr); dy <= Math.ceil(pr); dy++) {
    for (let dx = -Math.ceil(pr); dx <= Math.ceil(pr); dx++) {
      const d = Math.hypot(dx, dy);
      if (d <= pr) {
        const lit = 1.08 - (dx + dy) / (pr * 3.8);
        setPx(buf, W, H, cx + dx, cy + dy, shadeRgb(stoneRgb, lit));
      }
    }
  }
  // Conical shaded roof
  const rr = Math.max(1.1, pr * 0.68);
  for (let dy = -Math.ceil(rr); dy <= Math.ceil(rr); dy++) {
    for (let dx = -Math.ceil(rr); dx <= Math.ceil(rr); dx++) {
      const d = Math.hypot(dx, dy);
      if (d <= rr) {
        const lit = 1.25 - d / (rr * 2.2) - (dx + dy) / (rr * 4.0);
        setPx(buf, W, H, cx + dx, cy + dy, shadeRgb(roofRgb, lit));
      }
    }
  }
  // Golden spire tip + pennant
  setPx(buf, W, H, cx, cy, [250, 204, 21]);
  if (flagRgb) setPx(buf, W, H, cx + 1, cy, flagRgb);
}

function drawDetailedCottage(buf, W, H, cot, Wtot, Htot, stoneRgb, roofRgb, signRgb, winGlow) {
  const [x0, y0] = worldToPx(cot.x - 1.7, cot.z - 1.4, Wtot, Htot);
  const [x1, y1] = worldToPx(cot.x + 1.7, cot.z + 1.4, Wtot, Htot);
  const rw = Math.max(4, x1 - x0);
  const rh = Math.max(3, y1 - y0);

  // Soft 2.5D shadow
  for (let dy = 1; dy <= rh; dy++) {
    for (let dx = 1; dx <= rw; dx++) {
      blendPx(buf, Wtot, Htot, x0 + dx, y0 + dy, [10, 12, 10], 0.44);
    }
  }
  // Stone foundation border + shingled roof
  fillRect(buf, Wtot, Htot, x0, y0, rw, rh, stoneRgb);
  drawShadedRoof(buf, Wtot, Htot, x0, y0, rw, Math.max(2, rh - 1), roofRgb);
  // Chimney on top-right
  setPx(buf, Wtot, Htot, x0 + rw - 2, y0, shadeRgb(stoneRgb, 0.72));
  // Role color plaque + warm glowing cottage window!
  const [dx, dy] = worldToPx(cot.door.x * 0.35 + cot.x * 0.65, cot.door.z * 0.35 + cot.z * 0.65, Wtot, Htot);
  setPx(buf, Wtot, Htot, dx, dy, signRgb);
  const winCol = mixRgb([120, 105, 76], [255, 218, 120], winGlow);
  setPx(buf, Wtot, Htot, x0 + 1, y0 + rh - 1, winCol);
  if (rw >= 5) setPx(buf, Wtot, Htot, x0 + rw - 2, y0 + rh - 1, winCol);
}

function drawDetailedTree(buf, W, H, wx, wz, speciesIdx) {
  const [cx, cy] = worldToPx(wx, wz, W, H);
  const pr = Math.max(2.0, (1.75 / (WORLD_MAX_X - WORLD_MIN_X)) * W);
  const palettes = [
    { base: [26, 74, 34], hi: [52, 122, 54], lo: [14, 42, 20], trunk: [72, 46, 26] },    // Yew
    { base: [24, 106, 118], hi: [72, 186, 198], lo: [14, 62, 74], trunk: [130, 138, 148] }, // Magic
    { base: [92, 132, 54], hi: [142, 182, 82], lo: [56, 86, 32], trunk: [92, 74, 50] },   // Willow
    { base: [186, 68, 16], hi: [244, 130, 32], lo: [122, 36, 10], trunk: [86, 54, 30] },  // Maple
  ];
  const pal = palettes[speciesIdx % palettes.length];

  // Drop shadow
  for (let dy = -Math.ceil(pr); dy <= Math.ceil(pr); dy++) {
    for (let dx = -Math.ceil(pr); dx <= Math.ceil(pr); dx++) {
      if (dx * dx + dy * dy <= pr * pr) blendPx(buf, W, H, cx + dx + 1, cy + dy + 2, [8, 14, 8], 0.42);
    }
  }
  // Trunk peek below canopy
  setPx(buf, W, H, cx, cy + Math.ceil(pr * 0.85), pal.trunk);
  // Textured leaf canopy (top-left lit, bottom-right shaded, dithered organic edge)
  for (let dy = -Math.ceil(pr); dy <= Math.ceil(pr); dy++) {
    for (let dx = -Math.ceil(pr); dx <= Math.ceil(pr); dx++) {
      const jitter = (hash2(cx + dx, cy + dy) - 0.5) * 0.45;
      const d = Math.hypot(dx, dy) + jitter;
      if (d <= pr) {
        const light = -(dx + dy) / (pr * 2.2);
        let col = pal.base;
        if (light > 0.22) col = pal.hi;
        else if (light < -0.25) col = pal.lo;
        else if (hash2(cx + dx + 17, cy + dy + 31) > 0.72) col = mixRgb(pal.base, pal.hi, 0.55);
        setPx(buf, W, H, cx + dx, cy + dy, col);
      }
    }
  }
}

function buildTerrainCache(W, H, city, weather, timePreset) {
  const buf = new Uint8Array(W * H * 3);
  const waterMask = new Uint8Array(W * H);
  const cid = city.id;
  const grassA = intToRgb(city.grassA);
  const grassB = intToRgb(city.grassB);
  const plazaA = intToRgb(city.plazaA);
  const plazaB = intToRgb(city.plazaB);
  const trimCol = intToRgb(city.trim || city.stone);
  const waterDeep = intToRgb(city.waterDeep);
  const waterShal = intToRgb(city.waterShallow);
  const stone = intToRgb(city.stone);
  const darkStone = intToRgb(city.darkStone);
  const roof = intToRgb(city.roof);
  const banner = intToRgb(city.banner);
  const flag = intToRgb(city.keepFlag || city.banner);
  const wood = [128, 86, 48];
  const snow = [228, 240, 250];
  const firePos = STATIONS.campfire;

  // 1. Organic Textured Ground, Flagstone Curbing & Shoreline Gradients
  for (let py = 0; py < H; py++) {
    for (let px = 0; px < W; px++) {
      const [wx, wz] = pxToWorld(px, py, W, H);
      const n = hash2(px, py);
      const tile = (Math.floor(wx) + Math.floor(wz)) & 1;
      let col = mixRgb(grassA, grassB, tile ? 0.25 + n * 0.45 : 0.55 + n * 0.35);
      let isWater = false;
      let isRoad = false;

      // Subtle wildflower & moss flecks on grass
      if (n > 0.965) {
        col = cid === 'morytania' ? [68, 88, 62] : cid === 'prifddinas' ? [130, 232, 212] : [188, 198, 92];
      }

      if (cid === 'varrock') {
        const inPlaza = Math.abs(wx) < 4.9 && Math.abs(wz - 1.4) < 4.5;
        const onAve =
          (Math.abs(wx) < 1.95 && wz > -12.5 && wz < 11.5) ||
          (Math.abs(wz - 1.5) < 1.65 && Math.abs(wx) < 11.5) ||
          (Math.abs(wz + 2.8) < 1.35 && Math.abs(wx) < 9.5);
        if (inPlaza || onAve) {
          isRoad = true;
          const border =
            (inPlaza && (Math.abs(Math.abs(wx) - 4.75) < 0.35 || Math.abs(Math.abs(wz - 1.4) - 4.35) < 0.35));
          col = border ? trimCol : mixRgb(plazaA, plazaB, ((px + py) & 1) ? 0.3 + n * 0.35 : 0.6 + n * 0.25);
        }
        const dp = Math.hypot(wx - STATIONS.pond.x, wz - STATIONS.pond.z);
        if (dp < 2.95) {
          if (dp > 2.55) { col = stone; }
          else { col = dp > 2.0 ? waterShal : waterDeep; isWater = true; }
        }
      } else if (cid === 'lumbridge') {
        const inRiver = wx > 5.3 && wx < 9.5;
        const onBridge = inRiver && Math.abs(wz + 1.2) < 1.65;
        const inCourt = wx > -10.5 && wx < 5.0 && Math.abs(wz + 1.2) < 4.4;
        const onRoad = (Math.abs(wz + 1.2) < 1.65 && wx > -11.5 && wx < 13.5) || (Math.abs(wx + 2.2) < 1.4 && wz > -10.5 && wz < 10.5);
        if (onBridge) {
          const rail = Math.abs(Math.abs(wz + 1.2) - 1.45) < 0.25;
          col = rail ? [88, 56, 30] : shadeRgb(wood, (px & 1) ? 1.06 : 0.88);
        } else if (inRiver) {
          const bank = wx < 5.85 || wx > 8.95;
          col = bank ? waterShal : waterDeep;
          isWater = true;
        } else if (inCourt || onRoad) {
          isRoad = true;
          col = mixRgb(plazaA, plazaB, ((px + py) & 1) ? 0.3 + n * 0.3 : 0.6 + n * 0.25);
        }
      } else if (cid === 'kourend') {
        const inCenter = Math.abs(wx) <= 4.3 && wz >= -5.6 && wz <= 2.4;
        const inMoat = Math.abs(wx) < 6.8 && wz > -8.0 && wz < 4.8 && !inCenter;
        const onBridge = inMoat && (Math.abs(wx) < 1.45 || Math.abs(wz + 1.6) < 1.45);
        const onCross = (Math.abs(wx) < 1.7 && wz > -13 && wz < 12) || (Math.abs(wz + 1.6) < 1.7 && Math.abs(wx) < 13.5);
        if (onBridge) {
          const rail = Math.abs(Math.abs(wx) - 1.3) < 0.25 || Math.abs(Math.abs(wz + 1.6) - 1.3) < 0.25;
          col = rail ? darkStone : shadeRgb(stone, (px + py) & 1 ? 1.06 : 0.94);
        } else if (inMoat) {
          const edge = Math.abs(wx) > 6.35 || Math.abs(wx) < 4.7 || wz < -7.55 || wz > 4.35;
          col = edge ? waterShal : waterDeep;
          isWater = true;
        } else if (inCenter || onCross) {
          isRoad = true;
          col = mixRgb(plazaA, plazaB, ((px + py) & 1) ? 0.35 + n * 0.3 : 0.65 + n * 0.2);
        }
      } else if (cid === 'prifddinas') {
        const r = Math.hypot(wx, wz);
        const ang = Math.atan2(wz, wx);
        const inLagoon = r > 4.2 && r < 7.6;
        let onStarBridge = false;
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2;
          const da = Math.abs(Math.atan2(Math.sin(ang - a), Math.cos(ang - a)));
          if (da * r < 0.94) onStarBridge = true;
        }
        if (inLagoon && !onStarBridge) {
          col = r < 5.0 || r > 6.8 ? waterShal : waterDeep;
          isWater = true;
        } else if (r <= 4.2 || onStarBridge || (r >= 7.6 && r < 10.9)) {
          isRoad = true;
          const trimRing = Math.abs(r - 4.1) < 0.28 || Math.abs(r - 7.75) < 0.28;
          col = trimRing ? [165, 243, 252] : mixRgb(plazaA, plazaB, n * 0.5);
        }
      } else if (cid === 'morytania') {
        const onCrag = wx < -5.8 && wz < -5.2;
        const inSwamp = (wx < -0.8 && wz > -1.2 && wx > -13.5 && wz < 11.2) || (wx >= -0.8 && wx < 4.2 && wz > 2.2 && wz < 7.4);
        const onBoardwalk = inSwamp && (Math.abs(wx + 2.2) < 1.1 || (Math.abs(wz - 3.2) < 1.0 && wx > -11.4 && wx < 4.4));
        const onRoad = (Math.abs(wx - 1.8) < 1.5 && wz > -11.0 && wz < 4.5) || (Math.abs(wz + 0.6) < 1.4 && wx > -1.5 && wx < 12.5);
        if (onBoardwalk) {
          col = shadeRgb([106, 74, 44], ((px + py) & 1) ? 1.05 : 0.84);
        } else if (inSwamp) {
          col = n > 0.82 ? waterShal : waterDeep;
          isWater = true;
        } else if (onCrag) {
          col = mixRgb([56, 52, 64], [40, 36, 46], n);
        } else if (onRoad) {
          isRoad = true;
          col = mixRgb(plazaA, plazaB, n * 0.6);
        }
      }

      if (isWater) waterMask[py * W + px] = 1;

      // Snow frosting (with warm melted circle around the bonfire) or wet rain darkening
      const dFire = Math.hypot(wx - firePos.x, wz - firePos.z);
      if (weather === 'snow' && !isWater) {
        if (dFire > 3.6) {
          const blend = Math.min(0.86, (dFire - 3.6) * 0.28 + n * 0.12);
          col = mixRgb(col, snow, blend);
        }
      } else if (weather === 'rain' && !isWater) {
        col = shadeRgb(col, isRoad ? 0.82 : 0.86);
      }

      setPx(buf, W, H, px, py, col);
    }
  }

  // 2. Monumental 16-bit City Architecture + Point Lights Registry!
  const lights = []; // { px, py, r, rgb, strength, flicker }
  const addWorldLight = (wx, wz, wr, rgb, strength, flicker = 0) => {
    const [lx, ly] = worldToPx(wx, wz, W, H);
    const pr = Math.max(3, (wr / (WORLD_MAX_X - WORLD_MIN_X)) * W);
    lights.push({ px: lx, py: ly, r: pr, rgb, strength, flicker });
  };
  const wRect = (wx, wz, ww, wd, rgb, shadow = false) => {
    const [x0, y0] = worldToPx(wx - ww / 2, wz - wd / 2, W, H);
    const [x1, y1] = worldToPx(wx + ww / 2, wz + wd / 2, W, H);
    const rw = Math.max(2, x1 - x0);
    const rh = Math.max(2, y1 - y0);
    if (shadow) {
      for (let dy = 1; dy <= rh; dy++) {
        for (let dx = 1; dx <= rw; dx++) blendPx(buf, W, H, x0 + dx, y0 + dy, [10, 12, 12], 0.42);
      }
    }
    fillRect(buf, W, H, x0, y0, rw, rh, rgb);
  };
  const wDisc = (wx, wz, wr, rgb, shadow = false) => {
    const [cx, cy] = worldToPx(wx, wz, W, H);
    const pr = Math.max(1.5, (wr / (WORLD_MAX_X - WORLD_MIN_X)) * W);
    if (shadow) {
      for (let dy = -Math.ceil(pr); dy <= Math.ceil(pr); dy++) {
        for (let dx = -Math.ceil(pr); dx <= Math.ceil(pr); dx++) {
          if (dx * dx + dy * dy <= pr * pr) blendPx(buf, W, H, cx + dx + 1, cy + dy + 1, [10, 12, 12], 0.42);
        }
      }
    }
    fillDisc(buf, W, H, cx, cy, pr, rgb);
  };

  if (cid === 'varrock') {
    const [wx0, wy0] = worldToPx(-12.2, -13.6, W, H);
    const [wx1, wy1] = worldToPx(12.2, -11.4, W, H);
    drawStoneWall(buf, W, H, wx0, wy0, Math.max(6, wx1 - wx0), Math.max(3, wy1 - wy0), stone, darkStone, true);
    // Keep roof + portcullis gate
    const [kx0, ky0] = worldToPx(-3.2, -14.5, W, H);
    const [kx1, ky1] = worldToPx(3.2, -12.4, W, H);
    drawShadedRoof(buf, W, H, kx0, ky0, Math.max(4, kx1 - kx0), Math.max(3, ky1 - ky0), roof);
    wRect(0, -11.6, 2.2, 1.3, [26, 24, 28]);
    // Twin round turrets + blue/gold banners + gatehouse torches
    for (const sx of [-3.6, 3.6]) {
      const [tcx, tcy] = worldToPx(sx, -12.1, W, H);
      drawDetailedTower(buf, W, H, tcx, tcy, Math.max(2.2, (1.85 / (WORLD_MAX_X - WORLD_MIN_X)) * W), stone, roof, flag);
      wRect(sx, -10.5, 0.95, 1.0, banner);
      setPx(buf, W, H, worldToPx(sx, -10.5, W, H)[0], worldToPx(sx, -10.5, W, H)[1], [250, 204, 21]);
    }
    addWorldLight(-2.1, -10.6, 4.2, [255, 180, 64], 0.42, 0.14);
    addWorldLight(2.1, -10.6, 4.2, [255, 180, 64], 0.42, 0.14);
    // Rose planters & striped market stall
    for (const [rx, rz] of [[-4, -0.7], [4, -0.7], [-4, 3.8], [4, 3.8]]) {
      wRect(rx, rz, 1.1, 1.1, stone, true);
      wRect(rx, rz, 0.55, 0.55, [225, 29, 72]);
    }
    const [mx0, my0] = worldToPx(-3.4, 7.0, W, H);
    const [mx1, my1] = worldToPx(-1.0, 8.2, W, H);
    for (let x = mx0; x <= mx1; x++) {
      for (let y = my0; y <= my1; y++) {
        setPx(buf, W, H, x, y, (x & 1) ? [190, 32, 32] : [245, 234, 198]);
      }
    }
  } else if (cid === 'lumbridge') {
    const [wx0, wy0] = worldToPx(-15.0, -9.2, W, H);
    const [wx1, wy1] = worldToPx(-11.4, 6.8, W, H);
    drawStoneWall(buf, W, H, wx0, wy0, Math.max(4, wx1 - wx0), Math.max(8, wy1 - wy0), stone, darkStone, true);
    const [kx0, ky0] = worldToPx(-15.0, -4.4, W, H);
    const [kx1, ky1] = worldToPx(-12.0, 2.0, W, H);
    drawShadedRoof(buf, W, H, kx0, ky0, Math.max(3, kx1 - kx0), Math.max(4, ky1 - ky0), roof);
    for (const tz of [-4.8, 2.4]) {
      const [tcx, tcy] = worldToPx(-11.0, tz, W, H);
      drawDetailedTower(buf, W, H, tcx, tcy, Math.max(2.2, (1.85 / (WORLD_MAX_X - WORLD_MIN_X)) * W), stone, roof, flag);
      wRect(-9.5, tz, 0.85, 1.0, banner);
      addWorldLight(-9.6, tz, 4.2, [255, 186, 72], 0.36, 0.12);
    }
    // SW Church + gold stained glass
    const [cx0, cy0] = worldToPx(-10.6, 7.0, W, H);
    const [cx1, cy1] = worldToPx(-6.2, 12.0, W, H);
    drawStoneWall(buf, W, H, cx0, cy0, Math.max(4, cx1 - cx0), Math.max(4, cy1 - cy0), stone, darkStone, false);
    drawShadedRoof(buf, W, H, cx0 + 1, cy0 + 1, Math.max(3, cx1 - cx0 - 2), Math.max(3, cy1 - cy0 - 2), roof);
    addWorldLight(-8.4, 11.4, 3.8, [254, 224, 110], 0.35, 0.05);
  } else if (cid === 'kourend') {
    const [kx0, ky0] = worldToPx(-3.7, -4.8, W, H);
    const [kx1, ky1] = worldToPx(3.7, 1.6, W, H);
    drawStoneWall(buf, W, H, kx0, ky0, Math.max(6, kx1 - kx0), Math.max(5, ky1 - ky0), stone, darkStone, true);
    drawShadedRoof(buf, W, H, kx0 + 2, ky0 + 1, Math.max(4, kx1 - kx0 - 4), Math.max(3, ky1 - ky0 - 3), roof);
    for (const [tx, tz] of [[-3.4, -4.6], [3.4, -4.6], [-3.4, 1.4], [3.4, 1.4]]) {
      const [tcx, tcy] = worldToPx(tx, tz, W, H);
      drawDetailedTower(buf, W, H, tcx, tcy, Math.max(1.8, (1.4 / (WORLD_MAX_X - WORLD_MIN_X)) * W), darkStone, roof, flag);
    }
    for (const [hx, col] of [[-2.0, [124, 58, 237]], [-1.0, [34, 197, 94]], [0, [249, 115, 22]], [1.0, [6, 182, 212]], [2.0, [220, 38, 38]]]) {
      wRect(hx, 1.9, 0.78, 0.78, col);
    }
    addWorldLight(0, 1.6, 5.2, [168, 85, 247], 0.44, 0.1);
    // SW Shayzien War Tent
    const [tx0, ty0] = worldToPx(-12.6, 6.2, W, H);
    const [tx1, ty1] = worldToPx(-9.8, 8.6, W, H);
    drawShadedRoof(buf, W, H, tx0, ty0, Math.max(4, tx1 - tx0), Math.max(3, ty1 - ty0), [185, 28, 28]);
  } else if (cid === 'prifddinas') {
    const [scx, scy] = worldToPx(0, -0.4, W, H);
    drawDetailedTower(buf, W, H, scx, scy, Math.max(2.6, (2.45 / (WORLD_MAX_X - WORLD_MIN_X)) * W), stone, [56, 212, 236], [254, 240, 138]);
    addWorldLight(0, -0.4, 7.0, [103, 232, 249], 0.52, 0.08);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      const px3 = Math.cos(a) * 10.2;
      const pz3 = Math.sin(a) * 10.2;
      wDisc(px3, pz3, 1.05, [45, 212, 191], true);
      wDisc(px3, pz3, 0.48, [224, 242, 254]);
      addWorldLight(px3, pz3, 3.6, [45, 212, 191], 0.34, 0.06);
    }
  } else if (cid === 'morytania') {
    const [vx0, vy0] = worldToPx(-13.0, -12.2, W, H);
    const [vx1, vy1] = worldToPx(-6.2, -6.6, W, H);
    drawStoneWall(buf, W, H, vx0, vy0, Math.max(6, vx1 - vx0), Math.max(5, vy1 - vy0), darkStone, [34, 30, 42], true);
    drawShadedRoof(buf, W, H, vx0 + 1, vy0 + 1, Math.max(4, vx1 - vx0 - 2), Math.max(3, vy1 - vy0 - 2), roof);
    wRect(-9.6, -6.6, 1.8, 0.75, [239, 68, 68]);
    addWorldLight(-9.6, -6.4, 5.4, [239, 68, 68], 0.56, 0.08);
    // Boardwalk ecto-lanterns + Barrows mounds
    for (const [lx, lz] of [[-2.2, 0.4], [-2.2, 6.2], [-7.2, 3.2], [1.8, 3.2]]) {
      addWorldLight(lx, lz, 3.2, [74, 222, 128], 0.38, 0.14);
    }
    wDisc(4.8, 9.6, 2.0, [44, 56, 40], true);
    wDisc(8.8, 9.2, 1.7, [44, 56, 40], true);
    for (const [gx, gz] of [[3.2, 7.4], [6.6, 8.2], [-4.4, -3.6]]) {
      wRect(gx, gz, 0.85, 0.85, [92, 88, 102], true);
    }
  }

  // 3. Detailed Hero Cottages (4 color-coded homes with lit windows!)
  const cottageColors = [[230, 126, 34], [34, 197, 94], [56, 189, 248], [168, 85, 247]];
  ACTIVE_LAYOUT.cottages.forEach((cot, idx) => {
    drawDetailedCottage(buf, W, H, cot, W, H, stone, roof, cottageColors[idx % 4], timePreset.windowGlow);
    if (timePreset.windowGlow > 0.4) {
      addWorldLight(cot.door.x, cot.door.z, 3.2, [255, 206, 108], 0.24 * timePreset.windowGlow, 0.04);
    }
  });

  // 4. Detailed Stations: Smithy, Mine, Rune Altar, Combat Ring, Dock & Trees!
  const [sx0, sy0] = worldToPx(STATIONS.anvil.x - 1.8, STATIONS.anvil.z - 1.3, W, H);
  const [sx1, sy1] = worldToPx(STATIONS.anvil.x + 1.8, STATIONS.anvil.z + 1.3, W, H);
  drawShadedRoof(buf, W, H, sx0, sy0, Math.max(4, sx1 - sx0), Math.max(3, sy1 - sy0), roof);
  wRect(STATIONS.anvil.x - 0.85, STATIONS.anvil.z - 0.45, 1.0, 0.9, intToRgb(city.fireOuter));
  wRect(STATIONS.anvil.x + 0.65, STATIONS.anvil.z + 0.2, 0.9, 0.8, [108, 118, 134]);
  addWorldLight(STATIONS.anvil.x - 0.85, STATIONS.anvil.z - 0.45, 4.4, intToRgb(city.fireMid), 0.48, 0.16);

  wDisc(STATIONS.mine.x, STATIONS.mine.z, 1.8, [94, 100, 112], true);
  wDisc(STATIONS.mine.x - 0.65, STATIONS.mine.z - 0.45, 0.62, [56, 189, 248]);
  wDisc(STATIONS.mine.x + 0.85, STATIONS.mine.z + 0.3, 0.55, [34, 197, 94]);
  wDisc(STATIONS.mine.x - 0.2, STATIONS.mine.z + 0.75, 0.48, [245, 158, 11]);
  addWorldLight(STATIONS.mine.x, STATIONS.mine.z, 3.4, [56, 189, 248], 0.26, 0.05);

  wDisc(STATIONS.altar.x, STATIONS.altar.z, 2.2, stone, true);
  wDisc(STATIONS.altar.x, STATIONS.altar.z, 1.45, darkStone);
  wDisc(STATIONS.altar.x, STATIONS.altar.z, 0.95, intToRgb(city.altar));
  addWorldLight(STATIONS.altar.x, STATIONS.altar.z, 4.8, intToRgb(city.altar), 0.48, 0.1);

  wDisc(STATIONS.combat.x, STATIONS.combat.z, 2.0, [182, 149, 98]);
  wDisc(STATIONS.combat.x, STATIONS.combat.z, 1.6, [196, 164, 112]);

  wRect(STATIONS.pond.x + 1.4, STATIONS.pond.z, 1.9, 0.95, wood, true);

  ACTIVE_LAYOUT.treeCenters.forEach(([tx, tz], i) => {
    drawDetailedTree(buf, W, H, tx, tz, i);
  });

  // 5. Apply Time-of-Day Ambient Lighting Multiplier onto base terrain!
  const [mr, mg, mb] = timePreset.mult;
  for (let i = 0; i < buf.length; i += 3) {
    buf[i] = clamp255(buf[i] * mr);
    buf[i + 1] = clamp255(buf[i + 1] * mg);
    buf[i + 2] = clamp255(buf[i + 2] * mb);
  }

  // Register central Bonfire dynamic light (strongest warm/city-colored light pool!)
  addWorldLight(STATIONS.campfire.x, STATIONS.campfire.z, 6.4, intToRgb(city.fireMid), 0.65, 0.18);

  // Bake static portion of point lights into terrain cache for lightning-fast per-frame rendering
  for (const L of lights) {
    addLight(buf, W, H, L.px, L.py, L.r, L.rgb, L.strength * timePreset.lightBoost);
  }

  return { rgb: buf, waterMask, lights };
}

function drawSpriteHero(buf, W, H, ag, t) {
  const [px, py] = worldToPx(ag.x, ag.z, W, H);
  const walking = Math.hypot(ag.tx - ag.x, ag.tz - ag.z) > 0.25;
  const bob = walking ? (Math.sin(t * 10 + ag.idx) > 0 ? -1 : 0) : 0;
  const body = ag.rgb;
  const hi = shadeRgb(body, 1.38);
  const lo = shadeRgb(body, 0.66);
  const skin = [238, 196, 158];
  const boots = [38, 30, 24];

  // Ground contact shadow
  blendPx(buf, W, H, px - 1, py + 2, [0, 0, 0], 0.55);
  blendPx(buf, W, H, px, py + 2, [0, 0, 0], 0.65);
  blendPx(buf, W, H, px + 1, py + 2, [0, 0, 0], 0.55);

  // Walking legs
  const step = walking ? (Math.sin(t * 10 + ag.idx) > 0 ? 1 : 0) : 0;
  setPx(buf, W, H, px - 1, py + 1 - step, boots);
  setPx(buf, W, H, px + 1, py + 1 - (walking ? 1 - step : 0), boots);

  // Role-distinct armor/robes + trim
  fillRect(buf, W, H, px - 1, py - 1 + bob, 3, 2, body);
  setPx(buf, W, H, px - 1, py + bob, lo);
  setPx(buf, W, H, px, py - 1 + bob, hi);

  // Head + Class-specific headgear!
  setPx(buf, W, H, px, py - 2 + bob, skin);
  if (ag.archetype === 'wizard') {
    // Pointed arcane wizard hat!
    setPx(buf, W, H, px - 1, py - 3 + bob, body);
    setPx(buf, W, H, px, py - 3 + bob, hi);
    setPx(buf, W, H, px + 1, py - 3 + bob, body);
    setPx(buf, W, H, px, py - 4 + bob, [250, 204, 21]);
  } else if (ag.archetype === 'knight') {
    // Rune full helm + kite shield
    setPx(buf, W, H, px, py - 3 + bob, [125, 211, 252]);
    setPx(buf, W, H, px - 2, py - 1 + bob, [56, 189, 248]);
    setPx(buf, W, H, px - 2, py + bob, [14, 116, 144]);
  } else if (ag.archetype === 'ranger') {
    // Robin hood / green ranger coif
    setPx(buf, W, H, px, py - 3 + bob, [74, 222, 128]);
    setPx(buf, W, H, px + 1, py - 3 + bob, [250, 204, 21]);
  } else {
    // Smith helmet/hair + trimmed skillcape highlight
    setPx(buf, W, H, px, py - 3 + bob, [251, 146, 60]);
    setPx(buf, W, H, px - 1, py - 1 + bob, [250, 204, 21]);
  }

  // Animated tool/weapon swing!
  const sw = Math.sin(t * 7 + ag.idx) > 0 ? -1 : 0;
  if (ag.anim === 'smith') {
    setPx(buf, W, H, px + 2, py - 1 + sw, [190, 198, 210]);
    setPx(buf, W, H, px + 2, py - 2 + sw, [251, 146, 60]);
  } else if (ag.anim === 'mine') {
    setPx(buf, W, H, px + 2, py - 1 + sw, [125, 211, 252]);
    setPx(buf, W, H, px + 3, py - 2 + sw, [56, 189, 248]);
  } else if (ag.anim === 'attack') {
    setPx(buf, W, H, px + 2, py - 1 + sw, [248, 113, 113]);
    setPx(buf, W, H, px + 3, py - 2 + sw, [254, 226, 226]);
  } else if (ag.anim === 'chop') {
    setPx(buf, W, H, px + 2, py - 1 + sw, [163, 230, 53]);
  } else if (ag.anim === 'fish') {
    setPx(buf, W, H, px + 2, py - 1, [160, 116, 66]);
    setPx(buf, W, H, px + 3, py, [186, 230, 253]);
  } else if (ag.anim === 'cast') {
    setPx(buf, W, H, px + 2, py - 2 + sw, [216, 180, 254]);
    setPx(buf, W, H, px - 2, py - 2 - sw, [192, 132, 252]);
  }
}

function drawBossSprite(buf, W, H, t) {
  if (!boss.active) return;
  const [px, py] = worldToPx(boss.spot.x, boss.spot.z, W, H);
  const col = strToRgb(boss.def.color);
  const hi = shadeRgb(col, 1.35);
  const lo = shadeRgb(col, 0.62);
  const bob = Math.sin(t * 4.5) > 0 ? -1 : 0;

  // Aura glow + dark ground shadow
  addLight(buf, W, H, px, py, 5, col, 0.35);
  for (let dx = -2; dx <= 2; dx++) blendPx(buf, W, H, px + dx, py + 2, [0, 0, 0], 0.6);

  // Boss body + horns/crown
  fillRect(buf, W, H, px - 2, py - 2 + bob, 5, 4, col);
  fillRect(buf, W, H, px - 2, py + 1 + bob, 5, 1, lo);
  fillRect(buf, W, H, px - 1, py - 4 + bob, 3, 2, hi);
  setPx(buf, W, H, px - 2, py - 4 + bob, [254, 240, 138]);
  setPx(buf, W, H, px + 2, py - 4 + bob, [254, 240, 138]);
  // Glowing eyes
  setPx(buf, W, H, px - 1, py - 3 + bob, [255, 255, 110]);
  setPx(buf, W, H, px + 1, py - 3 + bob, [255, 255, 110]);

  if (boss.def.id === 'elvarg') {
    const wy = Math.sin(t * 8) > 0 ? -2 : 0;
    fillRect(buf, W, H, px - 5, py - 2 + wy, 3, 2, [220, 38, 38]);
    fillRect(buf, W, H, px + 3, py - 2 + wy, 3, 2, [220, 38, 38]);
    setPx(buf, W, H, px - 5, py - 3 + wy, [251, 146, 60]);
    setPx(buf, W, H, px + 5, py - 3 + wy, [251, 146, 60]);
  }
}

function drawCritters(buf, W, H, t) {
  const cid = curCity.id;
  for (let i = 0; i < critters.length; i++) {
    const cr = critters[i];
    const [px, py] = worldToPx(cr.x, cr.z, W, H);
    if (cid === 'varrock') {
      // Iconic Varrock Stray Dog + pigeons
      if (i === 0) {
        setPx(buf, W, H, px, py, [180, 142, 98]);
        setPx(buf, W, H, px + 1, py, [156, 118, 78]);
        setPx(buf, W, H, px - 1, py - 1, [180, 142, 98]);
      } else {
        setPx(buf, W, H, px, py, [215, 218, 224]);
      }
    } else if (cid === 'lumbridge') {
      // Lumbridge Cows & Chickens!
      setPx(buf, W, H, px, py, [242, 240, 234]);
      setPx(buf, W, H, px + 1, py, i === 0 ? [58, 46, 38] : [235, 230, 220]);
    } else if (cid === 'prifddinas') {
      // Fluttering Crystal Implings!
      const bob = Math.sin(t * 9 + i * 2) > 0 ? -1 : 0;
      setPx(buf, W, H, px, py + bob, [103, 232, 249]);
      setPx(buf, W, H, px - 1, py + bob, [254, 240, 138]);
    } else if (cid === 'morytania') {
      // Ghostly swamp wisps / bats
      const bob = Math.sin(t * 7 + i * 2) > 0 ? -1 : 0;
      setPx(buf, W, H, px, py + bob, i === 0 ? [74, 222, 128] : [168, 85, 247]);
    } else {
      // Kourend patrolling guards
      setPx(buf, W, H, px, py, [148, 163, 184]);
      setPx(buf, W, H, px, py - 1, [124, 58, 237]);
    }
  }
}

function renderFrame(t) {
  const cols = Math.max(56, process.stdout.columns || 114);
  const rows = Math.max(18, process.stdout.rows || 34);

  const sidebarW = showSidebar && cols >= 88 ? Math.min(36, Math.max(30, Math.floor(cols * 0.29))) : 0;
  const mapCols = Math.max(30, cols - (sidebarW > 0 ? sidebarW + 1 : 0));
  const logRows = rows >= 24 ? 4 : 2;
  const mapRows = Math.max(10, rows - 3 - logRows); // 1 header + mapRows + 1 log-border + logRows + 1 footer
  const W = mapCols;
  const H = mapRows * 2;

  const weather = WEATHERS[weatherIdx];
  const timePreset = TIMES[timeIdx];
  const key = `${curCity.id}|${W}x${H}|${weather}|${timePreset.id}`;
  if (terrainCacheKey !== key || !terrainCache) {
    terrainCache = buildTerrainCache(W, H, curCity, weather, timePreset);
    terrainCacheKey = key;
  }

  const buf = new Uint8Array(terrainCache.rgb);
  const waterMask = terrainCache.waterMask;

  // 1. Animated Water Wave Glints (gentle quantized cadence so row-diff stays lean)
  const waveShift = Math.floor(t * 2.0);
  for (let py = 0; py < H; py++) {
    for (let px = 0; px < W; px++) {
      if (waterMask[py * W + px] && ((px + py * 3 + waveShift) % 19 === 0) && hash2(px, py) > 0.65) {
        blendPx(buf, W, H, px, py, [224, 248, 255], 0.42);
      }
    }
  }

  // 2. Flickering Dynamic Bonfire + City-Colored Flame Tongue + Warm Pulse!
  const [fx, fy] = worldToPx(STATIONS.campfire.x, STATIONS.campfire.z, W, H);
  const fOut = intToRgb(curCity.fireOuter);
  const fMid = intToRgb(curCity.fireMid);
  const fCore = intToRgb(curCity.fireCore);
  const firePhase = Math.floor(t * 2.6) % 3;
  const pulse = [0.06, 0.14, 0.2][firePhase];
  addLight(buf, W, H, fx, fy, Math.max(4, Math.min(8, W * 0.09)), fMid, pulse);
  fillDisc(buf, W, H, fx, fy, 2.3, [74, 48, 26]);
  fillDisc(buf, W, H, fx, fy - 0.5, 1.6, fOut);
  setPx(buf, W, H, fx, fy - 1 - (Math.floor(t * 6) % 2), fMid);
  setPx(buf, W, H, fx + (Math.sin(t * 8) > 0 ? 1 : -1), fy - 1, fMid);
  setPx(buf, W, H, fx, fy - 0.5, fCore);
  const sparkY = fy - 2 - (Math.floor(t * 5.5) % 4);
  const sparkX = fx + Math.round(Math.sin(t * 4) * 1.3);
  setPx(buf, W, H, sparkX, sparkY, fCore);

  // 3. Context Scribe's Desk & Growing Scroll Stack!
  const [dx, dy] = worldToPx(ACTIVE_LAYOUT.contextDesk.x, ACTIVE_LAYOUT.contextDesk.z, W, H);
  fillRect(buf, W, H, dx - 1, dy, 3, 2, [118, 76, 40]);
  const stackH = Math.min(7, Math.ceil((contextPct / 100) * 7));
  for (let s = 0; s < stackH; s++) {
    const sway = contextPct >= 80 && s >= 4 ? (Math.sin(t * 6) > 0 ? 1 : 0) : 0;
    const pCol = s % 3 === 0 ? [246, 236, 204] : s % 3 === 1 ? [226, 206, 162] : [148, 88, 48];
    setPx(buf, W, H, dx + sway, dy - 1 - s, pCol);
    setPx(buf, W, H, dx + 1 + sway, dy - 1 - s, pCol);
  }
  if (contextPct >= 72) {
    setPx(buf, W, H, dx - 2, dy + 1, [244, 232, 198]);
    setPx(buf, W, H, dx + 2, dy + 1, [244, 232, 198]);
  }
  if (contextPct >= 80 && Math.floor(t * 4) % 2 === 0) {
    setPx(buf, W, H, dx, dy - 2 - stackH, [239, 68, 68]);
    setPx(buf, W, H, dx + 1, dy - 2 - stackH, [254, 202, 202]);
  }

  // 4. Magic Tree Sparkles + Chimney Smoke + Ambient City Wildlife
  ACTIVE_LAYOUT.treeCenters.forEach(([tx, tz], i) => {
    if (i === 1) {
      const [mx, my] = worldToPx(tx, tz, W, H);
      const a = t * 2.4 + i;
      setPx(buf, W, H, mx + Math.cos(a) * 2.2, my + Math.sin(a) * 1.6, [125, 249, 255]);
      setPx(buf, W, H, mx - Math.cos(a) * 1.8, my - Math.sin(a) * 1.2, [224, 242, 254]);
    }
  });
  const agList = getAgentList();
  for (const ag of agList) {
    if (ag.anim === 'sleep') {
      const cot = ACTIVE_LAYOUT.cottages[ag.idx % ACTIVE_LAYOUT.cottages.length];
      const [cx, cy] = worldToPx(cot.x, cot.z, W, H);
      const puff = Math.floor(t * 2.5 + ag.idx) % 4;
      blendPx(buf, W, H, cx + 1, cy - 2 - puff, [230, 232, 240], 0.78);
    }
  }
  drawCritters(buf, W, H, t);

  // 5. Boss + Loot + Hero Sprites + Sparks + Messenger Owls
  drawBossSprite(buf, W, H, t);
  if (boss.lootTimer > 0) {
    const [lx, ly] = worldToPx(boss.lootSpot.x, boss.lootSpot.z, W, H);
    addLight(buf, W, H, lx, ly, 4, [250, 204, 21], 0.45);
    fillDisc(buf, W, H, lx, ly, 1.3, [250, 204, 21]);
    setPx(buf, W, H, lx, ly - 1 - (Math.floor(t * 6) % 2), [254, 249, 195]);
  }
  for (const ag of agList) drawSpriteHero(buf, W, H, ag, t);
  for (const sp of sparks) {
    const [sx, sy] = worldToPx(sp.x, sp.z, W, H);
    blendPx(buf, W, H, sx, sy, sp.rgb, Math.min(1, sp.ttl / 0.4));
  }
  for (const owl of owls) {
    const ox = owl.fx + (owl.tx - owl.fx) * owl.t;
    const oz = owl.fz + (owl.tz - owl.fz) * owl.t - Math.sin(owl.t * Math.PI) * 2.6;
    const [px, py] = worldToPx(ox, oz, W, H);
    setPx(buf, W, H, px, py, [254, 240, 138]);
    const flap = Math.sin(t * 18) > 0 ? 1 : 0;
    setPx(buf, W, H, px - 1, py - flap, [245, 225, 185]);
    setPx(buf, W, H, px + 1, py - flap, [245, 225, 185]);
  }

  // 6. Weather Particles (Snow / Rain)
  if (weather === 'snow' || weather === 'rain') {
    const count = weather === 'snow' ? 24 : 30;
    for (let i = 0; i < count; i++) {
      const px = Math.floor(((i * 37.3 + t * (weather === 'snow' ? 2.0 : -5.5)) % W + W) % W);
      const py = Math.floor(((i * 19.7 + t * (weather === 'snow' ? 4.5 : 16)) % H + H) % H);
      setPx(buf, W, H, px, py, weather === 'snow' ? [242, 248, 255] : [147, 197, 253]);
    }
  }

  // 7. Smart Collision-Free Label Placer (zero overlapping badges!)
  const overlays = new Map();
  const occupiedRows = new Map(); // row -> Array<[c0, c1]>

  function canPlace(row, c0, c1) {
    if (row < 0 || row >= mapRows) return false;
    const spans = occupiedRows.get(row);
    if (!spans) return true;
    for (const [a, b] of spans) {
      if (c0 <= b + 1 && c1 >= a - 1) return false;
    }
    return true;
  }

  function stampLabelSmart(col, prefRow, text, fgRgb, bgRgb = [22, 18, 14]) {
    const len = text.length;
    const c0 = Math.max(0, Math.min(mapCols - len, Math.round(col - len / 2)));
    const c1 = c0 + len - 1;
    let chosen = -1;
    for (const dr of [0, -1, 1, -2, 2, -3, 3]) {
      if (canPlace(prefRow + dr, c0, c1)) {
        chosen = prefRow + dr;
        break;
      }
    }
    if (chosen === -1) return;
    if (!occupiedRows.has(chosen)) occupiedRows.set(chosen, []);
    occupiedRows.get(chosen).push([c0, c1]);
    for (let i = 0; i < len; i++) {
      overlays.set(`${c0 + i},${chosen}`, { ch: text[i], fgRgb, bgRgb });
    }
  }

  // Priority 1: Boss nameplate + HP bar
  if (boss.active) {
    const [bx, by] = worldToPx(boss.spot.x, boss.spot.z, W, H);
    const bRow = Math.max(0, Math.floor(by / 2) - 3);
    const bars = Math.round((boss.hp / 100) * 6);
    const hpStr = `${boss.def.name.split(' ')[0]} [${'█'.repeat(bars)}${'░'.repeat(6 - bars)}]`;
    stampLabelSmart(bx, bRow, hpStr, [254, 202, 202], [127, 29, 29]);
  }

  // Priority 2: Context Stack alert badge
  if (contextPct >= 60) {
    const warn = contextPct >= 80;
    const cRow = Math.max(0, Math.floor(dy / 2) - 2);
    stampLabelSmart(
      dx,
      cRow,
      warn ? `CTX ${contextPct}% /compact!` : `CTX ${contextPct}%`,
      warn ? [255, 255, 0] : [253, 224, 71],
      warn ? [153, 27, 27] : [58, 42, 18]
    );
  }

  // Priority 3: Hero nametags + live icons
  const iconMap = {
    smith: '#', mine: '*', cast: '+', attack: 'X', chop: '^', fish: '~', sleep: 'zZ', permission: '!', idle: '.',
  };
  for (const ag of agList) {
    const [px, py] = worldToPx(ag.x, ag.z, W, H);
    const charRow = Math.floor(py / 2);
    const isSel = selectedAgentIdx >= 0 && agList[selectedAgentIdx]?.id === ag.id;
    const icon = iconMap[ag.anim] || '.';
    const tag = `${isSel ? '>' : ''}${ag.shortName} ${icon}`;
    const prefRow = charRow + 2 < mapRows ? charRow + 2 : Math.max(0, charRow - 2);
    stampLabelSmart(px, prefRow, tag, isSel ? [255, 255, 0] : ag.rgb, isSel ? [58, 44, 22] : [20, 17, 13]);
    if (ag.anim === 'permission') {
      stampLabelSmart(px, Math.max(0, charRow - 2), '! APPROVE !', [255, 255, 0], [153, 27, 27]);
    }
  }

  // Priority 4: Optional landmark labels (Key: L)
  if (showLandmarks) {
    for (const stKey of ['anvil', 'mine', 'altar', 'pond', 'campfire']) {
      const st = STATIONS[stKey];
      const [lx, ly] = worldToPx(st.x, st.z, W, H);
      stampLabelSmart(lx, Math.floor(ly / 2) + 1, st.name.split(' ')[0], [210, 198, 172], [28, 24, 18]);
    }
  }

  // Priority 5: Floating XP drops & hitsplats
  for (const ft of floatingTexts) {
    const [fx2, fy2] = worldToPx(ft.x, ft.z, W, H);
    const drift = Math.round((1 - ft.ttl / ft.maxTtl) * 2);
    stampLabelSmart(fx2, Math.max(0, Math.floor(fy2 / 2) - drift), ft.text, ft.rgb, ft.bgRgb || [18, 15, 12]);
  }

  // 8. Convert Pixel Buffer + Overlays to Truecolor Half-Block Rows
  const mapLines = [];
  for (let row = 0; row < mapRows; row++) {
    let line = '';
    const yTop = row * 2;
    const yBot = yTop + 1;
    let lastFg = '';
    let lastBg = '';
    for (let col = 0; col < mapCols; col++) {
      const ov = overlays.get(`${col},${row}`);
      if (ov) {
        const fKey = `${ov.fgRgb[0]},${ov.fgRgb[1]},${ov.fgRgb[2]}`;
        const bKey = `${ov.bgRgb[0]},${ov.bgRgb[1]},${ov.bgRgb[2]}`;
        if (fKey !== lastFg) { line += fg(...ov.fgRgb); lastFg = fKey; }
        if (bKey !== lastBg) { line += bg(...ov.bgRgb); lastBg = bKey; }
        line += ov.ch;
        continue;
      }
      const oT = (yTop * W + col) * 3;
      const oB = (yBot * W + col) * 3;
      const fKey = `${buf[oT]},${buf[oT + 1]},${buf[oT + 2]}`;
      const bKey = `${buf[oB]},${buf[oB + 1]},${buf[oB + 2]}`;
      if (fKey !== lastFg) { line += fg(buf[oT], buf[oT + 1], buf[oT + 2]); lastFg = fKey; }
      if (bKey !== lastBg) { line += bg(buf[oB], buf[oB + 1], buf[oB + 2]); lastBg = bKey; }
      line += '▀';
    }
    mapLines.push(line + RESET);
  }

  // 9. Framed Authentic OSRS Sidebar (Roster / Skills w/ XP bars / Quest Loop)
  const sideLines = [];
  if (sidebarW > 0) {
    const sw = sidebarW;
    const panelBg = bg(32, 26, 19);
    const hdrBg = bg(44, 36, 26);
    const gold = fg(250, 204, 21);
    const cream = fg(236, 222, 192);
    const muted = fg(156, 140, 114);
    const border = fg(116, 94, 62);
    const green = fg(74, 222, 128);
    const red = fg(248, 113, 113);
    const rowLine = (content, rowBg = panelBg) => `${rowBg}${padAnsi(content, sw)}${RESET}`;
    const sepLine = () => rowLine(`${border}${'─'.repeat(sw)}`);

    // Tab strip
    const tRos = sidebarTab === 'roster' ? `${BOLD}${gold}[ROSTER]${RESET}${hdrBg}` : `${muted}Roster`;
    const tSki = sidebarTab === 'skills' ? `${BOLD}${gold}[SKILLS]${RESET}${hdrBg}` : `${muted}Skills`;
    const tQst = sidebarTab === 'quest' ? `${BOLD}${gold}[QUEST]${RESET}${hdrBg}` : `${muted}Quest`;
    sideLines.push(rowLine(` ${tRos} ${tSki} ${tQst}`, hdrBg));
    sideLines.push(sepLine());

    if (sidebarTab === 'roster') {
      sideLines.push(rowLine(` ${gold}REALM:${cream} ${curCity.name}`));
      sideLines.push(rowLine(` ${muted} ${curCity.subtitle.replace(/·/g, '-')}`));
      sideLines.push(sepLine());
      sideLines.push(rowLine(` ${gold}SQUAD (${agList.length})${muted}  [1-4 / Tab]`));
      agList.forEach((ag, i) => {
        const sel = selectedAgentIdx === i;
        const dot = fg(...ag.rgb) + '*';
        const nm = sel ? `${BOLD}${gold}${ag.name}` : `${cream}${ag.name}`;
        const badge = ag.status === 'permission' ? `${red} [!]` : `${muted} L${ag.level}`;
        sideLines.push(rowLine(` ${sel ? gold + '>' : ' '}${dot} ${nm}${badge}`));
        sideLines.push(rowLine(`    ${muted}${ag.label.slice(0, sw - 5)}`));
      });
      sideLines.push(sepLine());
      // RuneLite-style Status Bars (Context Stack + Active Boss)
      const ctxCol = contextPct >= 80 ? red : contextPct >= 60 ? gold : green;
      const barW = Math.max(10, Math.min(16, sw - 16));
      const fillC = Math.round((contextPct / 100) * barW);
      sideLines.push(rowLine(` ${gold}CONTEXT STACK  ${ctxCol}${contextPct}%`));
      sideLines.push(rowLine(` ${ctxCol}[${'█'.repeat(fillC)}${'░'.repeat(barW - fillC)}]${contextPct >= 80 ? ' /compact!' : ''}`));
      if (boss.active) {
        sideLines.push(sepLine());
        const bFill = Math.round((boss.hp / 100) * barW);
        sideLines.push(rowLine(` ${red}[BOSS] ${boss.def.name.slice(0, Math.max(8, sw - 10))}`));
        sideLines.push(rowLine(` ${red}[${'█'.repeat(bFill)}${'░'.repeat(barW - bFill)}] ${boss.hp}%`));
        sideLines.push(rowLine(` ${muted}@ ${boss.spot.name.slice(0, sw - 4)}`));
      }
    } else if (sidebarTab === 'skills') {
      const selAg = selectedAgentIdx >= 0 ? agList[selectedAgentIdx] : null;
      const map = selAg ? getAgentSkillMap(selAg.id) : squadSkills;
      const owner = selAg ? `${selAg.name}'s Skills` : 'Squad Skills (All)';
      sideLines.push(rowLine(` ${BOLD}${gold}${owner}`));
      sideLines.push(rowLine(` ${muted}1-4 Hero | 0 Squad`));
      sideLines.push(sepLine());
      let totalLvl = 0;
      let totalXp = 0;
      for (const s of SKILL_DEFS) {
        const xp = map[s.id] || 0;
        const lvl = xpToLvl(xp);
        totalLvl += lvl;
        totalXp += xp;
        const f0 = Math.pow(lvl - 1, 2) * 24;
        const f1 = Math.pow(lvl, 2) * 24;
        const pct = lvl >= 99 ? 1 : Math.min(1, Math.max(0, (xp - f0) / Math.max(1, f1 - f0)));
        const prog = Math.round(pct * 5);
        const namePad = s.id.slice(0, 10).padEnd(10, ' ');
        sideLines.push(
          rowLine(` ${fg(...s.rgb)}${s.icon} ${cream}${namePad} ${gold}${String(lvl).padStart(2, ' ')} ${fg(...s.rgb)}${'█'.repeat(prog)}${muted}${'░'.repeat(5 - prog)}`)
        );
      }
      sideLines.push(sepLine());
      sideLines.push(rowLine(` ${gold}Total Lvl: ${totalLvl}  ${muted}${totalXp} XP`));
      sideLines.push(rowLine(` ${muted}Completed Loops: ${gold}${completedLoops}`));
    } else {
      sideLines.push(rowLine(` ${BOLD}${gold}SWE SECURITY QUEST`));
      sideLines.push(rowLine(` ${muted}Loops Completed: ${gold}${completedLoops}`));
      sideLines.push(sepLine());
      for (const q of questSteps) {
        const mark = q.done ? `${green}[x]` : `${muted}[ ]`;
        const colQ = q.done ? green : cream;
        sideLines.push(rowLine(` ${mark} ${colQ}${q.label.slice(0, sw - 6)}`));
      }
      sideLines.push(sepLine());
      sideLines.push(rowLine(` ${gold}ATMOSPHERE`));
      sideLines.push(rowLine(` ${cream}Time: ${gold}${timePreset.label}  ${cream}Weather: ${gold}${weather.toUpperCase()}`));
      sideLines.push(rowLine(` ${muted}Press T (Time) / W (Weather)`));
    }

    while (sideLines.length < mapRows) sideLines.push(rowLine(''));
  }

  // 10. OSRS Header + Bordered Chatbox + Footer (100% single-cell safe!)
  const totalXpAll = Object.values(squadSkills).reduce((a, b) => a + b, 0);
  const statusPill = demoMode
    ? `${bg(120, 53, 15)}${fg(254, 240, 138)} DEMO `
    : connected
      ? `${bg(20, 83, 45)}${fg(134, 239, 172)} LIVE :${PORT} `
      : `${bg(127, 29, 29)}${fg(254, 202, 202)} CONNECTING `;
  const ctxHeaderCol = contextPct >= 80 ? fg(248, 113, 113) : contextPct >= 60 ? fg(250, 204, 21) : fg(134, 239, 172);
  const hdrBg = bg(44, 35, 24);
  const sep = `${fg(116, 94, 62)}│${hdrBg}`;
  const header = `${hdrBg}${padAnsi(
    ` ${BOLD}${fg(250, 204, 21)}GIELINORCODE${RESET}${hdrBg} ${sep} ${fg(125, 211, 252)}${curCity.name}${hdrBg} ${sep} ${fg(253, 224, 71)}${timePreset.label}${hdrBg} ${sep} ${fg(214, 198, 165)}${weather.toUpperCase()}${hdrBg} ${sep} ${ctxHeaderCol}CTX ${contextPct}%${hdrBg} ${sep} ${fg(250, 204, 21)}XP ${totalXpAll}${hdrBg} ${sep} ${statusPill}${RESET}${hdrBg}`,
    cols
  )}${RESET}`;

  const logBorderTitle = `─ ACTIVITY LOG `;
  const logBorder = `${bg(24, 20, 15)}${fg(116, 94, 62)}${padAnsi(
    `${logBorderTitle}${'─'.repeat(Math.max(0, cols - logBorderTitle.length))}`,
    cols
  )}${RESET}`;

  const logOut = [];
  const visibleLogs = chatLog.slice(-logRows);
  for (let i = 0; i < logRows; i++) {
    const entry = visibleLogs[i];
    const txt = entry
      ? ` ${fg(148, 132, 108)}[${entry.ts}] ${fg(...entry.rgb)}${entry.msg}`
      : ` ${fg(120, 108, 90)}Listening for OpenCode / Antigravity on 127.0.0.1:${PORT} (press D for demo, T for sunset/night)`;
    logOut.push(`${bg(24, 20, 15)}${padAnsi(txt, cols)}${RESET}`);
  }

  const fBg = bg(48, 39, 28);
  const hk = (k, lbl) => `${fg(250, 204, 21)}[${k}]${fg(226, 214, 190)}${lbl} `;
  const footer = `${fBg}${padAnsi(
    ` ${hk('C', 'City')}${hk('T', 'Time')}${hk('W', 'Weather')}${hk('S', 'Tab')}${hk('1-4', 'Hero')}${hk('L', 'Lbl')}${hk('D', 'Demo')}${hk('B', 'Boss')}${hk('X', 'Ctx')}${hk('I', 'Panel')}${hk('Q', 'Quit')}`,
    cols
  )}${RESET}`;

  const lines = [header];
  for (let r = 0; r < mapRows; r++) {
    if (sidebarW > 0) {
      lines.push(`${mapLines[r]}${bg(24, 20, 15)}${fg(116, 94, 62)}│${RESET}${sideLines[r]}`);
    } else {
      lines.push(mapLines[r]);
    }
  }
  lines.push(logBorder, ...logOut, footer);

  return { lines, cols, rows };
}

// --- Physics, Idle AI, Critters & Demo Loop ---
let demoTickAt = 0;
let demoStep = 0;
const DEMO_SCRIPT = [
  { agentId: 'designer', status: 'thinking', tool: '', ok: true, contextPct: 24 },
  { agentId: 'developer', status: 'busy', tool: 'edit_file', ok: true, contextPct: 40 },
  { agentId: 'reviewer', status: 'busy', tool: 'grep', ok: true, contextPct: 58 },
  { agentId: 'tester', status: 'busy', tool: 'bash', ok: false, contextPct: 72 },
  { agentId: 'developer', status: 'busy', tool: 'edit_file', ok: true, contextPct: 86 },
  { agentId: 'tester', status: 'busy', tool: 'bash', ok: true, contextPct: 88 },
  { agentId: 'tester', status: 'busy', tool: 'bash', ok: true, contextPct: 20 },
  { agentId: 'reviewer', status: 'idle', tool: '', ok: true, contextPct: 20 },
];

function stepWorld(dt) {
  const now = Date.now();
  for (const ag of getAgentList()) {
    const dx = ag.tx - ag.x;
    const dz = ag.tz - ag.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 0.08) {
      const spd = Math.min(dist, dt * 6.2);
      ag.x += (dx / dist) * spd;
      ag.z += (dz / dist) * spd;
      ag.facing = dx >= 0 ? 1 : -1;
    }

    if (ag.status === 'idle' && now >= ag.idleRollAt) {
      ag.idleRollAt = now + 7500 + Math.random() * 6000;
      const idleAct = mapToolToActivity('', 'idle');
      ag.station = idleAct.station;
      ag.anim = idleAct.anim;
      ag.skill = idleAct.skill;
      ag.label = idleAct.label;
      const dest = targetForStation(ag, ag.station, ag.anim);
      ag.tx = dest.x;
      ag.tz = dest.z;
    }
  }

  // Gentle ambient wildlife wandering
  for (const cr of critters) {
    cr.timer -= dt;
    const dx = cr.tx - cr.x;
    const dz = cr.tz - cr.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.15) {
      const sp = Math.min(d, dt * 1.45);
      cr.x += (dx / d) * sp;
      cr.z += (dz / d) * sp;
    } else if (cr.timer <= 0) {
      cr.timer = 2.5 + Math.random() * 4;
      cr.tx = (Math.random() - 0.5) * 16;
      cr.tz = (Math.random() - 0.5) * 14;
    }
  }

  for (let i = owls.length - 1; i >= 0; i--) {
    owls[i].t += dt * 1.1;
    if (owls[i].t >= 1) owls.splice(i, 1);
  }
  for (let i = sparks.length - 1; i >= 0; i--) {
    sparks[i].x += sparks[i].vx * dt;
    sparks[i].z += sparks[i].vz * dt;
    sparks[i].ttl -= dt;
    if (sparks[i].ttl <= 0) sparks.splice(i, 1);
  }
  for (let i = floatingTexts.length - 1; i >= 0; i--) {
    floatingTexts[i].ttl -= dt;
    if (floatingTexts[i].ttl <= 0) floatingTexts.splice(i, 1);
  }
  if (boss.lootTimer > 0) boss.lootTimer = Math.max(0, boss.lootTimer - dt);

  if (demoMode && now >= demoTickAt) {
    demoTickAt = now + 2200;
    const ev = DEMO_SCRIPT[demoStep % DEMO_SCRIPT.length];
    demoStep += 1;
    handleAgentEvent({ type: 'agent.activity', ...ev });
  }
}

// --- Bridge Connection (Auto-Starts Bridge if Not Running!) ---
let spawnedBridge = null;
let sseReq = null;
let reconnectTimer = null;

function httpGetJson(reqPath) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: HOST, port: PORT, path: reqPath, timeout: 900 }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => {
        try { resolve(JSON.parse(data)); } catch (e) { reject(e); }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('timeout')); });
  });
}

async function ensureBridgeRunning() {
  try {
    return await httpGetJson('/api/state');
  } catch {
    const passArgs = argv.filter((a, idx) => {
      if (['--project', '--agy'].includes(a)) return true;
      if (idx > 0 && argv[idx - 1] === '--project') return true;
      return false;
    });
    spawnedBridge = spawn(process.execPath, [path.join(ROOT_DIR, 'server', 'bridge.mjs'), ...passArgs], {
      cwd: ROOT_DIR,
      stdio: 'ignore',
    });
    for (let attempt = 0; attempt < 15; attempt++) {
      await new Promise((r) => setTimeout(r, 150));
      try {
        return await httpGetJson('/api/state');
      } catch {
        // retry
      }
    }
    return null;
  }
}

async function loadInitialStats() {
  try {
    const stats = await httpGetJson('/api/stats');
    if (stats?.skills) {
      for (const s of SKILL_DEFS) {
        if (typeof stats.skills[s.id] === 'number') squadSkills[s.id] = stats.skills[s.id];
      }
    }
    if (stats?.byAgent) {
      for (const [aid, map] of Object.entries(stats.byAgent)) {
        const dst = getAgentSkillMap(aid);
        for (const s of SKILL_DEFS) {
          if (typeof map?.[s.id] === 'number') dst[s.id] = map[s.id];
        }
      }
    }
    if (typeof stats?.completedLoops === 'number') completedLoops = stats.completedLoops;
  } catch {
    // ignore
  }
}

function connectSse() {
  if (sseReq) {
    try { sseReq.destroy(); } catch {}
    sseReq = null;
  }
  sseReq = http.get({ host: HOST, port: PORT, path: '/events' }, (res) => {
    connected = true;
    let buf = '';
    res.setEncoding('utf8');
    res.on('data', (chunk) => {
      buf += chunk;
      let idx;
      while ((idx = buf.indexOf('\n\n')) !== -1) {
        const block = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        for (const line of block.split('\n')) {
          if (line.startsWith('data:')) {
            try {
              handleAgentEvent(JSON.parse(line.slice(5).trim()));
            } catch {
              // ignore malformed SSE packet
            }
          }
        }
      }
    });
    res.on('end', scheduleReconnect);
    res.on('error', scheduleReconnect);
  });
  sseReq.on('error', scheduleReconnect);
}

function scheduleReconnect() {
  connected = false;
  if (reconnectTimer || exiting) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectSse();
  }, 1500);
}

// --- Keyboard Input & Zero-Flicker Row-Diff Output ---
let exiting = false;
let renderTimer = null;
let prevFrameLines = [];
let prevFrameSize = '';

function cleanupAndExit(code = 0) {
  if (exiting) return;
  exiting = true;
  if (renderTimer) clearInterval(renderTimer);
  if (reconnectTimer) clearTimeout(reconnectTimer);
  if (saveStatsTimer) clearTimeout(saveStatsTimer);
  if (sseReq) { try { sseReq.destroy(); } catch {} }
  if (spawnedBridge) { try { spawnedBridge.kill('SIGINT'); } catch {} }
  if (!SNAPSHOT) {
    if (process.stdin.isTTY) {
      try { process.stdin.setRawMode(false); } catch {}
    }
    process.stdout.write(`${WRAP_ON}${SHOW_CUR}${RESET}${ALT_OFF}`);
  }
  process.exit(code);
}

function setupInput() {
  if (!process.stdin.isTTY) return;
  process.stdin.setRawMode(true);
  process.stdin.resume();
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (key) => {
    const k = key.toLowerCase();
    if (key === '\u0003' || k === 'q') {
      cleanupAndExit(0);
      return;
    }
    if (k === 'c') {
      selectCity(cityIdx + 1);
    } else if (k === 't') {
      timeIdx = (timeIdx + 1) % TIMES.length;
      terrainCacheKey = '';
      pushLog(`* Atmosphere set to ${TIMES[timeIdx].label}`, [253, 224, 71]);
    } else if (k === 'w') {
      weatherIdx = (weatherIdx + 1) % WEATHERS.length;
      terrainCacheKey = '';
      pushLog(`* Weather set to ${WEATHERS[weatherIdx].toUpperCase()}`, [125, 211, 252]);
    } else if (k === 's') {
      const order = ['roster', 'skills', 'quest'];
      sidebarTab = order[(order.indexOf(sidebarTab) + 1) % order.length];
      showSidebar = true;
    } else if (k === 'l') {
      showLandmarks = !showLandmarks;
    } else if (k === 'i') {
      showSidebar = !showSidebar;
      terrainCacheKey = '';
    } else if (k === 'd') {
      demoMode = !demoMode;
      if (demoMode && agents.size <= 1) {
        setRoster([
          { id: 'developer', name: 'Developer', mode: 'primary', color: '#e67e22' },
          { id: 'tester', name: 'Tester', mode: 'subagent', color: '#22c55e' },
          { id: 'reviewer', name: 'Reviewer', mode: 'subagent', color: '#38bdf8' },
          { id: 'designer', name: 'Designer', mode: 'all', color: '#a855f7' },
        ]);
      }
      pushLog(demoMode ? '> Demo mode ON -- simulating SWE squad!' : '# Demo mode OFF -- live bridge events only.', [250, 204, 21]);
    } else if (k === 'b') {
      spawnBoss(false, true);
    } else if (k === 'x') {
      const next = contextPct >= 85 ? 18 : Math.min(92, contextPct + 28);
      handleAgentEvent({ type: 'context.update', contextPct: next });
    } else if (key === '0' || key === '\x1b') {
      selectedAgentIdx = -1;
    } else if (key === '\t') {
      const len = getAgentList().length;
      if (len > 0) selectedAgentIdx = (selectedAgentIdx + 1) % len;
    } else if (key >= '1' && key <= '9') {
      const idx = Number(key) - 1;
      if (idx < getAgentList().length) selectedAgentIdx = idx;
    }
  });
}

function flushFrameDiff({ lines, cols, rows }) {
  const sizeKey = `${cols}x${rows}`;
  const fullRedraw = sizeKey !== prevFrameSize || prevFrameLines.length !== lines.length;
  let out = '';

  if (fullRedraw) {
    out += '\x1b[2J';
    prevFrameLines = [];
    prevFrameSize = sizeKey;
  }

  for (let r = 0; r < lines.length; r++) {
    if (fullRedraw || lines[r] !== prevFrameLines[r]) {
      out += `\x1b[${r + 1};1H${lines[r]}`;
      prevFrameLines[r] = lines[r];
    }
  }

  if (out) {
    process.stdout.write(`${SYNC_ON}${out}${SYNC_OFF}`);
  }
}

// --- Entrypoint ---
async function main() {
  if (SNAPSHOT) {
    setRoster([
      { id: 'developer', name: 'Developer', mode: 'primary', color: '#e67e22' },
      { id: 'tester', name: 'Tester', mode: 'subagent', color: '#22c55e' },
      { id: 'reviewer', name: 'Reviewer', mode: 'subagent', color: '#38bdf8' },
      { id: 'designer', name: 'Designer', mode: 'all', color: '#a855f7' },
    ]);
    handleAgentEvent({ type: 'agent.activity', agentId: 'developer', status: 'busy', tool: 'edit_file', ok: true, contextPct: 84 });
    handleAgentEvent({ type: 'agent.activity', agentId: 'tester', status: 'busy', tool: 'bash', ok: true });
    handleAgentEvent({ type: 'agent.activity', agentId: 'reviewer', status: 'busy', tool: 'grep', ok: true });
    handleAgentEvent({ type: 'agent.activity', agentId: 'designer', status: 'thinking', tool: '', ok: true });
    for (const ag of getAgentList()) { ag.x = ag.tx; ag.z = ag.tz; }
    const snap = renderFrame(2.4);
    process.stdout.write(snap.lines.join('\r\n') + '\n');
    process.exit(0);
  }

  process.on('SIGINT', () => cleanupAndExit(0));
  process.on('SIGTERM', () => cleanupAndExit(0));
  process.on('uncaughtException', (err) => {
    cleanupAndExit(1);
    console.error(err);
  });
  process.stdout.on('resize', () => {
    prevFrameSize = '';
    terrainCacheKey = '';
  });

  process.stdout.write(`${ALT_ON}${HIDE_CUR}${WRAP_OFF}\x1b[2J`);
  setupInput();

  const initial = await ensureBridgeRunning();
  if (initial?.agents) {
    setRoster(initial.agents);
    if (typeof initial.contextPct === 'number') contextPct = initial.contextPct;
    if (initial.states) {
      for (const [aid, st] of Object.entries(initial.states)) {
        handleAgentEvent({ type: 'agent.activity', agentId: aid, ...st });
      }
    }
    pushLog(`Connected to GielinorCode bridge (${initial.projectDir || 'local'}) -- ${getAgentList().length} agent(s).`, [74, 222, 128]);
  } else {
    setRoster([
      { id: 'developer', name: 'Developer', mode: 'primary', color: '#e67e22' },
      { id: 'tester', name: 'Tester', mode: 'subagent', color: '#22c55e' },
      { id: 'reviewer', name: 'Reviewer', mode: 'subagent', color: '#38bdf8' },
      { id: 'designer', name: 'Designer', mode: 'all', color: '#a855f7' },
    ]);
    pushLog('Bridge starting locally -- press D for demo, C for city, T for night!', [250, 204, 21]);
  }

  await loadInitialStats();
  connectSse();

  if (demoMode) {
    pushLog('> Demo mode active -- press D to toggle.', [250, 204, 21]);
  }

  let lastTs = Date.now();
  const startTs = lastTs;
  renderTimer = setInterval(() => {
    const now = Date.now();
    const dt = Math.min(0.25, (now - lastTs) / 1000);
    lastTs = now;
    stepWorld(dt);
    flushFrameDiff(renderFrame((now - startTs) / 1000));
  }, 125);
}

main();
