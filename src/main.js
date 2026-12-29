import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { buildBiome } from './world/biome.js';
import { AgentCharacter } from './world/character.js';
import { EffectsManager } from './world/effects.js';
import { STATIONS, mapToolToActivity, getExamineLine } from './state/mapping.js';
import { ROSTER_PRESETS, DemoSimulator } from './state/simulator.js';

// --- DOM References ---
const viewport = document.getElementById('viewport');
const canvas = document.getElementById('scene-canvas');
const overlayLayer = document.getElementById('overlay-layer');
const xpDropLayer = document.getElementById('xp-drop-layer');
const hoverHint = document.getElementById('hover-hint');
const connBadge = document.getElementById('conn-badge');
const totalXpValue = document.getElementById('total-xp-value');
const orbActive = document.getElementById('orb-active');
const orbTotal = document.getElementById('orb-total');
const chatLines = document.getElementById('chat-lines');
const agentListEl = document.getElementById('agent-list');
const controlPanel = document.getElementById('control-panel');
const togglePanelBtn = document.getElementById('toggle-panel-btn');
const autoSimToggle = document.getElementById('auto-sim-toggle');
const contextMenu = document.getElementById('context-menu');
const compassBtn = document.getElementById('compass-btn');
const minimapCanvas = document.getElementById('minimap-canvas');
const minimapCtx = minimapCanvas.getContext('2d');

// --- Three.js Renderer, Scene & Lighting ---
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(viewport.clientWidth, viewport.clientHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9ac5e3);
scene.fog = new THREE.Fog(0x9ac5e3, 25, 56);

const camera = new THREE.PerspectiveCamera(42, viewport.clientWidth / viewport.clientHeight, 0.1, 140);
camera.position.set(1.2, 15.2, 20.6);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.target.set(0, 1.2, -1.4);
controls.minDistance = 7;
controls.maxDistance = 32;
controls.maxPolarAngle = Math.PI / 2.22;
controls.minPolarAngle = 0.32;

// Warm golden-hour RuneLite 117 HD sunlight
const hemi = new THREE.HemisphereLight(0xcbe6ff, 0x3b4d2b, 1.05);
scene.add(hemi);

const sun = new THREE.DirectionalLight(0xffeed0, 1.85);
sun.position.set(15, 24, 14);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.near = 2;
sun.shadow.camera.far = 64;
sun.shadow.camera.left = -20;
sun.shadow.camera.right = 20;
sun.shadow.camera.top = 20;
sun.shadow.camera.bottom = -20;
sun.shadow.bias = -0.0008;
scene.add(sun);

// --- World, Effects & Roster State ---
const biome = buildBiome(scene);
const effects = new EffectsManager(scene, overlayLayer, xpDropLayer);
const characters = new Map();
let selectedAgentId = null;
let totalXp = 0;
let liveConnected = false;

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

function handleActionPulse(character, anim) {
  const st = STATIONS[character.state.station];
  if (!st) return;

  if (anim === 'smith') {
    effects.spawnBurst(new THREE.Vector3(st.x + 0.35, 1.05, st.z + 0.15), 0xffb326, 8, 2.8);
  } else if (anim === 'mine') {
    effects.spawnBurst(new THREE.Vector3(st.x, 0.95, st.z), 0x38bdf8, 6, 2.2);
  } else if (anim === 'cast') {
    effects.spawnBurst(new THREE.Vector3(st.x, 2.35, st.z), 0xc084fc, 5, 1.7);
  } else if (anim === 'attack') {
    biome.triggerDummyHit();
    const ok = character.state.ok !== false;
    const hitVal = ok ? Math.floor(8 + Math.random() * 14) : 0;
    effects.spawnHitsplat(
      new THREE.Vector3(st.x, 1.85, st.z),
      camera,
      viewport,
      ok ? hitVal : 'FAIL',
      ok ? 'red' : 'blue'
    );
    effects.spawnBurst(new THREE.Vector3(st.x, 1.3, st.z), ok ? 0xfacc15 : 0xef4444, 6, 2.4);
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
  updateSelectionVisuals();
  renderAgentList();
  updateOrbs();
}

function applyAgentEvent(evt) {
  const agentId = evt.agentId || evt.agent || 'build';
  if (!characters.has(agentId)) {
    const newAgent = {
      id: agentId,
      name: evt.agentName || agentId.replace(/[-_]/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase()),
      color: evt.color || '#e67e22',
      description: evt.description || 'Active OpenCode agent.',
    };
    setRoster([...Array.from(characters.values()).map((c) => c.agent), newAgent]);
  }

  const ch = characters.get(agentId);
  const status = evt.type === 'session.idle' ? 'idle' : evt.status || 'busy';
  const activity = mapToolToActivity(evt.tool, status);

  // Award XP when a tool finishes or starts
  if (evt.type === 'tool.after' || (status !== 'idle' && activity.xp > 0)) {
    const gained = evt.xp || activity.xp;
    if (gained > 0) {
      totalXp += gained;
      totalXpValue.textContent = totalXp.toLocaleString();
      const leveledUp = ch.addXp(gained);
      const st = STATIONS[activity.station];
      effects.spawnXpDrop(activity.skill, gained, st?.color || '#f97316');
      if (leveledUp) {
        ch.state.chat = `Congratulations! Level ${ch.agent.level}!`;
        ch.state.chatUntil = performance.now() + 4200;
        addChatLine(
          `<span class="chat-agent">${ch.agent.name}</span> <span class="chat-xp">advanced to level ${ch.agent.level}!</span>`
        );
      }
    }
  }

  ch.setActivity(activity, { status, tool: evt.tool, ok: evt.ok });

  if (status === 'permission') {
    addChatLine(
      `<span class="chat-agent">${ch.agent.name}</span> <span class="chat-warn">is waiting for permission (${evt.tool || 'action'})</span>`
    );
  } else if (status === 'idle') {
    addChatLine(`<span class="chat-agent">${ch.agent.name}</span> went idle (${activity.label}).`);
  } else {
    const toolLabel = evt.tool ? ` via <b>${evt.tool}</b>` : '';
    addChatLine(
      `<span class="chat-agent">${ch.agent.name}</span> started ${activity.skill}${toolLabel}.`
    );
  }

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
  for (const ch of characters.values()) {
    const card = document.createElement('div');
    card.className = `agent-card ${ch.agent.id === selectedAgentId ? 'selected' : ''}`;
    card.innerHTML = `
      <span class="agent-swatch" style="background:${ch.agent.color || '#e67e22'}"></span>
      <div class="agent-meta">
        <div class="agent-name-row">
          <span class="agent-name">${ch.agent.name}</span>
          <span class="agent-lvl">lvl-${ch.agent.level}</span>
        </div>
        <div class="agent-status">${ch.state.label}</div>
      </div>
    `;
    card.addEventListener('click', () => {
      selectedAgentId = ch.agent.id;
      updateSelectionVisuals();
      renderAgentList();
      focusCameraOn(ch.pos);
    });
    agentListEl.appendChild(card);
  }
}

function focusCameraOn(targetPos) {
  controls.target.set(targetPos.x, 0.9, targetPos.z);
}

// --- Raycasting for OSRS Hover Hint & Right-Click Context Menu ---
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
let hoveredTarget = null;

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
  hoveredTarget = hit;
  if (!hit) {
    hoverHint.innerHTML = '';
    return;
  }
  if (hit.type === 'agent') {
    const ch = characters.get(hit.id);
    hoverHint.innerHTML = `Examine <span class="target-agent">${hit.name}</span> (lvl-${ch?.agent.level || 1})`;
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
      html: `Focus <span class="ctx-agent">${hit.name}</span>`,
      onClick: () => {
        selectedAgentId = hit.id;
        updateSelectionVisuals();
        renderAgentList();
        if (ch) focusCameraOn(ch.pos);
      },
    });
    items.push({
      html: `Examine <span class="ctx-agent">${hit.name}</span>`,
      onClick: () => {
        if (ch) addChatLine(`<span class="chat-examine">${getExamineLine(ch.agent)}</span>`);
      },
    });
    items.push({
      html: `Send to Anvil <span class="ctx-agent">${hit.name}</span>`,
      onClick: () => applyAgentEvent({ agentId: hit.id, status: 'busy', tool: 'edit' }),
    });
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
  minimapCtx.fillStyle = '#335c24';
  minimapCtx.fillRect(0, 0, w, h);

  // Dirt paths
  minimapCtx.strokeStyle = '#927950';
  minimapCtx.lineWidth = 8;
  minimapCtx.beginPath();
  minimapCtx.moveTo(cx, cy - 34);
  minimapCtx.lineTo(cx, cy + 16);
  minimapCtx.moveTo(cx - 28, cy + 7);
  minimapCtx.lineTo(cx + 28, cy + 7);
  minimapCtx.moveTo(cx - 28, cy - 15);
  minimapCtx.lineTo(cx + 28, cy - 15);
  minimapCtx.stroke();

  // Pond water circle
  minimapCtx.fillStyle = '#25709b';
  minimapCtx.beginPath();
  minimapCtx.arc(cx + STATIONS.pond.x * scale, cy + STATIONS.pond.z * scale, 11, 0, Math.PI * 2);
  minimapCtx.fill();

  // Stations
  for (const st of Object.values(STATIONS)) {
    minimapCtx.fillStyle = st.color;
    minimapCtx.fillRect(cx + st.x * scale - 3, cy + st.z * scale - 3, 6, 6);
  }

  // Agents as classic OSRS bright yellow/white dots
  for (const ch of characters.values()) {
    const px = cx + ch.pos.x * scale;
    const py = cy + ch.pos.z * scale;
    minimapCtx.fillStyle = ch.agent.id === selectedAgentId ? '#ffffff' : '#ffff00';
    minimapCtx.beginPath();
    minimapCtx.arc(px, py, 3.6, 0, Math.PI * 2);
    minimapCtx.fill();
    minimapCtx.strokeStyle = '#000';
    minimapCtx.lineWidth = 1;
    minimapCtx.stroke();
  }

  // Update compass needle rotation to match camera azimuth
  const az = Math.atan2(camera.position.x - controls.target.x, camera.position.z - controls.target.z);
  compassBtn.style.transform = `rotate(${-az}rad)`;
}

compassBtn.addEventListener('click', () => {
  camera.position.set(1.2, 15.2, 20.6);
  controls.target.set(0, 1.2, -1.4);
});

// --- Demo Simulator & UI Controls ---
const simulator = new DemoSimulator((evt) => {
  if (!liveConnected) applyAgentEvent(evt);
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
    const targetId = selectedAgentId || Array.from(characters.keys())[0] || 'build';
    if (action === 'idle') {
      applyAgentEvent({ type: 'session.idle', agentId: targetId, status: 'idle' });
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
    if (Array.isArray(snapshot.agents) && snapshot.agents.length > 0) {
      liveConnected = true;
      simulator.setEnabled(false);
      connBadge.textContent = 'Live OpenCode';
      connBadge.className = 'badge badge-live';
      setRoster(snapshot.agents);
      addChatLine(
        `Connected to local OpenCode bridge (${snapshot.agents.length} configured ${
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
          connBadge.textContent = 'Live OpenCode';
          connBadge.className = 'badge badge-live';
          setRoster(data.agents);
        } else if (data.type && data.type !== 'ping') {
          liveConnected = true;
          simulator.setEnabled(false);
          connBadge.textContent = 'Live OpenCode';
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

// Start with 3-agent squad in demo mode until a live OpenCode bridge responds
loadPreset('squad');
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
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  const elapsed = clock.elapsedTime;

  controls.update();
  biome.update(elapsed, dt);
  for (const ch of characters.values()) {
    ch.update(elapsed, dt);
  }
  effects.update(dt);
  effects.syncOverlays(Array.from(characters.values()), camera, viewport);
  drawMinimap();

  renderer.render(scene, camera);
}
animate();
