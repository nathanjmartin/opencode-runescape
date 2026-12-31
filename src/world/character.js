import * as THREE from 'three';
import { STATIONS, ACTIVE_LAYOUT, inferArchetype } from '../state/mapping.js';

function flatMat(color, opts = {}) {
  const base = {
    color,
    flatShading: true,
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 0,
  };
  if ((opts.metalness ?? 0) > 0.45) {
    return new THREE.MeshPhongMaterial({
      ...base,
      specular: 0x778899,
      shininess: Math.round(28 + (1 - (opts.roughness ?? 0.35)) * 45),
    });
  }
  return new THREE.MeshLambertMaterial(base);
}

const ARCHETYPE_PALETTES = {
  knight: {
    torso: 0x3b8ea5, // Rune platebody
    legs: 0x2c6e82,
    trim: 0xfacc15,  // Rune (g) gold trim
    boots: 0x7c2d12,
    metalness: 0.65,
    hat: 'helm',
    shield: true,
  },
  wizard: {
    torso: 0x312e81, // Mystic blue/indigo robes
    legs: 0x1e1b4b,
    trim: 0x38bdf8,  // Arcane cyan trim
    boots: 0x1e293b,
    metalness: 0.15,
    hat: 'wizard',
    shield: false,
  },
  ranger: {
    torso: 0x3f6212, // Green d'hide
    legs: 0x365314,
    trim: 0xa16207,
    boots: 0x451a03,
    metalness: 0.15,
    hat: 'hood',
    shield: false,
  },
  smith: {
    torso: 0x78350f, // Master smith apron
    legs: 0x44403c,
    trim: 0xf97316,
    boots: 0x292524,
    metalness: 0.22,
    hat: 'bandana',
    shield: false,
  },
};

/**
 * Sculpted Old School RuneScape hero with shoulder pauldrons, belt,
 * boots, trimmed Skillcape, and authentic OSRS weapons/tools.
 */
export class AgentCharacter {
  constructor(agent, slotIndex, scene, onActionPulse) {
    this.agent = { ...agent, level: agent.level || 1, xp: agent.xp || 0 };
    this.slotIndex = slotIndex;
    this.scene = scene;
    this.onActionPulse = onActionPulse;
    this.archetype = inferArchetype(agent);

    this.state = {
      status: 'idle',
      station: 'campfire',
      anim: 'idle',
      label: 'Warming by Bonfire',
      chat: '',
      chatUntil: 0,
      tool: '',
      ok: true,
    };

    const startStation = STATIONS.campfire;
    const offset = startStation.standOffsets[slotIndex % startStation.standOffsets.length];
    this.pos = new THREE.Vector3(startStation.x + offset.x, 0.04, startStation.z + offset.z);
    this.target = this.pos.clone();
    this.lookTarget = new THREE.Vector3(startStation.x, 0, startStation.z);
    this.facing = Math.atan2(this.lookTarget.x - this.pos.x, this.lookTarget.z - this.pos.z);
    this._overheadAnchor = new THREE.Vector3();

    this.walkPhase = Math.random() * Math.PI * 2;
    this.actionPhase = 0;
    this.lastPulseBeat = -1;

    this.group = new THREE.Group();
    this.group.position.copy(this.pos);
    this.buildMesh();
    scene.add(this.group);
  }

  buildMesh() {
    const pal = ARCHETYPE_PALETTES[this.archetype] || ARCHETYPE_PALETTES.smith;
    const capeColor = new THREE.Color(this.agent.color || '#e67e22');

    const bodyPivot = new THREE.Group();
    this.bodyPivot = bodyPivot;
    this.group.add(bodyPivot);

    // Legs + OSRS Leather/Dragon Boots
    const legGeo = new THREE.BoxGeometry(0.24, 0.62, 0.26);
    legGeo.translate(0, -0.31, 0);
    const legMat = flatMat(pal.legs, { metalness: pal.metalness });
    const bootMat = flatMat(pal.boots, { roughness: 0.6 });

    const makeLeg = (x) => {
      const g = new THREE.Group();
      g.position.set(x, 0.72, 0);
      g.add(new THREE.Mesh(legGeo, legMat));
      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.22, 0.34), bootMat);
      boot.position.set(0, -0.6, 0.04);
      g.add(boot);
      return g;
    };
    this.leftLeg = makeLeg(-0.16);
    this.rightLeg = makeLeg(0.16);
    bodyPivot.add(this.leftLeg, this.rightLeg);

    // Tapered Platebody / Tunic + Belt + Chest Emblem
    const torso = new THREE.Mesh(
      new THREE.CylinderGeometry(0.36, 0.29, 0.76, 6),
      flatMat(pal.torso, { metalness: pal.metalness })
    );
    torso.scale.set(1.08, 1, 0.68);
    torso.position.set(0, 1.1, 0);
    torso.castShadow = true;
    bodyPivot.add(torso);

    const belt = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.12, 0.42), flatMat(0x2d1d11));
    belt.position.set(0, 0.78, 0);
    bodyPivot.add(belt);
    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 0.45), flatMat(pal.trim, { metalness: 0.75 }));
    buckle.position.set(0, 0.78, 0.01);
    bodyPivot.add(buckle);

    // Shoulder Pauldrons
    for (const sx of [-0.44, 0.44]) {
      const pauldron = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.2, 0),
        flatMat(pal.torso, { metalness: pal.metalness + 0.15 })
      );
      pauldron.position.set(sx, 1.44, 0);
      pauldron.scale.set(1.1, 0.85, 1.0);
      bodyPivot.add(pauldron);
    }

    // Trimmed OSRS Skillcape (color = agent hex color + vertical gold trim stripes!)
    const capeGroup = new THREE.Group();
    capeGroup.position.set(0, 1.46, -0.22);
    const capeMain = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.96, 0.07), flatMat(capeColor, { roughness: 0.82 }));
    capeMain.position.y = -0.48;
    capeMain.castShadow = true;
    capeGroup.add(capeMain);
    for (const tx of [-0.25, 0.25]) {
      const trim = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.96, 0.085), flatMat(pal.trim, { metalness: 0.45 }));
      trim.position.set(tx, -0.48, -0.005);
      capeGroup.add(trim);
    }
    capeGroup.rotation.x = 0.14;
    this.cape = capeGroup;
    bodyPivot.add(capeGroup);

    // Head
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.42, 0.4), flatMat(0xf1c29b));
    head.position.set(0, 1.72, 0);
    head.castShadow = true;
    bodyPivot.add(head);

    // Role Headgear
    if (pal.hat === 'helm') {
      const helm = new THREE.Mesh(
        new THREE.CylinderGeometry(0.27, 0.29, 0.46, 8),
        flatMat(0x4ea3c8, { metalness: 0.78, roughness: 0.28 })
      );
      helm.position.set(0, 1.76, 0);
      bodyPivot.add(helm);
      const visor = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.08, 0.1), flatMat(0x0f172a));
      visor.position.set(0, 1.76, 0.24);
      bodyPivot.add(visor);
      const plume = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.28, 0.44), flatMat(pal.trim, { emissive: pal.trim, emissiveIntensity: 0.2 }));
      plume.position.set(0, 2.08, -0.04);
      bodyPivot.add(plume);
    } else if (pal.hat === 'wizard') {
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.52, 0.07, 8), flatMat(0x312e81));
      brim.position.set(0, 1.94, 0);
      bodyPivot.add(brim);
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.33, 0.1, 8), flatMat(0x38bdf8, { emissive: 0x0ea5e9, emissiveIntensity: 0.5 }));
      band.position.set(0, 2.02, 0);
      bodyPivot.add(band);
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.31, 0.72, 7), flatMat(0x4338ca));
      cone.position.set(0, 2.36, -0.06);
      cone.rotation.x = -0.18;
      bodyPivot.add(cone);
    } else if (pal.hat === 'hood') {
      const hood = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32, 0), flatMat(0x365314));
      hood.position.set(0, 1.84, -0.04);
      bodyPivot.add(hood);
    } else {
      const hair = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.18, 0.44), flatMat(0x4a311e));
      hair.position.set(0, 1.96, -0.01);
      bodyPivot.add(hair);
      const headband = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.08, 0.45), flatMat(capeColor));
      headband.position.set(0, 1.88, 0);
      bodyPivot.add(headband);
    }

    // Articulated Arms + Gauntlets
    const armGeo = new THREE.BoxGeometry(0.2, 0.58, 0.22);
    armGeo.translate(0, -0.26, 0);
    const armMat = flatMat(pal.torso, { metalness: pal.metalness });

    const makeArm = (x) => {
      const g = new THREE.Group();
      g.position.set(x, 1.4, 0);
      g.add(new THREE.Mesh(armGeo, armMat));
      const glove = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.18, 0.24), flatMat(0x292524));
      glove.position.set(0, -0.56, 0);
      g.add(glove);
      return g;
    };
    this.leftArm = makeArm(-0.45);
    this.rightArm = makeArm(0.45);
    bodyPivot.add(this.leftArm, this.rightArm);

    if (pal.shield) {
      const shield = new THREE.Mesh(
        new THREE.BoxGeometry(0.1, 0.72, 0.5),
        flatMat(0x38bdf8, { metalness: 0.72, roughness: 0.3 })
      );
      shield.position.set(-0.14, -0.36, 0.16);
      this.leftArm.add(shield);
      const shieldTrim = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.45, 0.12), flatMat(pal.trim, { metalness: 0.7 }));
      shieldTrim.position.set(-0.15, -0.36, 0.16);
      this.leftArm.add(shieldTrim);
    }

    this.tools = this.buildTools();
    for (const mesh of Object.values(this.tools)) {
      mesh.visible = false;
      this.rightArm.add(mesh);
    }

    // Classic OSRS yellow ground target ring
    this.selectRing = new THREE.Mesh(
      new THREE.RingGeometry(0.58, 0.74, 20),
      new THREE.MeshBasicMaterial({ color: 0xffff00, side: THREE.DoubleSide })
    );
    this.selectRing.rotation.x = -Math.PI / 2;
    this.selectRing.position.y = 0.05;
    this.selectRing.visible = false;
    this.group.add(this.selectRing);

    this.group.traverse((child) => {
      if (child.isMesh && child !== this.selectRing) {
        child.userData.interact = {
          type: 'agent',
          id: this.agent.id,
          name: this.agent.name,
        };
      }
    });
  }

  buildTools() {
    // Smithing Hammer
    const hammer = new THREE.Group();
    const hHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.68, 6), flatMat(0x6b4423));
    hHandle.rotation.x = Math.PI / 2;
    hHandle.position.set(0, -0.56, 0.3);
    hammer.add(hHandle);
    const hHead = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.34), flatMat(0x9ca3af, { metalness: 0.8 }));
    hHead.position.set(0, -0.56, 0.6);
    hammer.add(hHead);

    // Rune Pickaxe
    const pickaxe = new THREE.Group();
    const pHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.9, 6), flatMat(0x6b4423));
    pHandle.rotation.x = Math.PI / 2;
    pHandle.position.set(0, -0.56, 0.36);
    pickaxe.add(pHandle);
    const pHead = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.11, 0.14), flatMat(0x38bdf8, { metalness: 0.78 }));
    pHead.position.set(0, -0.56, 0.76);
    pickaxe.add(pHead);

    // Iconic Rune Scimitar
    const sword = new THREE.Group();
    const sBlade = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.14, 1.02),
      flatMat(0x38bdf8, { metalness: 0.85, roughness: 0.2, emissive: 0x0284c7, emissiveIntensity: 0.25 })
    );
    sBlade.position.set(0, -0.56, 0.56);
    sword.add(sBlade);
    const sGuard = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.09, 0.09), flatMat(0xeab308, { metalness: 0.75 }));
    sGuard.position.set(0, -0.56, 0.12);
    sword.add(sGuard);

    // Mystic Battlestaff
    const staff = new THREE.Group();
    const stShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.5, 6), flatMat(0x5c3c22));
    stShaft.position.set(0, -0.18, 0.18);
    staff.add(stShaft);
    const stOrb = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.18, 0),
      flatMat(0xc084fc, { emissive: 0xa855f7, emissiveIntensity: 1.3 })
    );
    stOrb.position.set(0, 0.62, 0.18);
    staff.add(stOrb);

    // Fishing Rod
    const rod = new THREE.Group();
    const rPole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, 1.65, 5), flatMat(0x8c6239));
    rPole.rotation.x = Math.PI / 2 - 0.45;
    rPole.position.set(0, -0.22, 0.75);
    rod.add(rPole);

    // Classic Dragon / Rune Woodcutting Hatchet
    const hatchet = new THREE.Group();
    const axHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.82, 5), flatMat(0x6b4423));
    axHandle.rotation.x = Math.PI / 2;
    axHandle.position.set(0, -0.56, 0.34);
    hatchet.add(axHandle);
    const axBlade = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.3, 0.34),
      flatMat(0xdc2626, { metalness: 0.75, roughness: 0.25, emissive: 0x7f1d1d, emissiveIntensity: 0.2 })
    );
    axBlade.position.set(0, -0.56, 0.7);
    hatchet.add(axBlade);

    return { hammer, pickaxe, sword, staff, rod, hatchet };
  }

  setSelected(selected) {
    this.selectRing.visible = selected;
  }

  setActivity(activity, meta = {}) {
    this.state.status = meta.status || 'busy';
    this.state.station = activity.station;
    this.state.anim = activity.anim;
    this.state.label = activity.label;
    this.state.tool = meta.tool || '';
    this.state.ok = meta.ok ?? true;

    if (activity.chat) {
      this.state.chat = activity.chat;
      this.state.chatUntil = performance.now() + 3600;
    }

    const st = STATIONS[activity.station] || STATIONS.campfire;
    const combatSpot = activity.station === 'combat' && meta.bossSpot ? meta.bossSpot : null;
    const offsets = combatSpot ? combatSpot.standOffsets : st.standOffsets;
    const offset = offsets[this.slotIndex % offsets.length];
    const baseX = combatSpot ? combatSpot.x : st.x;
    const baseZ = combatSpot ? combatSpot.z : st.z;
    this.target.set(baseX + offset.x, 0.04, baseZ + offset.z);

    // For Woodcutting, face the active city's tree assigned to this slot!
    const treeCenters = ACTIVE_LAYOUT.treeCenters;
    if (activity.station === 'woodcut' && treeCenters.length > 0) {
      const tc = treeCenters[this.slotIndex % treeCenters.length];
      this.lookTarget.set(tc[0], 0, tc[1]);
    } else {
      this.lookTarget.set(baseX, 0, baseZ);
    }

    this.bodyPivot.visible = true;
    this.isSleepingInside = false;

    for (const mesh of Object.values(this.tools)) mesh.visible = false;
    if (activity.anim === 'smith') this.tools.hammer.visible = true;
    else if (activity.anim === 'mine') this.tools.pickaxe.visible = true;
    else if (activity.anim === 'attack') this.tools.sword.visible = true;
    else if (activity.anim === 'cast') this.tools.staff.visible = true;
    else if (activity.anim === 'fish') this.tools.rod.visible = true;
    else if (activity.anim === 'chop') this.tools.hatchet.visible = true;
  }

  relocateForCity(bossSpot = null) {
    const st = STATIONS[this.state.station] || STATIONS.campfire;
    const combatSpot = this.state.station === 'combat' && bossSpot ? bossSpot : null;
    const offsets = combatSpot ? combatSpot.standOffsets : st.standOffsets;
    const offset = offsets[this.slotIndex % offsets.length];
    const baseX = combatSpot ? combatSpot.x : st.x;
    const baseZ = combatSpot ? combatSpot.z : st.z;
    this.target.set(baseX + offset.x, 0.04, baseZ + offset.z);
    this.pos.copy(this.target);
    this.group.position.copy(this.pos);
    if (this.state.station === 'woodcut' && ACTIVE_LAYOUT.treeCenters.length > 0) {
      const tc = ACTIVE_LAYOUT.treeCenters[this.slotIndex % ACTIVE_LAYOUT.treeCenters.length];
      this.lookTarget.set(tc[0], 0, tc[1]);
    } else {
      this.lookTarget.set(baseX, 0, baseZ);
    }
    this.homeRoofAnchor = ACTIVE_LAYOUT.cottages[this.slotIndex % ACTIVE_LAYOUT.cottages.length]?.roof || null;
  }

  addXp(amount) {
    if (!amount) return false;
    this.agent.xp += amount;
    const newLevel = Math.min(99, 1 + Math.floor(Math.sqrt(this.agent.xp / 28)));
    const leveledUp = newLevel > this.agent.level;
    this.agent.level = newLevel;
    return leveledUp;
  }

  getOverheadAnchor() {
    if (this.isSleepingInside) {
      const roof = ACTIVE_LAYOUT.cottages[this.slotIndex % ACTIVE_LAYOUT.cottages.length]?.roof;
      if (roof) return this._overheadAnchor.set(roof.x, 5.3, roof.z);
      return this._overheadAnchor.set(this.pos.x + (this.pos.x < 0 ? -1.4 : 1.4), 5.3, this.pos.z);
    }
    return this._overheadAnchor.set(this.pos.x, this.pos.y + 2.65, this.pos.z);
  }

  update(time, dt) {
    const dx = this.target.x - this.pos.x;
    const dz = this.target.z - this.pos.z;
    const dist = Math.hypot(dx, dz);
    const moving = dist > 0.14;

    if (moving) {
      this.bodyPivot.visible = true;
      this.isSleepingInside = false;
      const speed = 3.6;
      const step = Math.min(dist, speed * dt);
      this.pos.x += (dx / dist) * step;
      this.pos.z += (dz / dist) * step;
      this.group.position.copy(this.pos);

      const desiredYaw = Math.atan2(dx, dz);
      this.facing = lerpAngle(this.facing, desiredYaw, Math.min(1, dt * 10));
      this.group.rotation.y = this.facing;

      this.walkPhase += dt * 10.5;
      const swing = Math.sin(this.walkPhase) * 0.65;
      this.leftLeg.rotation.x = swing;
      this.rightLeg.rotation.x = -swing;
      this.leftArm.rotation.x = -swing * 0.7;
      this.rightArm.rotation.x = swing * 0.7;
      this.bodyPivot.position.y = Math.abs(Math.sin(this.walkPhase)) * 0.08;
      this.cape.rotation.x = 0.25 + Math.abs(swing) * 0.24;
      this.lastPulseBeat = -1;
      return;
    }

    if (this.state.anim === 'sleep') {
      this.bodyPivot.visible = false;
      this.isSleepingInside = true;
      this.state.chat = 'Zzz...';
      this.state.chatUntil = performance.now() + 1000;
      return;
    }

    const stationYaw = Math.atan2(this.lookTarget.x - this.pos.x, this.lookTarget.z - this.pos.z);
    this.facing = lerpAngle(this.facing, stationYaw, Math.min(1, dt * 8));
    this.group.rotation.y = this.facing;

    this.leftLeg.rotation.x = THREE.MathUtils.lerp(this.leftLeg.rotation.x, 0, dt * 10);
    this.rightLeg.rotation.x = THREE.MathUtils.lerp(this.rightLeg.rotation.x, 0, dt * 10);
    this.bodyPivot.position.y = 0;

    this.actionPhase += dt;
    const anim = this.state.anim;

    if (anim === 'smith' || anim === 'mine' || anim === 'chop') {
      const speed = anim === 'smith' ? 6.5 : anim === 'chop' ? 4.8 : 5.2;
      const cycle = this.actionPhase * speed;
      const beat = Math.floor(cycle / (Math.PI * 2));
      const strike = Math.sin(cycle);
      this.rightArm.rotation.x = -1.45 + strike * 1.15;
      this.leftArm.rotation.x = -0.35;
      this.cape.rotation.x = 0.16 + Math.max(0, strike) * 0.15;

      if (beat !== this.lastPulseBeat && strike > 0.8) {
        this.lastPulseBeat = beat;
        this.onActionPulse?.(this, anim);
      }
    } else if (anim === 'attack') {
      const cycle = this.actionPhase * 6.0;
      const beat = Math.floor(cycle / (Math.PI * 2));
      const thrust = Math.sin(cycle);
      this.rightArm.rotation.x = -1.2 - thrust * 0.85;
      this.leftArm.rotation.x = -0.65;
      this.bodyPivot.position.y = Math.max(0, thrust) * 0.06;

      if (beat !== this.lastPulseBeat && thrust > 0.82) {
        this.lastPulseBeat = beat;
        this.onActionPulse?.(this, 'attack');
      }
    } else if (anim === 'cast') {
      const wave = Math.sin(time * 4.2 + this.slotIndex);
      this.rightArm.rotation.x = -2.25 + wave * 0.25;
      this.leftArm.rotation.x = -2.0 - wave * 0.25;
      this.bodyPivot.position.y = 0.05 + Math.sin(time * 3) * 0.04;
      this.cape.rotation.x = 0.28 + Math.sin(time * 5) * 0.08;

      const beat = Math.floor(this.actionPhase / 1.4);
      if (beat !== this.lastPulseBeat) {
        this.lastPulseBeat = beat;
        this.onActionPulse?.(this, 'cast');
      }
    } else if (anim === 'permission') {
      const wave = Math.sin(time * 9);
      this.rightArm.rotation.x = -2.7 + wave * 0.3;
      this.leftArm.rotation.x = 0;
      this.bodyPivot.position.y = Math.abs(Math.sin(time * 4.5)) * 0.1;
    } else if (anim === 'fish') {
      this.rightArm.rotation.x = -0.75 + Math.sin(time * 1.6) * 0.08;
      this.leftArm.rotation.x = -0.25;
      this.cape.rotation.x = 0.14;
    } else {
      const breath = Math.sin(time * 2.1 + this.slotIndex) * 0.06;
      this.rightArm.rotation.x = breath;
      this.leftArm.rotation.x = -breath;
      this.cape.rotation.x = 0.14 + breath * 0.3;
    }
  }

  dispose() {
    this.scene.remove(this.group);
  }
}

function lerpAngle(a, b, t) {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}
