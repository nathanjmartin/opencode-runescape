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
    this.owls = [];
    this.agentOverlays = new Map();
    this.sharedGeo = new THREE.OctahedronGeometry(0.085, 0);
    this.sparkMats = new Map();
    this._projVec = new THREE.Vector3();
    this._owlVec = new THREE.Vector3();
    this._bossDom = null;
    this._ctxDom = null;
  }

  _getSparkMat(colorHex) {
    let mat = this.sparkMats.get(colorHex);
    if (!mat) {
      mat = new THREE.MeshBasicMaterial({ color: colorHex });
      this.sparkMats.set(colorHex, mat);
    }
    return mat;
  }

  spawnBurst(origin, colorHex, count = 7, speed = 2.6) {
    const mat = this._getSparkMat(colorHex);
    for (let i = 0; i < count; i++) {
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

  spawnFireworks(origin) {
    const palette = [0xfef08a, 0xfacc15, 0xf97316, 0x38bdf8, 0xf43f5e];
    for (let wave = 0; wave < 3; wave++) {
      setTimeout(() => {
        const center = origin.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.7, 2.8 + wave * 0.55, (Math.random() - 0.5) * 0.7));
        for (let i = 0; i < 14; i++) {
          const col = palette[(i + wave) % palette.length];
          const mesh = new THREE.Mesh(this.sharedGeo, this._getSparkMat(col));
          mesh.position.copy(center);
          const theta = Math.random() * Math.PI * 2;
          const phi = Math.acos(2 * Math.random() - 1);
          const spd = 2.4 + Math.random() * 2.2;
          const vel = new THREE.Vector3(
            Math.sin(phi) * Math.cos(theta) * spd,
            Math.cos(phi) * spd + 1.4,
            Math.sin(phi) * Math.sin(theta) * spd
          );
          this.scene.add(mesh);
          this.particles.push({ mesh, vel, life: 0.95 + Math.random() * 0.4, maxLife: 1.35 });
        }
      }, wave * 240);
    }
  }

  spawnHandoffOwl(fromPos, toPos, accentHex = 0xfef08a) {
    const owl = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.24, 0),
      new THREE.MeshLambertMaterial({ color: 0xfef3c7, emissive: accentHex, emissiveIntensity: 0.55, flatShading: true })
    );
    owl.add(body);

    const wingGeo = new THREE.BoxGeometry(0.52, 0.05, 0.22);
    const wingMat = new THREE.MeshLambertMaterial({ color: 0xe7d6b5, emissive: accentHex, emissiveIntensity: 0.35, flatShading: true });
    const leftWing = new THREE.Mesh(wingGeo, wingMat);
    leftWing.position.set(-0.3, 0.05, 0);
    const rightWing = new THREE.Mesh(wingGeo, wingMat);
    rightWing.position.set(0.3, 0.05, 0);
    owl.add(leftWing, rightWing);

    // Carried scroll glow underneath
    const scroll = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.05, 0.32, 6),
      this._getSparkMat(accentHex)
    );
    scroll.rotation.z = Math.PI / 2;
    scroll.position.y = -0.22;
    owl.add(scroll);

    const start = fromPos.clone().add(new THREE.Vector3(0, 2.2, 0));
    const end = toPos.clone().add(new THREE.Vector3(0, 2.2, 0));
    owl.position.copy(start);
    this.scene.add(owl);
    this.owls.push({ group: owl, leftWing, rightWing, start, end, t: 0, duration: 1.15, accentHex, sparkAccum: 0 });
  }

  showLevelUpBanner(agentName, skill, level) {
    const existing = document.getElementById('levelup-banner');
    if (existing) existing.remove();
    const el = document.createElement('div');
    el.id = 'levelup-banner';
    el.className = 'levelup-banner';
    el.innerHTML = `
      <div class="levelup-title">Congratulations, ${agentName}!</div>
      <div class="levelup-sub">Your <b>${skill}</b> level is now <span class="levelup-num">${level}</span>!</div>
    `;
    this.overlayLayer.appendChild(el);
    setTimeout(() => el.remove(), 4200);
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
    el.style.left = `${Math.round(pt.x)}px`;
    el.style.top = `${Math.round(pt.y)}px`;
    el.textContent = String(value);
    this.overlayLayer.appendChild(el);
    setTimeout(() => el.remove(), 1200);
  }

  syncOverlays(characters, camera, viewportEl, bossInfo = null, contextInfo = null) {
    const vw = viewportEl.clientWidth;
    const vh = viewportEl.clientHeight;
    const activeIds = new Set();
    for (const ch of characters) activeIds.add(ch.agent.id);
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
        dom = {
          wrap, chat, bar, barFill, plate,
          visible: true, x: NaN, y: NaN,
          chatText: '', alert: false, busy: null, barW: '', barBg: '', plateText: '',
        };
        this.agentOverlays.set(ch.agent.id, dom);
      }

      const pt = this.project(ch.getOverheadAnchor(), camera, viewportEl, vw, vh);
      if (!pt.visible) {
        if (dom.visible) {
          dom.wrap.style.display = 'none';
          dom.visible = false;
        }
        continue;
      }

      if (!dom.visible) {
        dom.wrap.style.display = 'flex';
        dom.visible = true;
      }
      const rx = Math.round(pt.x);
      const ry = Math.round(pt.y);
      if (rx !== dom.x || ry !== dom.y) {
        dom.wrap.style.transform = `translate3d(${rx}px, ${ry}px, 0) translate(-50%, -100%)`;
        dom.x = rx;
        dom.y = ry;
      }

      const showChat = ch.state.chat && now < ch.state.chatUntil;
      const nextChat = showChat ? ch.state.chat : '';
      if (nextChat !== dom.chatText) {
        dom.chat.textContent = nextChat;
        dom.chatText = nextChat;
      }
      const isAlert = ch.state.status === 'permission';
      if (isAlert !== dom.alert) {
        dom.chat.classList.toggle('alert', isAlert);
        dom.alert = isAlert;
      }

      const busy = ch.state.status !== 'idle';
      if (busy !== dom.busy) {
        dom.bar.style.display = busy ? 'block' : 'none';
        dom.busy = busy;
      }
      const nextW = isAlert ? '45%' : '100%';
      if (nextW !== dom.barW) {
        dom.barFill.style.width = nextW;
        dom.barW = nextW;
      }
      const nextBg = isAlert ? '#eab308' : '#22c55e';
      if (nextBg !== dom.barBg) {
        dom.barFill.style.background = nextBg;
        dom.barBg = nextBg;
      }

      const nextPlate = ch.isSleepingInside
        ? `${ch.agent.name} (Sleeping)`
        : `${ch.agent.name} (lvl-${ch.agent.level})`;
      if (nextPlate !== dom.plateText) {
        dom.plate.textContent = nextPlate;
        dom.plateText = nextPlate;
      }
    }

    // Optional Boss HP Bar overlay above active Boss
    if (bossInfo && bossInfo.active) {
      if (!this._bossDom) {
        const wrap = document.createElement('div');
        wrap.id = 'boss-overlay';
        wrap.className = 'overhead-wrap';
        wrap.innerHTML = `<div class="boss-tag" id="boss-tag-text">Dark Wizard Bug (lvl-72)</div><div class="overhead-bar boss-bar"><div class="overhead-bar-fill" id="boss-hp-fill"></div></div>`;
        this.overlayLayer.appendChild(wrap);
        this._bossDom = {
          wrap,
          tag: wrap.querySelector('#boss-tag-text'),
          fill: wrap.querySelector('#boss-hp-fill'),
          visible: true, x: NaN, y: NaN, label: '', color: '', hpW: '', bg: '',
        };
      }
      const bd = this._bossDom;
      const bpt = this.project(bossInfo.anchor, camera, viewportEl, vw, vh);
      if (bpt.visible) {
        if (!bd.visible) { bd.wrap.style.display = 'flex'; bd.visible = true; }
        const rx = Math.round(bpt.x);
        const ry = Math.round(bpt.y);
        if (rx !== bd.x || ry !== bd.y) {
          bd.wrap.style.transform = `translate3d(${rx}px, ${ry}px, 0) translate(-50%, -100%)`;
          bd.x = rx; bd.y = ry;
        }
        const nextLabel = bossInfo.label || 'Dark Wizard Bug (lvl-72)';
        if (bd.tag && nextLabel !== bd.label) {
          bd.tag.textContent = nextLabel;
          bd.label = nextLabel;
        }
        if (bd.tag && bossInfo.color && bossInfo.color !== bd.color) {
          bd.tag.style.borderColor = bossInfo.color;
          bd.color = bossInfo.color;
        }
        const nextHpW = `${Math.max(0, Math.min(100, bossInfo.hpPct))}%`;
        if (bd.fill && nextHpW !== bd.hpW) {
          bd.fill.style.width = nextHpW;
          bd.hpW = nextHpW;
        }
        const nextBg = bossInfo.failing ? '#ef4444' : '#22c55e';
        if (bd.fill && nextBg !== bd.bg) {
          bd.fill.style.background = nextBg;
          bd.bg = nextBg;
        }
      } else if (bd.visible) {
        bd.wrap.style.display = 'none';
        bd.visible = false;
      }
    } else if (this._bossDom && this._bossDom.visible) {
      this._bossDom.wrap.style.display = 'none';
      this._bossDom.visible = false;
    }

    // Optional Context Scroll Stack floating warning badge when context >= 60%
    if (contextInfo && contextInfo.pct >= 60 && contextInfo.anchor) {
      if (!this._ctxDom) {
        const wrap = document.createElement('div');
        wrap.id = 'context-stack-overlay';
        wrap.className = 'overhead-wrap';
        wrap.innerHTML = `<div class="context-tag" id="context-tag-text"></div>`;
        this.overlayLayer.appendChild(wrap);
        this._ctxDom = {
          wrap,
          tag: wrap.querySelector('#context-tag-text'),
          visible: true, x: NaN, y: NaN, text: '', critical: false,
        };
      }
      const cd = this._ctxDom;
      const cpt = this.project(contextInfo.anchor, camera, viewportEl, vw, vh);
      if (cpt.visible) {
        if (!cd.visible) { cd.wrap.style.display = 'flex'; cd.visible = true; }
        const rx = Math.round(cpt.x);
        const ry = Math.round(cpt.y);
        if (rx !== cd.x || ry !== cd.y) {
          cd.wrap.style.transform = `translate3d(${rx}px, ${ry}px, 0) translate(-50%, -100%)`;
          cd.x = rx; cd.y = ry;
        }
        const high = contextInfo.pct >= 80;
        const nextText = high
          ? `📜 Context ${contextInfo.pct}% — /compact!`
          : `📜 Context ${contextInfo.pct}%`;
        if (cd.tag && nextText !== cd.text) {
          cd.tag.textContent = nextText;
          cd.text = nextText;
        }
        if (cd.tag && high !== cd.critical) {
          cd.tag.classList.toggle('critical', high);
          cd.critical = high;
        }
      } else if (cd.visible) {
        cd.wrap.style.display = 'none';
        cd.visible = false;
      }
    } else if (this._ctxDom && this._ctxDom.visible) {
      this._ctxDom.wrap.style.display = 'none';
      this._ctxDom.visible = false;
    }
  }

  project(worldPos, camera, viewportEl, vw = viewportEl.clientWidth, vh = viewportEl.clientHeight) {
    const v = this._projVec.copy(worldPos).project(camera);
    const visible = v.z >= -1 && v.z <= 1;
    return {
      visible,
      x: (v.x * 0.5 + 0.5) * vw,
      y: (-v.y * 0.5 + 0.5) * vh,
    };
  }

  update(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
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

    for (let i = this.owls.length - 1; i >= 0; i--) {
      const o = this.owls[i];
      o.t += dt / o.duration;
      if (o.t >= 1) {
        this.spawnBurst(o.end, o.accentHex, 6, 1.8);
        this.scene.remove(o.group);
        this.owls.splice(i, 1);
        continue;
      }
      const pos = this._owlVec.copy(o.start).lerp(o.end, o.t);
      pos.y += Math.sin(o.t * Math.PI) * 3.1;
      o.group.position.copy(pos);
      o.group.lookAt(o.end.x, pos.y, o.end.z);
      const flap = Math.sin(o.t * Math.PI * 12) * 0.65;
      o.leftWing.rotation.z = flap;
      o.rightWing.rotation.z = -flap;
      o.sparkAccum += dt;
      if (o.sparkAccum > 0.1) {
        o.sparkAccum = 0;
        this.spawnBurst(pos, o.accentHex, 1, 0.8);
      }
    }
  }
}
