import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { buildBiome } from './world/biome.js';
import { AgentCharacter } from './world/character.js';
import { EffectsManager } from './world/effects.js';
import { STATIONS, BOSS_CATALOG, BOSS_SPAWN_SPOTS, OSRS_CITIES, mapToolToActivity, getExamineLine } from './state/mapping.js';
import { ROSTER_PRESETS, DemoSimulator } from './state/simulator.js';
import { SkillTracker } from './state/skills.js';
import { SoundEngine } from './audio/sfx.js';
import { MusicEngine, OSRS_TRACKS } from './audio/music.js';

// --- DOM References ---
const viewport = document.getElementById('viewport');
const canvas = document.getElementById('scene-canvas');
const overlayLayer = document.getElementById('overlay-layer');
const xpDropLayer = document.getElementById('xp-drop-layer');
const hoverHint = document.getElementById('hover-hint');
const connBadge = document.getElementById('conn-badge');
const brandCityTitle = document.getElementById('brand-city-title');
const cityBtn = document.getElementById('city-btn');
const totalXpValue = document.getElementById('total-xp-value');
const orbActive = document.getElementById('orb-active');
const orbTotal = document.getElementById('orb-total');
const orbContext = document.getElementById('orb-context');
const orbCtxWrap = document.getElementById('orb-ctx-wrap');
const chatLines = document.getElementById('chat-lines');
const agentListEl = document.getElementById('agent-list');
const skillsGridEl = document.getElementById('skills-grid');
const skillsOwnerTitle = document.getElementById('skills-owner-title');
const skillsAgentPicker = document.getElementById('skills-agent-picker');
const skillDetailBox = document.getElementById('skill-detail-box');
const totalLevelBadge = document.getElementById('total-level-badge');
const questStepsEl = document.getElementById('quest-steps');
const questLoopsEl = document.getElementById('quest-loops');
const musicTrackListEl = document.getElementById('music-track-list');
const musicNowPlayingEl = document.getElementById('music-now-playing');
const musicVolEl = document.getElementById('music-vol');
const controlPanel = document.getElementById('control-panel');
const togglePanelBtn = document.getElementById('toggle-panel-btn');
const followBtn = document.getElementById('follow-btn');
const autoFollowBtn = document.getElementById('autofollow-btn');
const atmoBtn = document.getElementById('atmo-btn');
const weatherBtn = document.getElementById('weather-btn');
const soundBtn = document.getElementById('sound-btn');
const musicBtn = document.getElementById('music-btn');
const qualityBtn = document.getElementById('quality-btn');
const autoSimToggle = document.getElementById('auto-sim-toggle');
const contextMenu = document.getElementById('context-menu');
const compassBtn = document.getElementById('compass-btn');
const minimapCanvas = document.getElementById('minimap-canvas');
const minimapCtx = minimapCanvas.getContext('2d');

// --- Graphics Quality Preference & Software WebGL Detection ---
const QUALITY_STORAGE_KEY = 'gielinorcode_quality';
let savedQuality = null;
try {
  const stored = localStorage.getItem(QUALITY_STORAGE_KEY);
  if (stored === 'hd' || stored === 'fast') savedQuality = stored;
} catch {
  // ignore private browsing storage restrictions
}

// --- Three.js Renderer, Scene & RuneLite 117 HD Lighting ---
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: savedQuality !== 'fast',
  powerPreference: 'high-performance',
});

let glRendererName = '';
let isSoftwareWebGL = false;
try {
  const gl = renderer.getContext();
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  glRendererName = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : String(gl.getParameter(gl.RENDERER) || '');
  isSoftwareWebGL = /llvmpipe|softpipe|swiftshader|mesa.*software|virtualbox|microsoft basic|basic render|subzero/i.test(glRendererName);
} catch {
  // ignore WebGL info query errors
}

let qualityMode = savedQuality || (isSoftwareWebGL ? 'fast' : 'hd');
let userForcedQuality = Boolean(savedQuality);

renderer.setPixelRatio(
  qualityMode === 'fast'
    ? Math.min(window.devicePixelRatio || 1, 0.85)
    : Math.min(window.devicePixelRatio || 1, 1.25)
);
renderer.setSize(viewport.clientWidth, viewport.clientHeight);
renderer.shadowMap.enabled = qualityMode !== 'fast';
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9ec4de);
scene.fog = new THREE.Fog(0xd8b998, 28, 60);

const camera = new THREE.PerspectiveCamera(42, viewport.clientWidth / viewport.clientHeight, 0.1, 150);
camera.position.set(1.2, 15.2, 20.6);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.target.set(0, 1.2, -1.4);
controls.minDistance = 5.5;
controls.maxDistance = 32;
controls.maxPolarAngle = Math.PI / 2.22;
controls.minPolarAngle = 0.28;

// 117 HD Atmosphere Presets (Golden Hour / Midday / Varrock Dusk / Real Clock Sync)
const ATMOSPHERES = [
  {
    key: 'golden',
    label: 'Golden Hour',
    sky: 0x8bb5d9,
    fog: 0xd9b894,
    hemiSky: 0xffe4b8,
    hemiGround: 0x3b4d2b,
    hemiInt: 0.92,
    sunCol: 0xffcc88,
    sunInt: 2.15,
    sunPos: [18, 17, 14],
    exposure: 1.12,
  },
  {
    key: 'noon',
    label: 'Midday Sun',
    sky: 0x9ac5e3,
    fog: 0xa4cbe4,
    hemiSky: 0xcbe6ff,
    hemiGround: 0x3b502a,
    hemiInt: 1.1,
    sunCol: 0xfff5e0,
    sunInt: 1.85,
    sunPos: [12, 26, 12],
    exposure: 1.06,
  },
  {
    key: 'dusk',
    label: 'Varrock Dusk',
    sky: 0x1d2742,
    fog: 0x26314f,
    hemiSky: 0x5c75b0,
    hemiGround: 0x1b2218,
    hemiInt: 0.55,
    sunCol: 0xff8a50,
    sunInt: 0.72,
    sunPos: [-16, 10, -14],
    exposure: 1.18,
  },
  {
    key: 'clock',
    label: 'Real Clock',
  },
];
let atmoIndex = 0;

const hemi = new THREE.HemisphereLight(0xffe4b8, 0x3b4d2b, 0.92);
scene.add(hemi);

const sun = new THREE.DirectionalLight(0xffcc88, 2.15);
sun.position.set(18, 17, 14);
sun.castShadow = qualityMode !== 'fast';
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.camera.near = 2;
sun.shadow.camera.far = 68;
sun.shadow.camera.left = -22;
sun.shadow.camera.right = 22;
sun.shadow.camera.top = 22;
sun.shadow.camera.bottom = -22;
sun.shadow.bias = -0.0008;
scene.add(sun);

// --- World, Effects, Skills, SFX & Roster State ---
const biome = buildBiome(scene);
biome.setQuality(qualityMode);
const effects = new EffectsManager(scene, overlayLayer, xpDropLayer);
const skills = new SkillTracker();
const sfx = new SoundEngine();
const music = new MusicEngine();
const characters = new Map();
let selectedAgentId = null;
let followAgentId = null;
let lastActiveAgentId = null;
let autoFollowActive = false;
let desiredFollowZoom = null;
let liveConnected = false;

// Multi-Boss & Multi-Spot Varrock Boss Fight state
const bossState = {
  active: false,
  hp: 100,
  failing: false,
  lastHitAt: 0,
  bossIndex: -1,
  spotIndex: -1,
  boss: BOSS_CATALOG[0],
  spot: BOSS_SPAWN_SPOTS[0],
  anchor: new THREE.Vector3(BOSS_SPAWN_SPOTS[0].x, BOSS_CATALOG[0].anchorY, BOSS_SPAWN_SPOTS[0].z),
};

function spawnBossEncounter(failing = false, forceNew = false) {
  if (!bossState.active || forceNew) {
    // Pick a different boss AND a different Varrock spawn clearing!
    const nextBossChoices = BOSS_CATALOG.map((_, i) => i).filter((i) => i !== bossState.bossIndex);
    const nextSpotChoices = BOSS_SPAWN_SPOTS.map((_, i) => i).filter((i) => i !== bossState.spotIndex);
    bossState.bossIndex = nextBossChoices[Math.floor(Math.random() * nextBossChoices.length)];
    bossState.spotIndex = nextSpotChoices[Math.floor(Math.random() * nextSpotChoices.length)];
    bossState.boss = BOSS_CATALOG[bossState.bossIndex];
    bossState.spot = BOSS_SPAWN_SPOTS[bossState.spotIndex];
    bossState.hp = 100;
    bossState.anchor.set(bossState.spot.x, bossState.boss.anchorY, bossState.spot.z);
    effects.spawnBurst(new THREE.Vector3(bossState.spot.x, 1.4, bossState.spot.z), bossState.boss.sparkHex, 14, 3.0);
    addChatLine(
      `<span class="chat-warn">⚔️ ${bossState.boss.name} (lvl-${bossState.boss.level}) spawned at <b>${bossState.spot.name}</b>!</span>`
    );
  }
  bossState.active = true;
  bossState.failing = failing;
  bossState.lastHitAt = performance.now();
  biome.setBossState(true, bossState.failing, false, bossState.boss.id, bossState.spot);
}

// Context Window Scroll Stack state (0-100%)
let contextPct = 12;
let contextWarnedHigh = false;
function updateContextUsage(pct, opts = {}) {
  const prev = contextPct;
  const next = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
  contextPct = next;
  biome.setContextPct(contextPct);

  if (orbContext) orbContext.textContent = `${contextPct}%`;
  if (orbCtxWrap) {
    orbCtxWrap.classList.toggle('warn', contextPct >= 60 && contextPct < 80);
    orbCtxWrap.classList.toggle('critical', contextPct >= 80);
    orbCtxWrap.title =
      contextPct >= 80
        ? `Context ${contextPct}% — Overflowing! Run /compact soon.`
        : `Context Scroll Stack (${contextPct}%) — click to compact in Demo Mode`;
  }

  const wasCompacted = Boolean(opts.compacted) || (prev >= 55 && next <= prev - 35);
  if (wasCompacted) {
    contextWarnedHigh = false;
    effects.spawnBurst(biome.getContextAnchor(), 0xfacc15, 16, 3.2);
    sfx.playHandoff();
    if (!opts.silent) {
      addChatLine(`<span class="chat-xp">Context compacted to ${contextPct}%! Scroll stack cleared.</span>`);
    }
    return;
  }

  if (contextPct >= 80 && !contextWarnedHigh) {
    contextWarnedHigh = true;
    effects.spawnBurst(biome.getContextAnchor(), 0xef4444, 10, 2.4);
    sfx.playApprovalAlert();
    if (!opts.silent) {
      addChatLine(
        `<span class="chat-warn">📜 Context stack is towering (${contextPct}%) — consider running /compact!</span>`
      );
    }
  } else if (contextPct < 70) {
    contextWarnedHigh = false;
  }
}
biome.setContextPct(contextPct);
if (orbCtxWrap) {
  orbCtxWrap.addEventListener('click', () => {
    if (!liveConnected) updateContextUsage(10, { compacted: true });
  });
}

// Tab-title Approval Alert flasher
const BASE_TITLE = document.title;
let approvalAlertActive = false;
setInterval(() => {
  if (!approvalAlertActive) {
    if (document.title !== BASE_TITLE) document.title = BASE_TITLE;
    return;
  }
  document.title = document.title.startsWith('⚠️') ? '🔔 Tab Back to Terminal!' : '⚠️ Approval Needed — Varrock';
}, 900);

function resolveAtmosphere(index) {
  const entry = ATMOSPHERES[index % ATMOSPHERES.length];
  if (entry.key !== 'clock') return { preset: entry, label: entry.label };
  const hr = new Date().getHours();
  if (hr >= 10 && hr < 16) return { preset: ATMOSPHERES[1], label: `Clock (${hr}:00)` };
  if ((hr >= 6 && hr < 10) || (hr >= 16 && hr < 19)) return { preset: ATMOSPHERES[0], label: `Clock (${hr}:00)` };
  return { preset: ATMOSPHERES[2], label: `Clock (${hr}:00)` };
}

let currentCityIndex = 0;
let currentCity = OSRS_CITIES[0];

function applyAtmosphere(index) {
  atmoIndex = index % ATMOSPHERES.length;
  const { preset: a, label } = resolveAtmosphere(atmoIndex);
  scene.background.setHex(a.sky);
  scene.fog.color.setHex(a.fog);
  if (currentCity.skyTint) {
    scene.background.lerp(new THREE.Color(currentCity.skyTint), currentCity.id === 'morytania' ? 0.72 : 0.42);
  }
  if (currentCity.fogTint) {
    scene.fog.color.lerp(new THREE.Color(currentCity.fogTint), currentCity.id === 'morytania' ? 0.72 : 0.42);
  }
  hemi.color.setHex(a.hemiSky);
  hemi.groundColor.setHex(a.hemiGround);
  hemi.intensity = currentCity.id === 'morytania' ? a.hemiInt * 0.75 : a.hemiInt;
  sun.color.setHex(a.sunCol);
  sun.intensity = currentCity.id === 'morytania' ? a.sunInt * 0.65 : a.sunInt;
  sun.position.set(...a.sunPos);
  renderer.toneMappingExposure = a.exposure;
  biome.setAtmosphere(a.key);
  atmoBtn.textContent = label;
}

function selectCity(cityId, silent = false) {
  const idx = OSRS_CITIES.findIndex((c) => c.id === cityId);
  currentCityIndex = idx >= 0 ? idx : 0;
  currentCity = biome.setCity(OSRS_CITIES[currentCityIndex].id);
  applyAtmosphere(atmoIndex);

  // Relocate active boss (if any) and every hero cleanly onto the new city's layout!
  if (bossState.active) {
    bossState.spotIndex = 0;
    bossState.spot = BOSS_SPAWN_SPOTS[0];
    bossState.anchor.set(bossState.spot.x, bossState.boss.anchorY, bossState.spot.z);
    biome.setBossState(true, bossState.failing, false, bossState.boss.id, bossState.spot);
  }
  for (const ch of characters.values()) {
    ch.relocateForCity(bossState.active ? bossState.spot : null);
  }

  if (brandCityTitle) brandCityTitle.textContent = currentCity.name;
  if (cityBtn) cityBtn.textContent = `City: ${currentCity.shortName}`;
  document.querySelectorAll('[data-city]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.city === currentCity.id);
  });
  try {
    localStorage.setItem('gielinorcode_city', currentCity.id);
  } catch {
    // ignore storage errors
  }
  if (!silent) {
    effects.spawnBurst(new THREE.Vector3(STATIONS.campfire.x, 1.6, STATIONS.campfire.z), 0x38bdf8, 18, 3.6);
    effects.spawnBurst(new THREE.Vector3(STATIONS.campfire.x, 2.2, STATIONS.campfire.z), 0xfacc15, 10, 2.8);
    sfx.playHandoff();
    addChatLine(
      `<span class="chat-xp">✨ Teleported to <b>${currentCity.name}</b> (${currentCity.subtitle})!</span>`
    );
  }
}

try {
  const savedCity = localStorage.getItem('gielinorcode_city');
  selectCity(savedCity || 'varrock', true);
} catch {
  selectCity('varrock', true);
}
setInterval(() => {
  if (ATMOSPHERES[atmoIndex].key === 'clock') applyAtmosphere(atmoIndex);
}, 60_000);

function updateFollowButtons() {
  if (followAgentId && characters.has(followAgentId)) {
    const ch = characters.get(followAgentId);
    followBtn.textContent = `Following: ${ch.agent.name}`;
    followBtn.classList.add('active');
  } else {
    followAgentId = null;
    followBtn.textContent = 'Follow: Off';
    followBtn.classList.remove('active');
  }
  autoFollowBtn.classList.toggle('active', autoFollowActive);
  autoFollowBtn.textContent = autoFollowActive ? 'Auto-Follow: On' : 'Auto-Follow';
}

function startFollowing(agentId, zoomClose = true) {
  if (!agentId || !characters.has(agentId)) {
    followAgentId = null;
    desiredFollowZoom = null;
    updateFollowButtons();
    return;
  }
  selectedAgentId = agentId;
  followAgentId = agentId;
  // Closer RuneLite third-person follow angle
  if (zoomClose) desiredFollowZoom = 7.4;
  updateSelectionVisuals();
  renderAgentList();
  updateFollowButtons();
}

function resetOverview() {
  followAgentId = null;
  desiredFollowZoom = null;
  camera.position.set(1.2, 15.2, 20.6);
  controls.target.set(0, 1.2, -1.4);
  updateFollowButtons();
}

function addChatLine(html) {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const row = document.createElement('div');
  row.className = 'chat-entry';
  row.innerHTML = `<span class="chat-time">[${hh}:${mm}]</span>${html}`;
  chatLines.appendChild(row);
  while (chatLines.children.length > 60) {
    chatLines.firstChild.remove();
  }
  chatLines.scrollTop = chatLines.scrollHeight;
}

let inspectedSkillsId = 'squad';
let inspectedSkillName = null;

function openSkillsForAgent(agentId) {
  inspectedSkillsId = agentId || 'squad';
  controlPanel.classList.remove('collapsed');
  document.querySelectorAll('.osrs-tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === 'skills'));
  document.querySelectorAll('.tab-pane').forEach((p) => p.classList.toggle('hidden', p.id !== 'tab-skills'));
  renderSkillsTab();
}

function renderSkillsTab() {
  if (!skillsGridEl) return;
  if (inspectedSkillsId !== 'squad' && !characters.has(inspectedSkillsId)) {
    inspectedSkillsId = 'squad';
  }
  const targetChar = inspectedSkillsId === 'squad' ? null : characters.get(inspectedSkillsId);
  const queryId = targetChar ? targetChar.agent.id : 'squad';
  const snap = skills.getSkillSnapshot(queryId);

  totalXpValue.textContent = skills.getTotalXp('squad').toLocaleString();
  if (skillsOwnerTitle) {
    skillsOwnerTitle.textContent = targetChar ? `${targetChar.agent.name}'s Skills` : 'Squad Skills';
  }
  if (totalLevelBadge) {
    totalLevelBadge.textContent = `Total: ${skills.getTotalLevel(queryId)}`;
  }

  // Render Squad + Per-Agent Selector Pills
  if (skillsAgentPicker) {
    skillsAgentPicker.innerHTML = '';
    const pills = [
      { id: 'squad', label: 'Squad', color: '#eab308' },
      ...Array.from(characters.values()).map((c) => ({ id: c.agent.id, label: c.agent.name, color: c.agent.color || '#e67e22' })),
    ];
    for (const p of pills) {
      const btn = document.createElement('button');
      btn.className = `skill-pill ${inspectedSkillsId === p.id ? 'active' : ''}`;
      btn.innerHTML = `<span class="skill-pill-dot" style="background:${p.color}"></span><span>${p.label}</span>`;
      btn.addEventListener('click', () => {
        inspectedSkillsId = p.id;
        renderSkillsTab();
      });
      skillsAgentPicker.appendChild(btn);
    }
  }

  skillsGridEl.innerHTML = '';
  for (const s of snap) {
    const cell = document.createElement('div');
    cell.className = `skill-cell ${inspectedSkillName === s.id ? 'selected' : ''}`;
    cell.title = `${s.desc} (${s.xp.toLocaleString()} XP)`;
    cell.innerHTML = `
      <div class="skill-cell-top">
        <span>${s.icon}</span>
        <span class="skill-cell-lvl">${s.level}/99</span>
      </div>
      <div class="skill-cell-name">${s.id}</div>
      <div class="skill-bar"><div class="skill-bar-fill" style="width:${s.pct}%;background:${s.color}"></div></div>
    `;
    const showDetail = () => {
      inspectedSkillName = s.id;
      if (skillDetailBox) {
        const owner = targetChar ? targetChar.agent.name : 'Squad';
        skillDetailBox.innerHTML = `<b>${owner} · ${s.icon} ${s.id} (Lvl ${s.level})</b><br>${s.xp.toLocaleString()} XP · ${
          s.level >= 99 ? 'MAXED!' : `${s.toNext.toLocaleString()} XP to lvl ${s.level + 1}`
        }`;
      }
    };
    cell.addEventListener('mouseenter', showDetail);
    cell.addEventListener('click', () => {
      showDetail();
      renderSkillsTab();
    });
    skillsGridEl.appendChild(cell);
  }

  if (skillDetailBox) {
    const activeSkill = snap.find((s) => s.id === inspectedSkillName) || snap[0];
    const owner = targetChar ? targetChar.agent.name : 'Squad';
    const ownerXp = skills.getTotalXp(queryId);
    if (activeSkill && inspectedSkillName) {
      skillDetailBox.innerHTML = `<b>${owner} · ${activeSkill.icon} ${activeSkill.id} (Lvl ${activeSkill.level})</b><br>${activeSkill.xp.toLocaleString()} XP · ${
        activeSkill.level >= 99 ? 'MAXED!' : `${activeSkill.toNext.toLocaleString()} XP to lvl ${activeSkill.level + 1}`
      }`;
    } else {
      skillDetailBox.innerHTML = `<b>${owner} Total:</b> ${ownerXp.toLocaleString()} XP · Click any skill to inspect`;
    }
  }
}

function renderQuestTab() {
  if (!questStepsEl) return;
  if (questLoopsEl) questLoopsEl.textContent = String(skills.completedLoops);
  const iconFor = { done: '✓', active: '▶', failed: '✕', pending: '○' };
  questStepsEl.innerHTML = skills.questSteps
    .map(
      (q) => `<li class="quest-step ${q.state}">${iconFor[q.state] || '○'} <b>${q.role}:</b> ${q.label}</li>`
    )
    .join('');
}

function triggerApprovalNotification(agentName, tool) {
  approvalAlertActive = true;
  sfx.playApprovalAlert();
  if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && document.hidden) {
    try {
      new Notification(`Agent Approval Needed (${agentName})`, {
        body: `Tab back to approve ${tool || 'action'} in your terminal.`,
      });
    } catch {
      // ignore notification errors
    }
  }
}

function syncApprovalAlertFlag() {
  const anyWaiting = Array.from(characters.values()).some((c) => c.state.status === 'permission');
  approvalAlertActive = anyWaiting;
}

function handleActionPulse(character, anim) {
  const st = STATIONS[character.state.station];
  if (!st) return;

  const ok = character.state.ok !== false;
  sfx.playAction(anim, ok);

  if (anim === 'smith') {
    effects.spawnBurst(new THREE.Vector3(st.x + 0.55, 1.15, st.z + 0.15), 0xffb326, 8, 2.8);
  } else if (anim === 'mine') {
    effects.spawnBurst(new THREE.Vector3(st.x, 0.95, st.z), 0x38bdf8, 6, 2.2);
  } else if (anim === 'chop') {
    effects.spawnBurst(new THREE.Vector3(character.lookTarget.x, 1.05, character.lookTarget.z), 0xd4a373, 6, 2.3);
    const res = skills.addXp('Woodcutting', 6, character.agent.id);
    renderSkillsTab();
    if (res.leveledUp) {
      effects.spawnFireworks(character.pos);
      effects.showLevelUpBanner(character.agent.name, 'Woodcutting', res.level);
      sfx.playLevelUp();
    }
  } else if (anim === 'cast') {
    effects.spawnBurst(new THREE.Vector3(st.x, 2.55, st.z), 0xc084fc, 5, 1.7);
  } else if (anim === 'attack') {
    biome.triggerDummyHit();
    bossState.lastHitAt = performance.now();
    const bx = bossState.active ? bossState.spot.x : st.x;
    const bz = bossState.active ? bossState.spot.z : st.z;

    if (ok) {
      const hitVal = Math.floor(14 + Math.random() * 18);
      effects.spawnHitsplat(new THREE.Vector3(bx, 2.1, bz), camera, viewport, hitVal, 'red');
      effects.spawnBurst(new THREE.Vector3(bx, 1.4, bz), 0xfacc15, 7, 2.6);
      if (bossState.active) {
        bossState.hp = Math.max(0, bossState.hp - hitVal);
        if (bossState.hp <= 0) {
          // Boss defeated — golden OSRS Loot Beam right where it fell!
          const slain = bossState.boss;
          const spot = bossState.spot;
          biome.setBossState(false, false, true, slain.id, spot);
          bossState.active = false;
          bossState.hp = 100;
          effects.spawnFireworks(new THREE.Vector3(spot.x, 0.5, spot.z));
          sfx.playLevelUp();
          addChatLine(
            `<span class="chat-agent">${character.agent.name}</span> <span class="chat-xp">slayed ${slain.name} at ${spot.name}! Dropped: ${slain.loot}!</span>`
          );
        } else {
          biome.setBossState(true, false, false, bossState.boss.id, bossState.spot);
        }
      }
    } else {
      // Failing test run — Active Boss hits back!
      spawnBossEncounter(true, false);
      effects.spawnHitsplat(new THREE.Vector3(bossState.spot.x, 2.1, bossState.spot.z), camera, viewport, '0', 'blue');
      effects.spawnHitsplat(
        new THREE.Vector3(character.pos.x, 2.1, character.pos.z),
        camera,
        viewport,
        Math.floor(9 + Math.random() * 12),
        'red'
      );
      effects.spawnBurst(new THREE.Vector3(character.pos.x, 1.3, character.pos.z), bossState.boss.sparkHex, 8, 2.5);
    }
  }
}

function setRoster(agents) {
  const incomingIds = new Set(agents.map((a) => a.id));
  for (const [id, ch] of characters.entries()) {
    if (!incomingIds.has(id)) {
      ch.dispose();
      characters.delete(id);
    }
  }

  agents.forEach((agent, idx) => {
    if (!characters.has(agent.id)) {
      const ch = new AgentCharacter(agent, idx, scene, handleActionPulse);
      characters.set(agent.id, ch);
    } else {
      const ch = characters.get(agent.id);
      ch.agent.name = agent.name || ch.agent.name;
      ch.agent.description = agent.description || ch.agent.description;
    }
  });

  if (!selectedAgentId || !characters.has(selectedAgentId)) {
    selectedAgentId = agents[0]?.id || null;
  }
  if (followAgentId && !characters.has(followAgentId)) {
    followAgentId = null;
  }
  updateSelectionVisuals();
  renderAgentList();
  renderSkillsTab();
  renderQuestTab();
  updateOrbs();
  updateFollowButtons();
}

function applyAgentEvent(evt) {
  if (evt.type === 'context.update' && typeof evt.contextPct === 'number') {
    updateContextUsage(evt.contextPct);
    return;
  }
  if (evt.type === 'session.compacted') {
    updateContextUsage(typeof evt.contextPct === 'number' ? evt.contextPct : 12, { compacted: true });
    return;
  }
  if (typeof evt.contextPct === 'number') {
    updateContextUsage(evt.contextPct);
  }

  const agentId = evt.agentId || evt.agent || 'build';
  if (!characters.has(agentId)) {
    const newAgent = {
      id: agentId,
      name: evt.agentName || agentId.replace(/[-_]/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase()),
      color: evt.color || '#e67e22',
      description: evt.description || 'Active coding agent.',
    };
    setRoster([...Array.from(characters.values()).map((c) => c.agent), newAgent]);
  }

  const ch = characters.get(agentId);
  const status = evt.type === 'session.idle' ? 'idle' : evt.status || 'busy';
  const activity =
    evt.tool === 'sleep'
      ? { station: 'home', anim: 'sleep', skill: 'Construction', xp: 10, label: 'Sleeping at Home', chat: 'Heading home to nap...' }
      : mapToolToActivity(evt.tool, status);

  // Flying Messenger Owl handoff whenever a different hero takes over an active task!
  if (status !== 'idle' && lastActiveAgentId && lastActiveAgentId !== agentId && characters.has(lastActiveAgentId)) {
    const prevHero = characters.get(lastActiveAgentId);
    const st = STATIONS[activity.station];
    const accentHex = st ? parseInt(st.color.replace('#', ''), 16) : 0xfef08a;
    effects.spawnHandoffOwl(prevHero.pos, ch.pos, accentHex);
    sfx.playHandoff();
    addChatLine(
      `<span class="chat-agent">${prevHero.agent.name}</span> dispatched a messenger owl → <span class="chat-agent">${ch.agent.name}</span>`
    );
  }
  if (status !== 'idle') lastActiveAgentId = agentId;

  if (evt.type === 'tool.after' || (status !== 'idle' && activity.xp > 0) || evt.tool === 'sleep') {
    const gained = evt.xp || activity.xp;
    if (gained > 0) {
      const heroLeveled = ch.addXp(gained);
      const skillRes = skills.addXp(activity.skill, gained, agentId);
      const st = STATIONS[activity.station];
      effects.spawnXpDrop(activity.skill, gained, st?.color || '#f97316');
      renderSkillsTab();
      if (skillRes.leveledUp || heroLeveled) {
        const displayLvl = skillRes.leveledUp ? skillRes.level : ch.agent.level;
        ch.state.chat = `Level ${displayLvl} ${activity.skill}!`;
        ch.state.chatUntil = performance.now() + 4500;
        effects.spawnFireworks(ch.pos);
        effects.showLevelUpBanner(ch.agent.name, activity.skill, displayLvl);
        sfx.playLevelUp();
        addChatLine(
          `<span class="chat-agent">${ch.agent.name}</span> <span class="chat-xp">leveled up ${activity.skill} to ${displayLvl}!</span>`
        );
      }
    }
  }

  // Spawn or keep active boss BEFORE routing the hero so they run straight to the boss's clearing!
  if (activity.station === 'combat') {
    spawnBossEncounter(evt.ok === false, false);
  }
  ch.setActivity(activity, {
    status,
    tool: evt.tool,
    ok: evt.ok,
    bossSpot: activity.station === 'combat' ? bossState.spot : null,
  });

  // Update SWE Loop Quest Tracker
  if (status !== 'idle') {
    const loopDone = skills.updateQuestFromActivity(activity.station, evt.ok);
    renderQuestTab();
    if (loopDone) {
      effects.spawnFireworks(ch.pos);
      sfx.playLevelUp();
      addChatLine(`<span class="chat-xp">Quest Loop Complete! Total loops shipped: ${skills.completedLoops}</span>`);
    }
  }

  // Auto-Follow smoothly glides camera to whichever agent just became active!
  if (autoFollowActive && status !== 'idle') {
    startFollowing(agentId, followAgentId === null);
  }

  if (status === 'permission') {
    triggerApprovalNotification(ch.agent.name, evt.tool);
    addChatLine(
      `<span class="chat-agent">${ch.agent.name}</span> <span class="chat-warn">is waiting for permission (${evt.tool || 'action'})</span>`
    );
  } else if (status === 'idle') {
    addChatLine(`<span class="chat-agent">${ch.agent.name}</span> went idle (${activity.label}).`);
  } else {
    const toolLabel = evt.tool ? ` via <b>${evt.tool}</b>` : '';
    addChatLine(
      `<span class="chat-agent">${ch.agent.name}</span> started ${activity.skill}${toolLabel}${evt.ok === false ? ' <span class="chat-warn">(FAILED)</span>' : ''}.`
    );
  }

  syncApprovalAlertFlag();
  renderAgentList();
  updateOrbs();
}

function updateSelectionVisuals() {
  for (const [id, ch] of characters.entries()) {
    ch.setSelected(id === selectedAgentId);
  }
}

function updateOrbs() {
  const all = Array.from(characters.values());
  const activeCount = all.filter((c) => c.state.status !== 'idle').length;
  orbActive.textContent = String(activeCount);
  orbTotal.textContent = String(all.length);
}

function renderAgentList() {
  agentListEl.innerHTML = '';
  let idx = 1;
  for (const ch of characters.values()) {
    const isFollowed = ch.agent.id === followAgentId;
    const card = document.createElement('div');
    card.className = `agent-card ${ch.agent.id === selectedAgentId ? 'selected' : ''}`;
    card.innerHTML = `
      <span class="agent-swatch" style="background:${ch.agent.color || '#e67e22'}"></span>
      <div class="agent-meta">
        <div class="agent-name-row">
          <span class="agent-name">${idx}. ${ch.agent.name}</span>
          <span class="agent-lvl">${isFollowed ? 'CAM' : `lvl-${ch.agent.level}`}</span>
        </div>
        <div class="agent-status">${ch.state.label}</div>
      </div>
    `;
    card.addEventListener('click', () => {
      if (isFollowed) {
        followAgentId = null;
        desiredFollowZoom = null;
        updateFollowButtons();
        renderAgentList();
      } else {
        startFollowing(ch.agent.id, true);
      }
    });
    agentListEl.appendChild(card);
    idx++;
  }
}

// --- Raycasting for OSRS Hover Hint & Right-Click Context Menu ---
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();

function pickInteractable(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  const hits = raycaster.intersectObjects(scene.children, true);
  for (const h of hits) {
    if (h.object.userData?.interact) {
      return h.object.userData.interact;
    }
  }
  return null;
}

canvas.addEventListener('mousemove', (e) => {
  const hit = pickInteractable(e.clientX, e.clientY);
  if (!hit) {
    hoverHint.innerHTML = '';
    return;
  }
  if (hit.type === 'agent') {
    const ch = characters.get(hit.id);
    hoverHint.innerHTML = `Follow / Examine <span class="target-agent">${hit.name}</span> (lvl-${ch?.agent.level || 1})`;
  } else {
    hoverHint.innerHTML = `Examine <span class="target-station">${hit.name}</span>`;
  }
});

canvas.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  const hit = pickInteractable(e.clientX, e.clientY);
  if (!hit) {
    contextMenu.classList.add('hidden');
    return;
  }

  const items = [];
  if (hit.type === 'agent') {
    const ch = characters.get(hit.id);
    items.push({
      html: `Follow <span class="ctx-agent">${hit.name}</span>`,
      onClick: () => startFollowing(hit.id, true),
    });
    items.push({
      html: `Inspect Skills <span class="ctx-agent">${hit.name}</span>`,
      onClick: () => openSkillsForAgent(hit.id),
    });
    items.push({
      html: `Examine <span class="ctx-agent">${hit.name}</span>`,
      onClick: () => {
        if (ch) addChatLine(`<span class="chat-examine">${getExamineLine(ch.agent)}</span>`);
      },
    });
    items.push({
      html: `Send to Horvik's Anvil <span class="ctx-agent">${hit.name}</span>`,
      onClick: () => applyAgentEvent({ agentId: hit.id, status: 'busy', tool: 'edit' }),
    });
  } else if (hit.id === 'context') {
    items.push({
      html: `Examine <span class="ctx-target">Context Scroll Stack (${contextPct}%)</span>`,
      onClick: () => {
        const msg =
          contextPct >= 80
            ? `Context Scroll Stack (${contextPct}%): Precariously towering and spilling across Varrock Square! Time to run /compact.`
            : contextPct >= 60
              ? `Context Scroll Stack (${contextPct}%): Piling up noticeably — consider compacting soon.`
              : `Context Scroll Stack (${contextPct}%): Neat stack of parchment scrolls and logs. Plenty of context headroom.`;
        addChatLine(`<span class="chat-examine">${msg}</span>`);
      },
    });
    if (!liveConnected) {
      items.push({
        html: `Add Papers <span class="ctx-target">(+18% Context)</span>`,
        onClick: () => updateContextUsage(Math.min(100, contextPct + 18)),
      });
      items.push({
        html: `Compact Stack <span class="ctx-target">(/compact)</span>`,
        onClick: () => updateContextUsage(10, { compacted: true }),
      });
    }
  } else {
    const st = STATIONS[hit.id];
    items.push({
      html: `Examine <span class="ctx-target">${hit.name}</span>`,
      onClick: () => {
        if (st) addChatLine(`<span class="chat-examine">${st.examine}</span>`);
      },
    });
    if (selectedAgentId) {
      const toolForStation = {
        anvil: 'edit',
        mine: 'grep',
        altar: '',
        combat: 'bash',
        pond: '',
        campfire: '',
      };
      items.push({
        html: `Send selected agent to <span class="ctx-target">${hit.name}</span>`,
        onClick: () =>
          applyAgentEvent({
            agentId: selectedAgentId,
            status: hit.id === 'pond' || hit.id === 'campfire' ? 'idle' : hit.id === 'altar' ? 'thinking' : 'busy',
            tool: toolForStation[hit.id] || '',
          }),
      });
    }
  }
  items.push({ html: 'Cancel', onClick: () => {} });

  contextMenu.innerHTML = `<div class="ctx-header">Choose Option</div>`;
  for (const item of items) {
    const row = document.createElement('div');
    row.className = 'ctx-item';
    row.innerHTML = item.html;
    row.addEventListener('click', () => {
      contextMenu.classList.add('hidden');
      item.onClick();
    });
    contextMenu.appendChild(row);
  }

  contextMenu.style.left = `${Math.min(e.clientX, window.innerWidth - 210)}px`;
  contextMenu.style.top = `${Math.min(e.clientY, window.innerHeight - 160)}px`;
  contextMenu.classList.remove('hidden');
});

window.addEventListener('click', (e) => {
  if (!contextMenu.contains(e.target)) {
    contextMenu.classList.add('hidden');
  }
});

// --- Minimap Rendering ---
function drawMinimap() {
  const w = minimapCanvas.width;
  const h = minimapCanvas.height;
  const cx = w / 2;
  const cy = h / 2;
  const scale = 4.5;

  minimapCtx.clearRect(0, 0, w, h);
  minimapCtx.fillStyle = currentCity.miniGrass || '#335c24';
  minimapCtx.fillRect(0, 0, w, h);

  const cid = currentCity.id;
  if (cid === 'lumbridge') {
    // River Lum flowing N-S down East + West Castle + Road across Bridge
    minimapCtx.fillStyle = currentCity.miniWater;
    minimapCtx.fillRect(cx + 7.4 * scale - 9, 0, 18, h);
    minimapCtx.fillStyle = currentCity.miniPlaza;
    minimapCtx.fillRect(cx - 9.2 * scale, cy - 18, 44, 38);
    minimapCtx.fillRect(cx - 9 * scale, cy - 1.2 * scale - 6, 98, 12);
  } else if (cid === 'kourend') {
    // Central Kourend Castle Island + Square Moat + 4 Bridges
    minimapCtx.fillStyle = currentCity.miniWater;
    minimapCtx.fillRect(cx - 28, cy - 1.6 * scale - 28, 56, 56);
    minimapCtx.fillStyle = currentCity.miniPlaza;
    minimapCtx.fillRect(cx - 16, cy - 1.6 * scale - 16, 32, 32);
    minimapCtx.fillRect(cx - 6, cy - 1.6 * scale - 46, 12, 92);
    minimapCtx.fillRect(cx - 46, cy - 1.6 * scale - 6, 92, 12);
  } else if (cid === 'prifddinas') {
    // Giant Circular Crystal Lagoon + Central Spire + 6 Star Bridges
    minimapCtx.fillStyle = currentCity.miniWater;
    minimapCtx.beginPath();
    minimapCtx.arc(cx, cy, 45, 0, Math.PI * 2);
    minimapCtx.fill();
    minimapCtx.strokeStyle = currentCity.miniPlaza;
    minimapCtx.lineWidth = 7;
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI + Math.PI / 6;
      minimapCtx.beginPath();
      minimapCtx.moveTo(cx - Math.cos(a) * 52, cy - Math.sin(a) * 52);
      minimapCtx.lineTo(cx + Math.cos(a) * 52, cy + Math.sin(a) * 52);
      minimapCtx.stroke();
    }
    minimapCtx.fillStyle = currentCity.miniPlaza;
    minimapCtx.beginPath();
    minimapCtx.arc(cx, cy, 15, 0, Math.PI * 2);
    minimapCtx.fill();
  } else if (cid === 'morytania') {
    // Sunken West/SW Swamp Bog + Wooden Boardwalks + NW Cathedral Crag
    minimapCtx.fillStyle = currentCity.miniWater;
    minimapCtx.fillRect(0, cy - 12, cx + 6, h);
    minimapCtx.fillStyle = '#5c3c22';
    minimapCtx.fillRect(cx - 34, cy + 2, 42, 8);
    minimapCtx.fillRect(cx - 10, cy + 2, 8, 38);
    minimapCtx.fillStyle = currentCity.miniPlaza;
    minimapCtx.fillRect(0, 0, cx - 14, cy - 14);
  } else {
    // Varrock Square cross-avenues & SW canal
    minimapCtx.fillStyle = currentCity.miniPlaza || '#8b877d';
    minimapCtx.fillRect(cx - 21, cy - 13, 42, 38);
    minimapCtx.fillRect(cx - 8, cy - 54, 16, 102);
    minimapCtx.fillRect(cx - 48, cy - 1, 96, 13);
    minimapCtx.fillStyle = currentCity.miniWater || '#25709b';
    minimapCtx.beginPath();
    minimapCtx.arc(cx + STATIONS.pond.x * scale, cy + STATIONS.pond.z * scale, 11, 0, Math.PI * 2);
    minimapCtx.fill();
  }

  for (const st of Object.values(STATIONS)) {
    minimapCtx.fillStyle = st.color;
    minimapCtx.fillRect(cx + st.x * scale - 3, cy + st.z * scale - 3, 6, 6);
  }

  if (bossState.active) {
    const bx = cx + bossState.spot.x * scale;
    const by = cy + bossState.spot.z * scale;
    minimapCtx.fillStyle = bossState.boss.color || '#ef4444';
    minimapCtx.beginPath();
    minimapCtx.arc(bx, by, 5.2, 0, Math.PI * 2);
    minimapCtx.fill();
    minimapCtx.strokeStyle = '#ffffff';
    minimapCtx.lineWidth = 1.4;
    minimapCtx.stroke();
  }

  for (const ch of characters.values()) {
    const px = cx + ch.pos.x * scale;
    const py = cy + ch.pos.z * scale;
    minimapCtx.fillStyle = ch.agent.id === followAgentId ? '#00e5ff' : ch.agent.id === selectedAgentId ? '#ffffff' : '#ffff00';
    minimapCtx.beginPath();
    minimapCtx.arc(px, py, 3.8, 0, Math.PI * 2);
    minimapCtx.fill();
    minimapCtx.strokeStyle = '#000';
    minimapCtx.lineWidth = 1;
    minimapCtx.stroke();
  }

  const az = Math.atan2(camera.position.x - controls.target.x, camera.position.z - controls.target.z);
  if (Math.abs(az - lastCompassAz) > 0.005) {
    compassBtn.style.transform = `rotate(${-az}rad)`;
    lastCompassAz = az;
  }
}
let lastCompassAz = NaN;

compassBtn.addEventListener('click', resetOverview);

followBtn.addEventListener('click', () => {
  if (followAgentId) {
    followAgentId = null;
    desiredFollowZoom = null;
    updateFollowButtons();
    renderAgentList();
  } else {
    startFollowing(selectedAgentId || Array.from(characters.keys())[0], true);
  }
});

autoFollowBtn.addEventListener('click', () => {
  autoFollowActive = !autoFollowActive;
  updateFollowButtons();
  addChatLine(
    autoFollowActive
      ? '<b>Auto-Follow enabled:</b> camera will smoothly track whichever agent is active.'
      : '<b>Auto-Follow disabled.</b>'
  );
});

const WEATHER_MODES = [
  { key: 'clear', label: 'Weather: Clear' },
  { key: 'snow', label: 'Weather: Snow' },
  { key: 'rain', label: 'Weather: Rain' },
];
let weatherIdx = 0;
function cycleWeather() {
  weatherIdx = (weatherIdx + 1) % WEATHER_MODES.length;
  const w = WEATHER_MODES[weatherIdx];
  biome.setWeather(w.key);
  weatherBtn.textContent = w.label;
  weatherBtn.classList.toggle('active', w.key !== 'clear');
}
weatherBtn.addEventListener('click', cycleWeather);

function syncQualityButton() {
  if (!qualityBtn) return;
  const fast = qualityMode === 'fast';
  qualityBtn.textContent = fast ? 'Quality: Fast' : 'Quality: HD';
  qualityBtn.classList.toggle('active', fast);
}

function applyQuality(mode, opts = {}) {
  const next = mode === 'fast' ? 'fast' : 'hd';
  const changed = next !== qualityMode;
  qualityMode = next;
  const fast = next === 'fast';

  renderer.setPixelRatio(
    fast
      ? Math.min(window.devicePixelRatio || 1, 0.85)
      : Math.min(window.devicePixelRatio || 1, 1.25)
  );
  renderer.setSize(viewport.clientWidth, viewport.clientHeight);
  renderer.shadowMap.enabled = !fast;
  sun.castShadow = !fast;
  renderer.shadowMap.needsUpdate = true;
  biome.setQuality(next);

  if (changed) {
    // Recompile scene shaders so shadow sampling is genuinely stripped in Fast mode
    scene.traverse((obj) => {
      if (obj.isMesh && obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (m && m.isMaterial) m.needsUpdate = true;
        }
      }
    });
  }

  if (opts.persist) {
    userForcedQuality = true;
    try {
      localStorage.setItem(QUALITY_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }
  syncQualityButton();
}

function toggleQuality() {
  const next = qualityMode === 'fast' ? 'hd' : 'fast';
  applyQuality(next, { persist: true });
  addChatLine(
    next === 'fast'
      ? '<b>Fast Mode enabled:</b> shadows disabled &amp; 30 FPS cap for smooth performance.'
      : '<b>HD Mode enabled:</b> real-time shadows &amp; 60 FPS rendering.'
  );
}
if (qualityBtn) qualityBtn.addEventListener('click', toggleQuality);
syncQualityButton();

function toggleSound() {
  const on = sfx.toggle();
  soundBtn.textContent = on ? 'SFX: On' : 'SFX: Off';
  soundBtn.classList.toggle('active', on);
  if (on && typeof Notification !== 'undefined' && Notification.permission === 'default') {
    Notification.requestPermission().catch(() => {});
  }
}
soundBtn.addEventListener('click', toggleSound);

function renderMusicPlayer() {
  const cur = music.currentTrack;
  musicBtn.textContent = music.enabled ? `♪ ${cur.title}` : 'Music: Off';
  musicBtn.classList.toggle('active', music.enabled);
  if (musicNowPlayingEl) {
    musicNowPlayingEl.textContent = music.enabled ? `Playing: ${cur.title}` : 'Muted';
  }
  if (musicTrackListEl) {
    musicTrackListEl.innerHTML = '';
    OSRS_TRACKS.forEach((tr, idx) => {
      const btn = document.createElement('button');
      btn.className = `music-track-btn ${music.enabled && idx === music.trackIndex ? 'active' : ''}`;
      btn.innerHTML = `<span>♪ ${tr.title}</span><span class="music-track-sub">${tr.subtitle}</span>`;
      btn.addEventListener('click', () => {
        if (!music.enabled) music.toggle();
        music.playTrack(idx);
        renderMusicPlayer();
        addChatLine(`<span class="chat-xp">Now playing: ♪ ${tr.title}</span>`);
      });
      musicTrackListEl.appendChild(btn);
    });
  }
}

function toggleMusic() {
  const on = music.toggle();
  renderMusicPlayer();
  if (on) addChatLine(`<span class="chat-xp">Now playing: ♪ ${music.currentTrack.title}</span>`);
}
music.onTrackChange = renderMusicPlayer;
musicBtn.addEventListener('click', toggleMusic);
if (musicVolEl) {
  musicVolEl.addEventListener('input', () => music.setVolume(musicVolEl.value));
}
renderMusicPlayer();

atmoBtn.addEventListener('click', () => applyAtmosphere(atmoIndex + 1));
if (cityBtn) {
  cityBtn.addEventListener('click', () => {
    selectCity(OSRS_CITIES[(currentCityIndex + 1) % OSRS_CITIES.length].id);
  });
}
document.querySelectorAll('[data-city]').forEach((btn) => {
  btn.addEventListener('click', () => selectCity(btn.dataset.city));
});

// OSRS Panel Tab Switching (Agents / Skills / Quest / Music)
document.querySelectorAll('.osrs-tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    const target = tab.dataset.tab;
    document.querySelectorAll('.osrs-tab').forEach((t) => t.classList.toggle('active', t === tab));
    document.querySelectorAll('.tab-pane').forEach((p) => p.classList.toggle('hidden', p.id !== `tab-${target}`));
  });
});

// Keyboard shortcuts: 1-4 follow agent, Tab cycle, C city, F follow, A auto-follow, W weather, Q quality, M SFX, B Music, Space lighting, Esc overview
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
  const ids = Array.from(characters.keys());
  if (e.key >= '1' && e.key <= '9') {
    const idx = Number(e.key) - 1;
    if (ids[idx]) startFollowing(ids[idx], true);
  } else if (e.key === 'Tab') {
    e.preventDefault();
    if (ids.length === 0) return;
    const cur = ids.indexOf(followAgentId || selectedAgentId);
    startFollowing(ids[(cur + 1) % ids.length], true);
  } else if (e.key.toLowerCase() === 'c') {
    selectCity(OSRS_CITIES[(currentCityIndex + 1) % OSRS_CITIES.length].id);
  } else if (e.key.toLowerCase() === 'f') {
    followBtn.click();
  } else if (e.key.toLowerCase() === 'a') {
    autoFollowBtn.click();
  } else if (e.key.toLowerCase() === 'w') {
    cycleWeather();
  } else if (e.key.toLowerCase() === 'q') {
    toggleQuality();
  } else if (e.key.toLowerCase() === 'm') {
    toggleSound();
  } else if (e.key.toLowerCase() === 'b') {
    toggleMusic();
  } else if (e.key === 'Escape') {
    resetOverview();
  } else if (e.key === ' ') {
    e.preventDefault();
    applyAtmosphere(atmoIndex + 1);
  }
});

// --- Demo Simulator & UI Controls ---
const simulator = new DemoSimulator((evt) => {
  if (!liveConnected) {
    applyAgentEvent(evt);
    if (evt.status !== 'idle') {
      if (contextPct >= 94) {
        updateContextUsage(12, { compacted: true });
      } else {
        updateContextUsage(Math.min(100, contextPct + 5));
      }
    }
  }
});

function loadPreset(presetKey) {
  const agents = ROSTER_PRESETS[presetKey] || ROSTER_PRESETS.squad;
  document.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.preset === presetKey);
  });
  setRoster(agents);
  simulator.setRoster(agents);
  addChatLine(
    `Loaded preset: <b>${agents.length} ${agents.length === 1 ? 'agent' : 'agents'}</b> (${agents.map((a) => a.name).join(', ')}).`
  );
}

document.querySelectorAll('[data-preset]').forEach((btn) => {
  btn.addEventListener('click', () => {
    liveConnected = false;
    connBadge.textContent = 'Demo Mode';
    connBadge.className = 'badge badge-demo';
    loadPreset(btn.dataset.preset);
  });
});

document.querySelectorAll('[data-sim-action]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const action = btn.dataset.simAction;
    if (action === 'context-up') {
      updateContextUsage(Math.min(100, contextPct + 18));
      return;
    }
    if (action === 'compact') {
      updateContextUsage(10, { compacted: true });
      return;
    }
    const targetId = selectedAgentId || Array.from(characters.keys())[0] || 'build';
    if (action === 'next-boss') {
      spawnBossEncounter(false, true);
      applyAgentEvent({ type: 'agent.activity', agentId: targetId, status: 'busy', tool: 'bash', ok: true });
      return;
    }
    if (action === 'idle') {
      applyAgentEvent({ type: 'session.idle', agentId: targetId, status: 'idle' });
    } else if (action === 'sleep') {
      applyAgentEvent({ type: 'agent.activity', agentId: targetId, status: 'idle', tool: 'sleep' });
    } else if (action === 'fail') {
      applyAgentEvent({ type: 'agent.activity', agentId: targetId, status: 'busy', tool: 'bash', ok: false });
    } else if (action === 'thinking') {
      applyAgentEvent({ type: 'agent.activity', agentId: targetId, status: 'thinking', tool: '' });
    } else if (action === 'permission') {
      applyAgentEvent({ type: 'agent.activity', agentId: targetId, status: 'permission', tool: 'bash' });
    } else {
      applyAgentEvent({ type: 'agent.activity', agentId: targetId, status: 'busy', tool: action, ok: true });
    }
  });
});

autoSimToggle.addEventListener('change', () => {
  simulator.setEnabled(autoSimToggle.checked && !liveConnected);
});

togglePanelBtn.addEventListener('click', () => {
  controlPanel.classList.toggle('collapsed');
});

// --- Live Localhost OpenCode Bridge Connection (SSE) ---
async function connectLiveBridge() {
  try {
    const res = await fetch('/api/state', { cache: 'no-store' });
    if (!res.ok) throw new Error('Bridge unavailable');
    const snapshot = await res.json();
    skills.syncFromBridge().then((changed) => {
      if (changed) renderSkillsTab();
    });
    if (typeof snapshot.contextPct === 'number' && snapshot.contextPct > 0) {
      updateContextUsage(snapshot.contextPct, { silent: true });
    }
    if (Array.isArray(snapshot.agents) && snapshot.agents.length > 0) {
      liveConnected = true;
      simulator.setEnabled(false);
      connBadge.textContent = 'Live Connected';
      connBadge.className = 'badge badge-live';
      setRoster(snapshot.agents);
      addChatLine(
        `Connected to local bridge (${snapshot.agents.length} configured ${
          snapshot.agents.length === 1 ? 'agent' : 'agents'
        }).`
      );
      if (snapshot.states) {
        for (const [agentId, st] of Object.entries(snapshot.states)) {
          applyAgentEvent({ agentId, ...st });
        }
      }
    }

    const es = new EventSource('/events');
    es.onmessage = (msg) => {
      try {
        const data = JSON.parse(msg.data);
        if (data.type === 'roster' && Array.isArray(data.agents) && data.agents.length > 0) {
          liveConnected = true;
          simulator.setEnabled(false);
          connBadge.textContent = 'Live Connected';
          connBadge.className = 'badge badge-live';
          setRoster(data.agents);
        } else if (data.type && data.type !== 'ping') {
          liveConnected = true;
          simulator.setEnabled(false);
          connBadge.textContent = 'Live Connected';
          connBadge.className = 'badge badge-live';
          applyAgentEvent(data);
        }
      } catch {
        // ignore malformed frames
      }
    };
  } catch {
    // Stay smoothly in offline Demo Mode when running Vite standalone
  }
}

loadPreset('squad');
if (isSoftwareWebGL && qualityMode === 'fast') {
  addChatLine(
    '<b>Fast Mode auto-enabled:</b> software WebGL detected (press <b>Q</b> or click Quality to toggle HD).'
  );
}
connectLiveBridge();

// --- Resize & Render Loop ---
window.addEventListener('resize', () => {
  const w = viewport.clientWidth;
  const h = viewport.clientHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
});

const clock = new THREE.Clock();
const desiredTarget = new THREE.Vector3();
const prevTarget = new THREE.Vector3();
const targetDelta = new THREE.Vector3();
const camOffset = new THREE.Vector3();
const sleepingSlots = new Set();
const bossOverlayInfo = { active: false, hpPct: 100, failing: false, anchor: bossState.anchor, label: '', color: '' };
const ctxOverlayInfo = { pct: 12, anchor: null };

let lastRenderAt = 0;
let lastMinimapAt = 0;
let avgFrameMs = 16.7;
let perfFrames = 0;
let autoDowngraded = false;

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    clock.getDelta();
    lastRenderAt = performance.now();
  }
});

function animate(nowMs = performance.now()) {
  requestAnimationFrame(animate);
  // Zero GPU/CPU draw while tabbed back to OpenCode or another workspace!
  if (document.hidden) return;

  // Cap Fast Mode to ~30 FPS so laptops & software WebGL stay cool and responsive
  if (qualityMode === 'fast' && nowMs - lastRenderAt < 31) return;

  const frameMs = lastRenderAt > 0 ? nowMs - lastRenderAt : 16.7;
  lastRenderAt = nowMs;

  // Auto-downgrade from HD to Fast if sustained low FPS (<19 FPS) is detected
  if (qualityMode === 'hd' && !userForcedQuality && !autoDowngraded && frameMs < 500) {
    avgFrameMs = avgFrameMs * 0.92 + frameMs * 0.08;
    perfFrames++;
    if (perfFrames >= 45 && avgFrameMs > 52) {
      autoDowngraded = true;
      applyQuality('fast', { persist: false });
      addChatLine(
        '<b>Fast Mode auto-enabled</b> for smoother FPS (click <b>Quality</b> or press <b>Q</b> to switch back).'
      );
    }
  }

  const dt = Math.min(clock.getDelta(), 0.065);
  const elapsed = clock.elapsedTime;

  // Smooth RuneLite Follow-Cam (moves target + camera together; supports sleeping cottages!)
  if (followAgentId && characters.has(followAgentId)) {
    const ch = characters.get(followAgentId);
    if (ch.isSleepingInside && ch.homeRoofAnchor) {
      desiredTarget.set(ch.homeRoofAnchor.x, 2.6, ch.homeRoofAnchor.z);
    } else {
      desiredTarget.set(ch.pos.x, 1.35, ch.pos.z);
    }
    prevTarget.copy(controls.target);
    controls.target.lerp(desiredTarget, Math.min(1, dt * 5.0));
    targetDelta.subVectors(controls.target, prevTarget);
    camera.position.add(targetDelta);

    if (desiredFollowZoom !== null) {
      camOffset.subVectors(camera.position, controls.target);
      const curDist = camOffset.length();
      const nextDist = THREE.MathUtils.lerp(curDist, desiredFollowZoom, Math.min(1, dt * 4.0));
      camOffset.setLength(nextDist);
      camera.position.copy(controls.target).add(camOffset);
      if (Math.abs(curDist - desiredFollowZoom) < 0.25) {
        desiredFollowZoom = null;
      }
    }
  }

  // Sync sleeping cottage chimney smoke + auto-dismiss boss when no agent is fighting
  sleepingSlots.clear();
  let anyoneFighting = false;
  const charList = [];
  for (const ch of characters.values()) {
    ch.update(elapsed, dt);
    charList.push(ch);
    if (ch.isSleepingInside) sleepingSlots.add(ch.slotIndex % 4);
    if (ch.state.anim === 'attack' && ch.state.status !== 'idle') anyoneFighting = true;
  }
  biome.setSleepingCottages(sleepingSlots);
  if (bossState.active && !anyoneFighting && nowMs - bossState.lastHitAt > 4000) {
    bossState.active = false;
    biome.setBossState(false, false, false);
  }

  controls.update();
  biome.update(elapsed, dt);
  effects.update(dt);

  bossOverlayInfo.active = bossState.active;
  bossOverlayInfo.hpPct = bossState.hp;
  bossOverlayInfo.failing = bossState.failing;
  bossOverlayInfo.anchor = bossState.anchor;
  bossOverlayInfo.label = `${bossState.boss.name} (lvl-${bossState.boss.level})`;
  bossOverlayInfo.color = bossState.boss.color;
  ctxOverlayInfo.pct = contextPct;
  ctxOverlayInfo.anchor = biome.getContextAnchor();

  effects.syncOverlays(charList, camera, viewport, bossOverlayInfo, ctxOverlayInfo);

  // Throttle 2D minimap canvas redraws to ~10 FPS
  if (nowMs - lastMinimapAt >= 100) {
    lastMinimapAt = nowMs;
    drawMinimap();
  }

  renderer.render(scene, camera);
}
animate();
