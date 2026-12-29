#!/usr/bin/env node
/**
 * GielinorCode Native Terminal UI (`npm run tui`)
 *
 * True 24-bit color Unicode half-block pixel-art Old School RuneScape visualizer
 * that runs directly inside any terminal, tmux split pane, or SSH session —
 * zero browser and zero extra dependencies!
 *
 * Works identically to the 3D web visualizer:
 * - Connects to the exact same 127.0.0.1:4196 bridge (auto-starts it if not running,
 *   or attaches live if `npm run work` / `bridge.mjs` is already active).
 * - Uses the exact same OpenCode plugins, Antigravity (`agy`) hooks, and persistent
 *   local XP stats (~/.local/share/gielinorcode/stats.json).
 *
 * Usage:
 *   npm run tui
 *   npm run tui -- --project /path/to/repo
 *   npm run tui -- --agy
 *   npm run tui -- --city prifddinas --demo
 */

import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  STATIONS,
  OSRS_CITIES,
  CITY_LAYOUTS,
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
const DIM = '\x1b[2m';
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
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}
function shadeRgb(c, f) {
  return [
    Math.max(0, Math.min(255, Math.round(c[0] * f))),
    Math.max(0, Math.min(255, Math.round(c[1] * f))),
    Math.max(0, Math.min(255, Math.round(c[2] * f))),
  ];
}

// Strip ANSI codes for exact visible-width calculations (code-point safe)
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

// --- Skills & XP --- (strictly single-column ASCII icons so no terminal wraps rows)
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
let weatherIdx = 0;
let cityIdx = Math.max(0, OSRS_CITIES.findIndex((c) => c.id === (getArg('--city') || 'varrock')));
let curCity = OSRS_CITIES[cityIdx];
applyCityLayout(curCity.id);

let connected = false;
let demoMode = DEMO_FLAG;
let showSidebar = true;
let sidebarTab = 'roster'; // 'roster' | 'skills'
let selectedAgentIdx = -1; // -1 = Squad
let contextPct = DEMO_FLAG ? 42 : 0;
let lastActiveAgentId = null;

const agents = new Map(); // id -> hero object
const chatLog = [];
const floatingTexts = []; // { x, z, text, rgb, ttl, maxTtl }
const owls = []; // { fx, fz, tx, tz, t }
const particles = []; // weather / fire sparks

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
      existing.color = def.color || existing.color;
      existing.rgb = strToRgb(existing.color);
      existing.idx = idx;
      return;
    }
    const camp = STATIONS.campfire;
    const off = camp.standOffsets[idx % camp.standOffsets.length] || { x: 0, z: 2 };
    const startX = camp.x + off.x;
    const startZ = camp.z + off.z;
    const ag = {
      id: def.id,
      name: def.name || def.id,
      shortName: (def.name || def.id).split(/\s+/)[0].slice(0, 10),
      mode: def.mode || 'primary',
      color: def.color || '#e67e22',
      rgb: strToRgb(def.color || '#e67e22'),
      archetype: inferArchetype(def),
      idx,
      x: startX,
      z: startZ,
      tx: startX,
      tz: startZ,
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
    };
    agents.set(def.id, ag);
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

function spawnBoss(failing = false, forceNew = false) {
  if (!boss.active || forceNew) {
    const bChoices = BOSS_CATALOG.map((_, i) => i).filter((i) => i !== boss.bIdx);
    const sChoices = BOSS_SPAWN_SPOTS.map((_, i) => i).filter((i) => i !== boss.sIdx);
    boss.bIdx = bChoices[Math.floor(Math.random() * bChoices.length)] ?? 0;
    boss.sIdx = sChoices[Math.floor(Math.random() * sChoices.length)] ?? 0;
    boss.def = BOSS_CATALOG[boss.bIdx];
    boss.spot = BOSS_SPAWN_SPOTS[boss.sIdx];
    boss.hp = 100;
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

  // Messenger Owl handoff when a different hero takes over!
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

  if (act.anim === 'attack') {
    spawnBoss(evt.ok === false, false);
    const dmg = evt.ok === false ? 0 : 18 + Math.floor(Math.random() * 24);
    boss.hp = Math.max(0, boss.hp - dmg);
    floatingTexts.push({
      x: boss.spot.x,
      z: boss.spot.z - 0.6,
      text: dmg > 0 ? `-${dmg}` : '0',
      rgb: dmg > 0 ? [239, 68, 68] : [59, 130, 246],
      ttl: 1.5,
      maxTtl: 1.5,
    });
    if (boss.hp <= 0) {
      boss.active = false;
      boss.lootTimer = 3.6;
      boss.lootSpot = boss.spot;
      completedLoops += 1;
      pushLog(`* ${ag.name} slayed ${boss.def.name}! Loot: ${boss.def.loot}`, [250, 204, 21]);
      floatingTexts.push({
        x: boss.spot.x,
        z: boss.spot.z,
        text: '* LOOT!',
        rgb: [250, 204, 21],
        ttl: 2.4,
        maxTtl: 2.4,
      });
    }
  }

  const dest = targetForStation(ag, ag.station, ag.anim);
  ag.tx = dest.x;
  ag.tz = dest.z;

  if (act.xp > 0) {
    ag.xp += act.xp;
    const prevLvl = ag.level;
    ag.level = xpToLvl(ag.xp);
    const leveled = addSkillXp(ag.id, act.skill, act.xp);
    floatingTexts.push({
      x: ag.tx,
      z: ag.tz - 0.8,
      text: `+${act.xp}`,
      rgb: [250, 204, 21],
      ttl: 1.3,
      maxTtl: 1.3,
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
  if (!silent) {
    pushLog(`* Teleported to ${curCity.name} (${curCity.subtitle})!`, [56, 189, 248]);
  }
}

// --- Pixel Framebuffer Renderer (2 vertical pixels per char using '▀') ---
const WORLD_MIN_X = -15.5;
const WORLD_MAX_X = 15.5;
const WORLD_MIN_Z = -14.8;
const WORLD_MAX_Z = 13.6;

let terrainCache = null;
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
  buf[o] = rgb[0];
  buf[o + 1] = rgb[1];
  buf[o + 2] = rgb[2];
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

function buildTerrainCache(W, H, city, weather) {
  const buf = new Uint8Array(W * H * 3);
  const cid = city.id;
  const grassA = intToRgb(city.grassA);
  const grassB = intToRgb(city.grassB);
  const plazaA = intToRgb(city.plazaA);
  const plazaB = intToRgb(city.plazaB);
  const waterDeep = intToRgb(city.waterDeep);
  const waterShal = intToRgb(city.waterShallow);
  const stone = intToRgb(city.stone);
  const darkStone = intToRgb(city.darkStone);
  const roof = intToRgb(city.roof);
  const banner = intToRgb(city.banner);
  const wood = [124, 83, 46];
  const snow = [226, 238, 248];
  const firePos = STATIONS.campfire;

  for (let py = 0; py < H; py++) {
    for (let px = 0; px < W; px++) {
      const [wx, wz] = pxToWorld(px, py, W, H);
      const checker = (Math.floor(wx) + Math.floor(wz)) & 1;
      let col = checker ? grassA : grassB;
      let isWater = false;

      if (cid === 'varrock') {
        const inPlaza = Math.abs(wx) < 4.9 && Math.abs(wz - 1.4) < 4.5;
        const onAve =
          (Math.abs(wx) < 1.9 && wz > -12.5 && wz < 11.5) ||
          (Math.abs(wz - 1.5) < 1.6 && Math.abs(wx) < 11.5) ||
          (Math.abs(wz + 2.8) < 1.35 && Math.abs(wx) < 9.5);
        if (inPlaza || onAve) col = checker ? plazaA : plazaB;
        if (Math.hypot(wx - STATIONS.pond.x, wz - STATIONS.pond.z) < 2.8) {
          col = waterDeep;
          isWater = true;
        }
      } else if (cid === 'lumbridge') {
        const inRiver = wx > 5.4 && wx < 9.4;
        const onBridge = inRiver && Math.abs(wz + 1.2) < 1.6;
        const inCourt = wx > -10.5 && wx < 5.1 && Math.abs(wz + 1.2) < 4.4;
        const onRoad = (Math.abs(wz + 1.2) < 1.65 && wx > -11.5 && wx < 13.5) || (Math.abs(wx + 2.2) < 1.4 && wz > -10.5 && wz < 10.5);
        if (onBridge) col = checker ? wood : shadeRgb(wood, 0.86);
        else if (inRiver) { col = Math.abs(wx - 7.4) < 1.2 ? waterDeep : waterShal; isWater = true; }
        else if (inCourt || onRoad) col = checker ? plazaA : plazaB;
      } else if (cid === 'kourend') {
        const inCenter = Math.abs(wx) <= 4.3 && wz >= -5.6 && wz <= 2.4;
        const inMoat = Math.abs(wx) < 6.8 && wz > -8.0 && wz < 4.8 && !inCenter;
        const onBridge = inMoat && (Math.abs(wx) < 1.45 || Math.abs(wz + 1.6) < 1.45);
        const onCross = (Math.abs(wx) < 1.7 && wz > -13 && wz < 12) || (Math.abs(wz + 1.6) < 1.7 && Math.abs(wx) < 13.5);
        if (onBridge) col = checker ? stone : darkStone;
        else if (inMoat) { col = waterDeep; isWater = true; }
        else if (inCenter || onCross) col = checker ? plazaA : plazaB;
      } else if (cid === 'prifddinas') {
        const r = Math.hypot(wx, wz);
        const ang = Math.atan2(wz, wx);
        const inLagoon = r > 4.2 && r < 7.6;
        // 6 radial marble star bridges!
        let onStarBridge = false;
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2;
          const da = Math.abs(Math.atan2(Math.sin(ang - a), Math.cos(ang - a)));
          if (da * r < 0.92) onStarBridge = true;
        }
        if (inLagoon && !onStarBridge) {
          col = r < 5.6 || r > 6.4 ? waterShal : waterDeep;
          isWater = true;
        } else if (r <= 4.2 || onStarBridge || (r >= 7.6 && r < 10.9)) {
          col = checker ? plazaA : plazaB;
        }
      } else if (cid === 'morytania') {
        const onCrag = wx < -5.8 && wz < -5.2;
        const inSwamp = (wx < -0.8 && wz > -1.2 && wx > -13.5 && wz < 11.2) || (wx >= -0.8 && wx < 4.2 && wz > 2.2 && wz < 7.4);
        const onBoardwalk = inSwamp && (Math.abs(wx + 2.2) < 1.1 || (Math.abs(wz - 3.2) < 1.0 && wx > -11.4 && wx < 4.4));
        const onRoad = (Math.abs(wx - 1.8) < 1.5 && wz > -11.0 && wz < 4.5) || (Math.abs(wz + 0.6) < 1.4 && wx > -1.5 && wx < 12.5);
        if (onBoardwalk) col = checker ? wood : shadeRgb(wood, 0.8);
        else if (inSwamp) { col = waterDeep; isWater = true; }
        else if (onCrag) col = [58, 54, 66];
        else if (onRoad) col = checker ? plazaA : plazaB;
      }

      // Warm radial bonfire glow on nearby ground + snow/rain shading!
      const dFire = Math.hypot(wx - firePos.x, wz - firePos.z);
      if (weather === 'snow' && !isWater) {
        if (dFire > 3.6) {
          const blend = Math.min(0.84, (dFire - 3.6) * 0.28);
          col = mixRgb(col, snow, blend);
        }
      } else if (weather === 'rain' && !isWater) {
        col = shadeRgb(col, 0.84);
      }
      if (!isWater && dFire < 5.2) {
        const glow = Math.max(0, 1 - dFire / 5.2) * 0.34;
        col = mixRgb(col, intToRgb(city.fireMid), glow);
      }

      setPx(buf, W, H, px, py, col);
    }
  }

  // Stamp Monumental City Architecture onto terrain cache (with soft 2.5D drop shadow)!
  const wRect = (wx, wz, ww, wd, rgb, shadow = false) => {
    const [x0, y0] = worldToPx(wx - ww / 2, wz - wd / 2, W, H);
    const [x1, y1] = worldToPx(wx + ww / 2, wz + wd / 2, W, H);
    const rw = Math.max(2, x1 - x0);
    const rh = Math.max(2, y1 - y0);
    if (shadow) fillRect(buf, W, H, x0 + 1, y0 + 1, rw, rh, [18, 22, 16]);
    fillRect(buf, W, H, x0, y0, rw, rh, rgb);
  };
  const wDisc = (wx, wz, wr, rgb, shadow = false) => {
    const [cx, cy] = worldToPx(wx, wz, W, H);
    const pr = Math.max(1.5, (wr / (WORLD_MAX_X - WORLD_MIN_X)) * W);
    if (shadow) fillDisc(buf, W, H, cx + 1, cy + 1, pr, [18, 22, 16]);
    fillDisc(buf, W, H, cx, cy, pr, rgb);
  };

  if (cid === 'varrock') {
    // North Varrock Palace curtain walls + central keep + twin turrets + red roof + banners!
    wRect(0, -12.6, 24.0, 2.2, stone, true);
    wRect(0, -13.6, 7.2, 3.0, darkStone, true);
    wRect(0, -13.6, 5.4, 2.0, roof);
    wDisc(-3.6, -12.1, 1.8, stone, true);
    wDisc(-3.6, -12.1, 1.1, roof);
    wDisc(3.6, -12.1, 1.8, stone, true);
    wDisc(3.6, -12.1, 1.1, roof);
    wRect(-3.6, -10.8, 1.0, 0.9, banner);
    wRect(3.6, -10.8, 1.0, 0.9, banner);
    // Rose planters & market stall
    for (const [rx, rz] of [[-4, -0.7], [4, -0.7], [-4, 3.8], [4, 3.8]]) {
      wRect(rx, rz, 1.1, 1.1, stone, true);
      wRect(rx, rz, 0.55, 0.55, [225, 29, 72]);
    }
    wRect(-2.2, 7.6, 2.4, 1.2, [185, 28, 28], true);
  } else if (cid === 'lumbridge') {
    // West Lumbridge Castle Keep facing East + twin gatehouse towers + SW Church
    wRect(-13.2, -1.2, 3.6, 15.0, stone, true);
    wRect(-13.4, -1.2, 3.2, 6.4, roof);
    wDisc(-11.0, -4.8, 1.8, stone, true);
    wDisc(-11.0, -4.8, 1.1, roof);
    wDisc(-11.0, 2.4, 1.8, stone, true);
    wDisc(-11.0, 2.4, 1.1, roof);
    wRect(-9.5, -4.8, 0.8, 1.1, banner);
    wRect(-9.5, 2.4, 0.8, 1.1, banner);
    // SW Church
    wRect(-8.4, 9.6, 4.4, 5.2, stone, true);
    wRect(-8.4, 9.6, 3.2, 3.8, roof);
  } else if (cid === 'kourend') {
    // Central 4-turret Kourend Castle Island + 5 House Banners + SW Shayzien War Tent
    wRect(0, -1.6, 7.4, 6.6, stone, true);
    wRect(0, -2.0, 4.8, 3.8, roof);
    for (const [tx, tz] of [[-3.4, -4.6], [3.4, -4.6], [-3.4, 1.4], [3.4, 1.4]]) {
      wDisc(tx, tz, 1.35, darkStone, true);
      wDisc(tx, tz, 0.8, roof);
    }
    for (const [hx, col] of [[-2.0, [124, 58, 237]], [-1.0, [34, 197, 94]], [0, [249, 115, 22]], [1.0, [6, 182, 212]], [2.0, [220, 38, 38]]]) {
      wRect(hx, 1.7, 0.75, 0.75, col);
    }
    wRect(-11.2, 7.4, 2.8, 2.6, [185, 28, 28], true);
  } else if (cid === 'prifddinas') {
    // Central Tower of Voices Hexagonal Crystal Spire + 6 Outer Crystal Pillars
    wDisc(0, -0.4, 2.4, stone, true);
    wDisc(0, -0.4, 1.5, [103, 232, 249]);
    wDisc(0, -0.4, 0.75, [254, 240, 138]);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      wDisc(Math.cos(a) * 10.2, Math.sin(a) * 10.2, 1.0, [45, 212, 191], true);
      wDisc(Math.cos(a) * 10.2, Math.sin(a) * 10.2, 0.45, [224, 242, 254]);
    }
  } else if (cid === 'morytania') {
    // NW Crag Gothic Vampire Cathedral + Crimson Windows + SE Barrows Mounds
    wRect(-9.6, -9.4, 6.8, 5.6, darkStone, true);
    wRect(-9.6, -9.4, 4.8, 3.6, roof);
    wRect(-9.6, -6.7, 1.6, 0.7, [239, 68, 68]);
    wDisc(4.8, 9.6, 2.0, [44, 56, 40], true);
    wDisc(8.8, 9.2, 1.7, [44, 56, 40], true);
    for (const [gx, gz] of [[3.2, 7.4], [6.6, 8.2], [-4.4, -3.6]]) {
      wRect(gx, gz, 0.8, 0.8, [92, 88, 102], true);
    }
  }

  // Stamp Hero Cottages (4 color-coded houses!)
  const cottageColors = [[230, 126, 34], [34, 197, 94], [56, 189, 248], [168, 85, 247]];
  ACTIVE_LAYOUT.cottages.forEach((cot, idx) => {
    wRect(cot.x, cot.z, 3.2, 2.8, stone, true);
    wRect(cot.x, cot.z, 2.6, 2.1, roof);
    wRect(cot.door.x * 0.35 + cot.x * 0.65, cot.door.z * 0.35 + cot.z * 0.65, 1.0, 0.9, cottageColors[idx % 4]);
  });

  // Stamp Stations (Smithy, Mine, Altar, Arena, Pond Dock, Trees)
  wRect(STATIONS.anvil.x, STATIONS.anvil.z, 3.4, 2.6, roof, true);
  wRect(STATIONS.anvil.x - 0.8, STATIONS.anvil.z - 0.5, 1.0, 0.9, intToRgb(city.fireOuter));
  wRect(STATIONS.anvil.x + 0.6, STATIONS.anvil.z + 0.2, 0.9, 0.8, [95, 105, 120]);

  wDisc(STATIONS.mine.x, STATIONS.mine.z, 1.7, [92, 97, 108], true);
  wDisc(STATIONS.mine.x - 0.6, STATIONS.mine.z - 0.4, 0.6, [56, 189, 248]);
  wDisc(STATIONS.mine.x + 0.8, STATIONS.mine.z + 0.3, 0.55, [34, 197, 94]);

  wDisc(STATIONS.altar.x, STATIONS.altar.z, 2.1, stone, true);
  wDisc(STATIONS.altar.x, STATIONS.altar.z, 1.1, intToRgb(city.altar));

  wDisc(STATIONS.combat.x, STATIONS.combat.z, 1.9, [182, 149, 98]);

  wRect(STATIONS.pond.x + 1.4, STATIONS.pond.z, 1.8, 0.9, wood);

  const treeColors = [[27, 67, 34], [31, 110, 120], [108, 140, 62], [194, 65, 12]];
  ACTIVE_LAYOUT.treeCenters.forEach(([tx, tz], i) => {
    wDisc(tx, tz, 1.65, treeColors[i % treeColors.length], true);
    wDisc(tx - 0.35, tz - 0.35, 0.85, shadeRgb(treeColors[i % treeColors.length], 1.28));
  });

  return buf;
}

function drawSpriteHero(buf, W, H, ag, t) {
  const [px, py] = worldToPx(ag.x, ag.z, W, H);
  const walking = Math.hypot(ag.tx - ag.x, ag.tz - ag.z) > 0.25;
  const bob = walking ? Math.round(Math.sin(t * 14 + ag.idx) * 0.6) : 0;
  const body = ag.rgb;
  const trim = shadeRgb(body, 1.35);
  const dark = [28, 24, 22];
  const skin = [238, 196, 158];

  // Ground shadow
  setPx(buf, W, H, px - 1, py + 2, [24, 24, 24]);
  setPx(buf, W, H, px, py + 2, [24, 24, 24]);
  setPx(buf, W, H, px + 1, py + 2, [24, 24, 24]);

  // Legs
  const stride = walking ? (Math.sin(t * 14 + ag.idx) > 0 ? 1 : -1) : 0;
  setPx(buf, W, H, px - 1, py + 1 + (stride > 0 ? 0 : 0), dark);
  setPx(buf, W, H, px + 1, py + 1 + (stride < 0 ? 0 : 0), dark);

  // Armor / Robe torso + cape highlight
  fillRect(buf, W, H, px - 1, py - 1 + bob, 3, 2, body);
  setPx(buf, W, H, px, py - 1 + bob, trim);

  // Head / Helm
  setPx(buf, W, H, px, py - 2 + bob, skin);
  setPx(buf, W, H, px, py - 3 + bob, ag.archetype === 'wizard' ? [96, 165, 250] : trim);

  // Animated tool / weapon swing pixel
  const swing = Math.sin(t * 9 + ag.idx) > 0 ? -1 : 0;
  if (ag.anim === 'smith') setPx(buf, W, H, px + 2, py - 1 + swing, [251, 146, 60]);
  else if (ag.anim === 'mine') setPx(buf, W, H, px + 2, py - 1 + swing, [125, 211, 252]);
  else if (ag.anim === 'attack') setPx(buf, W, H, px + 2, py - 1 + swing, [248, 113, 113]);
  else if (ag.anim === 'chop') setPx(buf, W, H, px + 2, py - 1 + swing, [163, 230, 53]);
  else if (ag.anim === 'cast') {
    setPx(buf, W, H, px + 2, py - 2 + swing, [192, 132, 252]);
    setPx(buf, W, H, px - 2, py - 2 - swing, [192, 132, 252]);
  }
}

function drawBossSprite(buf, W, H, t) {
  if (!boss.active) return;
  const [px, py] = worldToPx(boss.spot.x, boss.spot.z, W, H);
  const col = strToRgb(boss.def.color);
  const hi = shadeRgb(col, 1.35);
  const bob = Math.round(Math.sin(t * 5) * 0.7);

  // Shadow
  fillDisc(buf, W, H, px, py + 2, 2.2, [22, 16, 18]);

  // Sculpted boss pixel silhouette
  fillRect(buf, W, H, px - 2, py - 2 + bob, 5, 4, col);
  fillRect(buf, W, H, px - 1, py - 4 + bob, 3, 2, hi);
  // Glowing eyes
  setPx(buf, W, H, px - 1, py - 3 + bob, [255, 255, 110]);
  setPx(buf, W, H, px + 1, py - 3 + bob, [255, 255, 110]);

  // Elvarg flapping wings!
  if (boss.def.id === 'elvarg') {
    const wy = Math.sin(t * 10) > 0 ? -2 : 0;
    fillRect(buf, W, H, px - 5, py - 2 + wy, 3, 2, [220, 38, 38]);
    fillRect(buf, W, H, px + 3, py - 2 + wy, 3, 2, [220, 38, 38]);
  }
}

function renderFrame(t) {
  const cols = Math.max(54, process.stdout.columns || 110);
  const rows = Math.max(18, process.stdout.rows || 34);

  const sidebarW = showSidebar && cols >= 88 ? Math.min(34, Math.max(28, Math.floor(cols * 0.28))) : 0;
  const mapCols = Math.max(30, cols - (sidebarW > 0 ? sidebarW + 1 : 0));
  const logRows = rows >= 24 ? 4 : 2;
  const mapRows = Math.max(10, rows - 2 - logRows); // 1 header + mapRows + logRows + 1 footer
  const W = mapCols;
  const H = mapRows * 2;

  const weather = WEATHERS[weatherIdx];
  const key = `${curCity.id}|${W}x${H}|${weather}`;
  if (terrainCacheKey !== key || !terrainCache) {
    terrainCache = buildTerrainCache(W, H, curCity, weather);
    terrainCacheKey = key;
  }

  // Copy cached terrain into frame buffer
  const buf = new Uint8Array(terrainCache);

  // 1. Animated Bonfire flames (city-colored!)
  const [fx, fy] = worldToPx(STATIONS.campfire.x, STATIONS.campfire.z, W, H);
  const fOut = intToRgb(curCity.fireOuter);
  const fMid = intToRgb(curCity.fireMid);
  const fCore = intToRgb(curCity.fireCore);
  fillDisc(buf, W, H, fx, fy, 2.2, [68, 44, 24]);
  fillDisc(buf, W, H, fx, fy - 0.5, 1.5, fOut);
  setPx(buf, W, H, fx, fy - 1 - (Math.floor(t * 9) % 2), fMid);
  setPx(buf, W, H, fx + (Math.sin(t * 11) > 0 ? 1 : -1), fy - 1, fMid);
  setPx(buf, W, H, fx, fy - 0.5, fCore);
  // Rising ember spark
  const sparkY = fy - 2 - (Math.floor(t * 7) % 4);
  const sparkX = fx + Math.round(Math.sin(t * 5) * 1.4);
  setPx(buf, W, H, sparkX, sparkY, fCore);

  // 2. Context Scribe's Desk & Growing Scroll Stack!
  const [dx, dy] = worldToPx(ACTIVE_LAYOUT.contextDesk.x, ACTIVE_LAYOUT.contextDesk.z, W, H);
  fillRect(buf, W, H, dx - 1, dy, 3, 2, [110, 72, 38]);
  const stackH = Math.min(7, Math.ceil((contextPct / 100) * 7));
  for (let s = 0; s < stackH; s++) {
    const sway = contextPct >= 80 && s >= 4 ? Math.round(Math.sin(t * 8) * 0.7) : 0;
    const pCol = s % 3 === 0 ? [244, 232, 198] : s % 3 === 1 ? [226, 206, 162] : [146, 86, 48];
    setPx(buf, W, H, dx + sway, dy - 1 - s, pCol);
    setPx(buf, W, H, dx + 1 + sway, dy - 1 - s, pCol);
  }
  if (contextPct >= 72) {
    setPx(buf, W, H, dx - 2, dy + 1, [242, 230, 196]);
    setPx(buf, W, H, dx + 2, dy + 1, [242, 230, 196]);
  }
  if (contextPct >= 80 && Math.floor(t * 5) % 2 === 0) {
    setPx(buf, W, H, dx, dy - 2 - stackH, [239, 68, 68]);
    setPx(buf, W, H, dx + 1, dy - 2 - stackH, [254, 202, 202]);
  }

  // 3. Magic Tree & Prifddinas Crystal Sparkles + Chimney Smoke!
  ACTIVE_LAYOUT.treeCenters.forEach(([tx, tz], i) => {
    if (i === 1) {
      const [mx, my] = worldToPx(tx, tz, W, H);
      const a = t * 3 + i;
      setPx(buf, W, H, mx + Math.cos(a) * 2.2, my + Math.sin(a) * 1.6, [125, 249, 255]);
    }
  });
  for (const ag of getAgentList()) {
    if (ag.anim === 'sleep') {
      const cot = ACTIVE_LAYOUT.cottages[ag.idx % ACTIVE_LAYOUT.cottages.length];
      const [cx, cy] = worldToPx(cot.x, cot.z, W, H);
      const puff = Math.floor(t * 3 + ag.idx) % 4;
      setPx(buf, W, H, cx + 1, cy - 2 - puff, [225, 225, 232]);
    }
  }

  // 4. Boss + Loot sparkles + Agents + Messenger Owls
  drawBossSprite(buf, W, H, t);
  if (boss.lootTimer > 0) {
    const [lx, ly] = worldToPx(boss.lootSpot.x, boss.lootSpot.z, W, H);
    fillDisc(buf, W, H, lx, ly, 1.4, [250, 204, 21]);
    setPx(buf, W, H, lx, ly - 1 - (Math.floor(t * 8) % 2), [254, 249, 195]);
  }

  const agList = getAgentList();
  for (const ag of agList) {
    drawSpriteHero(buf, W, H, ag, t);
  }

  for (const owl of owls) {
    const ox = owl.fx + (owl.tx - owl.fx) * owl.t;
    const oz = owl.fz + (owl.tz - owl.fz) * owl.t - Math.sin(owl.t * Math.PI) * 2.6;
    const [px, py] = worldToPx(ox, oz, W, H);
    setPx(buf, W, H, px, py, [254, 240, 138]);
    setPx(buf, W, H, px - 1, py - (Math.sin(t * 24) > 0 ? 1 : 0), [245, 225, 185]);
    setPx(buf, W, H, px + 1, py - (Math.sin(t * 24) > 0 ? 1 : 0), [245, 225, 185]);
  }

  // 5. Weather particles (Snow / Rain)
  if (weather === 'snow' || weather === 'rain') {
    const count = weather === 'snow' ? 28 : 34;
    for (let i = 0; i < count; i++) {
      const px = Math.floor(((i * 37.3 + t * (weather === 'snow' ? 2.5 : -6)) % W + W) % W);
      const py = Math.floor(((i * 19.7 + t * (weather === 'snow' ? 6 : 20)) % H + H) % H);
      setPx(buf, W, H, px, py, weather === 'snow' ? [242, 248, 255] : [147, 197, 253]);
    }
  }

  // 6. Prepare crisp text overlays on character grid (col, row) -> { text, fgRgb, bgRgb }
  const overlays = new Map();
  const stampLabel = (col, row, text, fgRgb, bgRgb = [22, 18, 14]) => {
    if (row < 0 || row >= mapRows) return;
    const startCol = Math.max(0, Math.min(mapCols - text.length, Math.round(col - text.length / 2)));
    for (let i = 0; i < text.length; i++) {
      const c = startCol + i;
      if (c >= 0 && c < mapCols) {
        overlays.set(`${c},${row}`, { ch: text[i], fgRgb, bgRgb });
      }
    }
  };

  // Hero nametags + live single-cell ASCII icons (zero terminal wrap risk)
  const iconMap = {
    smith: '#', mine: '*', cast: '+', attack: 'X', chop: '^', fish: '~', sleep: 'zZ', permission: '!', idle: '.',
  };
  for (const ag of agList) {
    const [px, py] = worldToPx(ag.x, ag.z, W, H);
    const charRow = Math.floor(py / 2);
    const isSel = selectedAgentIdx >= 0 && agList[selectedAgentIdx]?.id === ag.id;
    const icon = iconMap[ag.anim] || '.';
    const tag = `${isSel ? '>' : ''}${ag.shortName} ${icon}`;
    const tagRow = charRow + 2 < mapRows ? charRow + 2 : Math.max(0, charRow - 2);
    stampLabel(px, tagRow, tag, isSel ? [255, 255, 0] : ag.rgb, isSel ? [58, 44, 22] : [20, 17, 13]);
    if (ag.anim === 'permission') {
      stampLabel(px, Math.max(0, charRow - 2), '! APPROVE !', [255, 255, 0], [153, 27, 27]);
    }
  }

  // Boss nameplate + HP bar
  if (boss.active) {
    const [bx, by] = worldToPx(boss.spot.x, boss.spot.z, W, H);
    const bRow = Math.max(0, Math.floor(by / 2) - 3);
    const bars = Math.round((boss.hp / 100) * 6);
    const hpStr = `${boss.def.name.split(' ')[0]} [${'█'.repeat(bars)}${'░'.repeat(6 - bars)}]`;
    stampLabel(bx, bRow, hpStr, [254, 202, 202], [127, 29, 29]);
  }

  // Context stack overflow badge
  if (contextPct >= 60) {
    const warn = contextPct >= 80;
    const cRow = Math.max(0, Math.floor(dy / 2) - 2);
    stampLabel(
      dx,
      cRow,
      warn ? `CTX ${contextPct}% /compact!` : `CTX ${contextPct}%`,
      warn ? [255, 255, 0] : [253, 224, 71],
      warn ? [153, 27, 27] : [58, 42, 18]
    );
  }

  // Floating XP drops & hitsplats
  for (const ft of floatingTexts) {
    const [fx2, fy2] = worldToPx(ft.x, ft.z, W, H);
    const drift = Math.round((1 - ft.ttl / ft.maxTtl) * 2);
    stampLabel(fx2, Math.max(0, Math.floor(fy2 / 2) - drift), ft.text, ft.rgb, [18, 15, 12]);
  }

  // 7. Convert pixel buffer + overlays to ANSI lines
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

  // 8. Build OSRS Right Sidebar (if wide enough)
  const sideLines = [];
  if (sidebarW > 0) {
    const sw = sidebarW;
    const panelBg = bg(34, 28, 21);
    const gold = fg(250, 204, 21);
    const cream = fg(235, 220, 188);
    const muted = fg(165, 148, 122);
    const rowLine = (content) => `${panelBg}${padAnsi(content, sw)}${RESET}`;

    const tabHdr = sidebarTab === 'roster'
      ? ` ${BOLD}${gold}[ROSTER]${RESET}${panelBg} ${muted}Skills(S)${RESET}`
      : ` ${muted}Roster(S)${RESET}${panelBg} ${BOLD}${gold}[SKILLS]${RESET}`;
    sideLines.push(rowLine(tabHdr));
    sideLines.push(rowLine(`${muted}${'─'.repeat(sw)}`));

    if (sidebarTab === 'roster') {
      sideLines.push(rowLine(` ${gold}CITY:${cream} ${curCity.name}`));
      sideLines.push(rowLine(` ${muted} ${curCity.subtitle.replace(/·/g, '-')}`));
      sideLines.push(rowLine(`${muted}${'─'.repeat(sw)}`));
      sideLines.push(rowLine(` ${gold}HEROES (${agList.length})${muted}  [1-4 / Tab]`));
      agList.forEach((ag, i) => {
        const sel = selectedAgentIdx === i;
        const dot = fg(...ag.rgb) + '*';
        const nm = sel ? `${BOLD}${gold}${ag.name}` : `${cream}${ag.name}`;
        sideLines.push(rowLine(` ${sel ? gold + '>' : ' '}${dot} ${nm} ${muted}L${ag.level}`));
        sideLines.push(rowLine(`    ${muted}${ag.label.slice(0, sw - 5)}`));
      });
      sideLines.push(rowLine(`${muted}${'─'.repeat(sw)}`));
      const ctxCol = contextPct >= 80 ? fg(248, 113, 113) : contextPct >= 60 ? gold : fg(74, 222, 128);
      const fillC = Math.round((contextPct / 100) * 12);
      sideLines.push(rowLine(` ${gold}CONTEXT STACK ${ctxCol}${contextPct}%`));
      sideLines.push(rowLine(` ${ctxCol}[${'█'.repeat(fillC)}${'░'.repeat(12 - fillC)}]${contextPct >= 80 ? ' /compact!' : ''}`));
      if (boss.active) {
        sideLines.push(rowLine(`${muted}${'─'.repeat(sw)}`));
        sideLines.push(rowLine(` ${fg(248, 113, 113)}[BOSS] ${boss.def.name.slice(0, Math.max(8, sw - 10))}`));
        const hpSuffix = ` (${boss.hp}%)`;
        const maxSpot = Math.max(8, sw - 5 - hpSuffix.length);
        sideLines.push(rowLine(`   ${muted}@ ${boss.spot.name.slice(0, maxSpot)}${hpSuffix}`));
      }
    } else {
      const selAg = selectedAgentIdx >= 0 ? agList[selectedAgentIdx] : null;
      const map = selAg ? getAgentSkillMap(selAg.id) : squadSkills;
      const owner = selAg ? `${selAg.name}'s Skills` : 'Squad Skills (All)';
      sideLines.push(rowLine(` ${BOLD}${gold}${owner}`));
      sideLines.push(rowLine(` ${muted}1-4 Hero | 0 Squad`));
      sideLines.push(rowLine(`${muted}${'─'.repeat(sw)}`));
      let totalLvl = 0;
      let totalXp = 0;
      for (const s of SKILL_DEFS) {
        const xp = map[s.id] || 0;
        const lvl = xpToLvl(xp);
        totalLvl += lvl;
        totalXp += xp;
        const namePad = s.id.slice(0, 11).padEnd(11, ' ');
        sideLines.push(
          rowLine(` ${fg(...s.rgb)}${s.icon} ${cream}${namePad} ${gold}${String(lvl).padStart(2, ' ')}/99 ${muted}${xp}xp`)
        );
      }
      sideLines.push(rowLine(`${muted}${'─'.repeat(sw)}`));
      sideLines.push(rowLine(` ${gold}Total Lvl: ${totalLvl}  ${muted}${totalXp} XP`));
      sideLines.push(rowLine(` ${muted}Bosses/Loops: ${gold}${completedLoops}`));
    }

    while (sideLines.length < mapRows) sideLines.push(rowLine(''));
  }

  // 9. Header + Chat Log + Hotkey Footer (100% single-cell glyphs — zero line wrap!)
  const totalXpAll = Object.values(squadSkills).reduce((a, b) => a + b, 0);
  const statusPill = demoMode
    ? `${bg(120, 53, 15)}${fg(254, 240, 138)} DEMO `
    : connected
      ? `${bg(20, 83, 45)}${fg(134, 239, 172)} LIVE :${PORT} `
      : `${bg(127, 29, 29)}${fg(254, 202, 202)} CONNECTING `;
  const ctxHeaderCol = contextPct >= 80 ? fg(248, 113, 113) : contextPct >= 60 ? fg(250, 204, 21) : fg(134, 239, 172);
  const header = `${bg(42, 34, 24)}${padAnsi(
    ` ${BOLD}${fg(250, 204, 21)}GIELINORCODE${RESET}${bg(42, 34, 24)} │ ${fg(125, 211, 252)}${curCity.name}${RESET}${bg(42, 34, 24)} │ ${fg(214, 198, 165)}${weather.toUpperCase()}${RESET}${bg(42, 34, 24)} │ ${ctxHeaderCol}CTX ${contextPct}%${RESET}${bg(42, 34, 24)} │ ${fg(250, 204, 21)}XP ${totalXpAll}${RESET}${bg(42, 34, 24)} │ ${statusPill}${RESET}${bg(42, 34, 24)}`,
    cols
  )}${RESET}`;

  const logOut = [];
  const visibleLogs = chatLog.slice(-logRows);
  for (let i = 0; i < logRows; i++) {
    const entry = visibleLogs[i];
    const txt = entry
      ? ` ${fg(148, 132, 108)}[${entry.ts}] ${fg(...entry.rgb)}${entry.msg}`
      : ` ${fg(120, 108, 90)}Waiting for OpenCode / Antigravity events on 127.0.0.1:${PORT}... (press D for demo)`;
    logOut.push(`${bg(24, 20, 15)}${padAnsi(txt, cols)}${RESET}`);
  }

  const footer = `${bg(48, 39, 28)}${padAnsi(
    ` ${fg(250, 204, 21)}[C]${fg(226, 214, 190)} City  ${fg(250, 204, 21)}[W]${fg(226, 214, 190)} Weather  ${fg(250, 204, 21)}[S]${fg(226, 214, 190)} Skills  ${fg(250, 204, 21)}[1-4/Tab]${fg(226, 214, 190)} Hero  ${fg(250, 204, 21)}[D]${fg(226, 214, 190)} Demo  ${fg(250, 204, 21)}[B]${fg(226, 214, 190)} Boss  ${fg(250, 204, 21)}[X]${fg(226, 214, 190)} Ctx  ${fg(250, 204, 21)}[I]${fg(226, 214, 190)} Panel  ${fg(250, 204, 21)}[Q]${fg(226, 214, 190)} Quit`,
    cols
  )}${RESET}`;

  const lines = [header];
  for (let r = 0; r < mapRows; r++) {
    if (sidebarW > 0) {
      lines.push(`${mapLines[r]}${bg(20, 16, 12)}${fg(110, 92, 64)}│${RESET}${sideLines[r]}`);
    } else {
      lines.push(mapLines[r]);
    }
  }
  lines.push(...logOut, footer);

  return { lines, cols, rows };
}

// --- Physics, Idle AI & Demo Simulation Loop ---
let demoTickAt = 0;
let demoStep = 0;
const DEMO_SCRIPT = [
  { agentId: 'developer', status: 'busy', tool: 'edit_file', ok: true, contextPct: 24 },
  { agentId: 'reviewer', status: 'busy', tool: 'grep', ok: true, contextPct: 38 },
  { agentId: 'designer', status: 'thinking', tool: '', ok: true, contextPct: 52 },
  { agentId: 'tester', status: 'busy', tool: 'bash', ok: false, contextPct: 68 },
  { agentId: 'developer', status: 'busy', tool: 'edit_file', ok: true, contextPct: 84 },
  { agentId: 'tester', status: 'busy', tool: 'bash', ok: true, contextPct: 86 },
  { agentId: 'tester', status: 'busy', tool: 'bash', ok: true, contextPct: 22 },
  { agentId: 'reviewer', status: 'idle', tool: '', ok: true, contextPct: 22 },
];

function stepWorld(dt) {
  const now = Date.now();
  for (const ag of getAgentList()) {
    const dx = ag.tx - ag.x;
    const dz = ag.tz - ag.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 0.08) {
      const spd = Math.min(dist, dt * 6.5);
      ag.x += (dx / dist) * spd;
      ag.z += (dz / dist) * spd;
    }

    // Idle agents rotate between Woodcutting, Fishing, and Sleeping in their cottages!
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

  for (let i = owls.length - 1; i >= 0; i--) {
    owls[i].t += dt * 1.15;
    if (owls[i].t >= 1) owls.splice(i, 1);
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

// --- Bridge Connection (Auto-Starts Bridge if Not Already Running!) ---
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
    const st = await httpGetJson('/api/state');
    return st;
  } catch {
    // Bridge not running — spawn server/bridge.mjs silently in the background!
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
              const payload = JSON.parse(line.slice(5).trim());
              handleAgentEvent(payload);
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

// --- Keyboard Input & Clean Shutdown ---
let exiting = false;
let renderTimer = null;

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
    if (key === '\u0003' || key.toLowerCase() === 'q') {
      cleanupAndExit(0);
      return;
    }
    if (key.toLowerCase() === 'c') {
      selectCity(cityIdx + 1);
    } else if (key.toLowerCase() === 'w') {
      weatherIdx = (weatherIdx + 1) % WEATHERS.length;
      terrainCacheKey = '';
      pushLog(`* Weather set to ${WEATHERS[weatherIdx].toUpperCase()}`, [125, 211, 252]);
    } else if (key.toLowerCase() === 's') {
      sidebarTab = sidebarTab === 'roster' ? 'skills' : 'roster';
      showSidebar = true;
    } else if (key.toLowerCase() === 'i') {
      showSidebar = !showSidebar;
      terrainCacheKey = '';
    } else if (key.toLowerCase() === 'd') {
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
    } else if (key.toLowerCase() === 'b') {
      spawnBoss(false, true);
    } else if (key.toLowerCase() === 'x') {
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

// --- Zero-Flicker Row-Diff Renderer (Explicit Cursor Positioning, No Line-Wrap Scroll!) ---
let prevFrameLines = [];
let prevFrameSize = '';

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
    pushLog('Bridge starting locally -- press D for demo or run OpenCode / agy!', [250, 204, 21]);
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
