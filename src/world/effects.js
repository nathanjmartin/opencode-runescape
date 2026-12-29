import * as THREE from 'three';

/**
 * 3D spark / rune / rock-chip particle bursts plus classic OSRS
 * 2D screen-projected overlays (yellow overhead text, hitsplats, XP drops).
 */
export class EffectsManager {
  constructor(scene, overlayLayer, xpDropLayer) {
    this.scene = scene;
    this.overlayLayer = overlayLayer;
    this.xpDropLayer = xpDropLayer;
    this.particles = [];
    this.agentOverlays = new Map();
    this.sharedGeo = new THREE.OctahedronGeometry(0.085, 0);
  }

  spawnBurst(origin, colorHex, count = 7, speed = 2.6) {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: colorHex });
      const mesh = new THREE.Mesh(this.sharedGeo, mat);
      mesh.position.copy(origin);
      const angle = Math.random() * Math.PI * 2;
      const mag = speed * (0.45 + Math.random() * 0.75);
      const vel = new THREE.Vector3(
        Math.cos(angle) * mag,
        1.8 + Math.random() * 2.2,
        Math.sin(angle) * mag
      );
      this.scene.add(mesh);
      this.particles.push({ mesh, vel, life: 0.55 + Math.random() * 0.35, maxLife: 0.9 });
    }
  }

  spawnXpDrop(skill, amount, color = '#f97316') {
    if (!amount) return;
    const el = document.createElement('div');
    el.className = 'xp-drop';
    el.innerHTML = `<span class="xp-skill-tag" style="background:${color}">${skill}</span><span>+${amount} XP</span>`;
    this.xpDropLayer.appendChild(el);
    setTimeout(() => el.remove(), 2150);
  }

  spawnHitsplat(worldPos, camera, viewportEl, value, variant = 'red') {
    const pt = this.project(worldPos, camera, viewportEl);
    if (!pt.visible) return;
    const el = document.createElement('div');
    el.className = `hitsplat ${variant}`;
    el.style.left = `${pt.x}px`;
    el.style.top = `${pt.y}px`;
    el.textContent = String(value);
    this.overlayLayer.appendChild(el);
    setTimeout(() => el.remove(), 1200);
  }

  syncOverlays(characters, camera, viewportEl) {
    const activeIds = new Set(characters.map((c) => c.agent.id));
    for (const [id, dom] of this.agentOverlays.entries()) {
      if (!activeIds.has(id)) {
        dom.wrap.remove();
        this.agentOverlays.delete(id);
      }
    }

    const now = performance.now();
    for (const ch of characters) {
      let dom = this.agentOverlays.get(ch.agent.id);
      if (!dom) {
        const wrap = document.createElement('div');
        wrap.className = 'overhead-wrap';
        const chat = document.createElement('div');
        chat.className = 'overhead-chat';
        const bar = document.createElement('div');
        bar.className = 'overhead-bar';
        const barFill = document.createElement('div');
        barFill.className = 'overhead-bar-fill';
        bar.appendChild(barFill);
        const plate = document.createElement('div');
        plate.className = 'overhead-nameplate';
        wrap.append(chat, bar, plate);
        this.overlayLayer.appendChild(wrap);
        dom = { wrap, chat, bar, barFill, plate };
        this.agentOverlays.set(ch.agent.id, dom);
      }

      const pt = this.project(ch.getOverheadAnchor(), camera, viewportEl);
      if (!pt.visible) {
        dom.wrap.style.display = 'none';
        continue;
      }

      dom.wrap.style.display = 'flex';
      dom.wrap.style.left = `${pt.x}px`;
      dom.wrap.style.top = `${pt.y}px`;

      const showChat = ch.state.chat && now < ch.state.chatUntil;
      dom.chat.textContent = showChat ? ch.state.chat : '';
      dom.chat.classList.toggle('alert', ch.state.status === 'permission');

      const busy = ch.state.status !== 'idle';
      dom.bar.style.display = busy ? 'block' : 'none';
      dom.barFill.style.width = ch.state.status === 'permission' ? '45%' : '100%';
      dom.barFill.style.background = ch.state.status === 'permission' ? '#eab308' : '#22c55e';

      dom.plate.textContent = `${ch.agent.name} (lvl-${ch.agent.level})`;
    }
  }

  project(worldPos, camera, viewportEl) {
    const v = worldPos.clone().project(camera);
    const visible = v.z >= -1 && v.z <= 1;
    return {
      visible,
      x: (v.x * 0.5 + 0.5) * viewportEl.clientWidth,
      y: (-v.y * 0.5 + 0.5) * viewportEl.clientHeight,
    };
  }

  update(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        p.mesh.material.dispose();
        this.particles.splice(i, 1);
        continue;
      }
      p.vel.y -= 7.2 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += dt * 6;
      p.mesh.rotation.y += dt * 5;
      const s = Math.max(0.01, p.life / p.maxLife);
      p.mesh.scale.setScalar(s);
    }
  }
}
