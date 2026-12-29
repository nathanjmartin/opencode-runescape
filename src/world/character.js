import * as THREE from 'three';
import { STATIONS, inferArchetype } from '../state/mapping.js';

function flatMat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    flatShading: true,
    roughness: opts.roughness ?? 0.78,
    metalness: opts.metalness ?? 0.1,
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 0,
  });
}

const ARCHETYPE_PALETTES = {
  knight: {
    torso: 0x3b6e8c, // Mithril/Rune plate
    legs: 0x2c5269,
    metalness: 0.55,
    hat: 'helm',
    shield: true,
  },
  wizard: {
    torso: 0x312e81, // Mystic wizard robes
    legs: 0x1e1b4b,
    metalness: 0.1,
    hat: 'wizard',
    shield: false,
  },
  ranger: {
    torso: 0x3f6212, // Green d'hide
    legs: 0x365314,
    metalness: 0.12,
    hat: 'hood',
    shield: false,
  },
  smith: {
    torso: 0x78350f, // Leather smith apron
    legs: 0x44403c,
    metalness: 0.15,
    hat: 'hair',
    shield: false,
  },
};

/**
 * Articulated Old School RuneScape low-poly character representing
 * one configured OpenCode agent.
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
      label: 'Resting by Fire',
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

    // Legs (OSRS blocky tapered legs)
    const legGeo = new THREE.BoxGeometry(0.24, 0.68, 0.26);
    legGeo.translate(0, -0.34, 0);
    const legMat = flatMat(pal.legs, { metalness: pal.metalness });

    this.leftLeg = new THREE.Mesh(legGeo, legMat);
    this.leftLeg.position.set(-0.15, 0.7, 0);
    bodyPivot.add(this.leftLeg);

    this.rightLeg = new THREE.Mesh(legGeo, legMat);
    this.rightLeg.position.set(0.15, 0.7, 0);
    bodyPivot.add(this.rightLeg);

    // Torso
    const torso = new THREE.Mesh(
      new THREE.BoxGeometry(0.62, 0.74, 0.34),
      flatMat(pal.torso, { metalness: pal.metalness })
    );
    torso.position.set(0, 1.08, 0);
    bodyPivot.add(torso);

    // Flowing OSRS Skill Cape tinted with agent's OpenCode color
    const capeGeo = new THREE.BoxGeometry(0.56, 0.86, 0.07);
    capeGeo.translate(0, -0.42, 0);
    this.cape = new THREE.Mesh(capeGeo, flatMat(capeColor, { roughness: 0.85 }));
    this.cape.position.set(0, 1.42, -0.2);
    this.cape.rotation.x = 0.12;
    bodyPivot.add(this.cape);

    // Head
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.42), flatMat(0xf1c29b));
    head.position.set(0, 1.68, 0);
    bodyPivot.add(head);

    // Role headwear
    if (pal.hat === 'helm') {
      const helm = new THREE.Mesh(
        new THREE.BoxGeometry(0.47, 0.45, 0.47),
        flatMat(0x4ea3c8, { metalness: 0.7, roughness: 0.35 })
      );
      helm.position.set(0, 1.72, 0);
      bodyPivot.add(helm);
      const plume = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.24, 0.38), flatMat(capeColor));
      plume.position.set(0, 2.02, -0.02);
      bodyPivot.add(plume);
    } else if (pal.hat === 'wizard') {
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.06, 7), flatMat(0x312e81));
      brim.position.set(0, 1.9, 0);
      bodyPivot.add(brim);
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.62, 6), flatMat(0x4338ca));
      cone.position.set(0, 2.22, -0.04);
      cone.rotation.x = -0.15;
      bodyPivot.add(cone);
    } else if (pal.hat === 'hood') {
      const hood = new THREE.Mesh(new THREE.DodecahedronGeometry(0.3, 0), flatMat(0x365314));
      hood.position.set(0, 1.82, -0.04);
      bodyPivot.add(hood);
    } else {
      const hair = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.18, 0.46), flatMat(0x4a311e));
      hair.position.set(0, 1.92, -0.01);
      bodyPivot.add(hair);
    }

    // Arms
    const armGeo = new THREE.BoxGeometry(0.2, 0.64, 0.22);
    armGeo.translate(0, -0.28, 0);
    const armMat = flatMat(pal.torso, { metalness: pal.metalness });

    this.leftArm = new THREE.Group();
    this.leftArm.position.set(-0.42, 1.38, 0);
    this.leftArm.add(new THREE.Mesh(armGeo, armMat));
    bodyPivot.add(this.leftArm);

    this.rightArm = new THREE.Group();
    this.rightArm.position.set(0.42, 1.38, 0);
    this.rightArm.add(new THREE.Mesh(armGeo, armMat));
    bodyPivot.add(this.rightArm);

    // Optional Knight Kite Shield on left arm
    if (pal.shield) {
      const shield = new THREE.Mesh(
        new THREE.BoxGeometry(0.1, 0.66, 0.46),
        flatMat(0x38bdf8, { metalness: 0.65, roughness: 0.35 })
      );
      shield.position.set(-0.14, -0.35, 0.14);
      this.leftArm.add(shield);
    }

    // Tool props attached to right hand (toggled by current activity)
    this.tools = this.buildTools();
    for (const mesh of Object.values(this.tools)) {
      mesh.visible = false;
      this.rightArm.add(mesh);
    }

    // Selection ring on ground (shown when selected)
    this.selectRing = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 0.72, 16),
      new THREE.MeshBasicMaterial({ color: 0xffff00, side: THREE.DoubleSide })
    );
    this.selectRing.rotation.x = -Math.PI / 2;
    this.selectRing.position.y = 0.04;
    this.selectRing.visible = false;
    this.group.add(this.selectRing);

    // Tag meshes for raycasting & shadow casting
    this.group.traverse((child) => {
      if (child.isMesh && child !== this.selectRing) {
        child.castShadow = true;
        child.receiveShadow = true;
        child.userData.interact = {
          type: 'agent',
          id: this.agent.id,
          name: this.agent.name,
        };
      }
    });
  }

  buildTools() {
    // Hammer (Smithing)
    const hammer = new THREE.Group();
    const hHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.65, 5), flatMat(0x6b4423));
    hHandle.rotation.x = Math.PI / 2;
    hHandle.position.set(0, -0.54, 0.28);
    hammer.add(hHandle);
    const hHead = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 0.3), flatMat(0x9ca3af, { metalness: 0.75 }));
    hHead.position.set(0, -0.54, 0.56);
    hammer.add(hHead);

    // Pickaxe (Mining)
    const pickaxe = new THREE.Group();
    const pHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.85, 5), flatMat(0x6b4423));
    pHandle.rotation.x = Math.PI / 2;
    pHandle.position.set(0, -0.54, 0.35);
    pickaxe.add(pHandle);
    const pHead = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.1, 0.12), flatMat(0x38bdf8, { metalness: 0.7 }));
    pHead.position.set(0, -0.54, 0.72);
    pickaxe.add(pHead);

    // Sword (Combat / Bash)
    const sword = new THREE.Group();
    const sBlade = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, 0.92), flatMat(0x67e8f9, { metalness: 0.8, roughness: 0.25 }));
    sBlade.position.set(0, -0.54, 0.52);
    sword.add(sBlade);
    const sGuard = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.08, 0.08), flatMat(0xeab308, { metalness: 0.6 }));
    sGuard.position.set(0, -0.54, 0.12);
    sword.add(sGuard);

    // Staff (Runecrafting / Thinking)
    const staff = new THREE.Group();
    const stShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.35, 6), flatMat(0x5c3c22));
    stShaft.position.set(0, -0.2, 0.18);
    staff.add(stShaft);
    const stOrb = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.16, 0),
      flatMat(0xc084fc, { emissive: 0xa855f7, emissiveIntensity: 1.0 })
    );
    stOrb.position.set(0, 0.52, 0.18);
    staff.add(stOrb);

    // Fishing rod (Idle at Pond)
    const rod = new THREE.Group();
    const rPole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, 1.55, 5), flatMat(0x8c6239));
    rPole.rotation.x = Math.PI / 2 - 0.45;
    rPole.position.set(0, -0.22, 0.72);
    rod.add(rPole);

    return { hammer, pickaxe, sword, staff, rod };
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
    const offset = st.standOffsets[this.slotIndex % st.standOffsets.length];
    this.target.set(st.x + offset.x, 0.04, st.z + offset.z);
    this.lookTarget.set(st.x, 0, st.z);

    // Show appropriate hand tool
    for (const mesh of Object.values(this.tools)) mesh.visible = false;
    if (activity.anim === 'smith') this.tools.hammer.visible = true;
    else if (activity.anim === 'mine') this.tools.pickaxe.visible = true;
    else if (activity.anim === 'attack') this.tools.sword.visible = true;
    else if (activity.anim === 'cast') this.tools.staff.visible = true;
    else if (activity.anim === 'fish') this.tools.rod.visible = true;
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
    return new THREE.Vector3(this.pos.x, this.pos.y + 2.45, this.pos.z);
  }

  update(time, dt) {
    const dx = this.target.x - this.pos.x;
    const dz = this.target.z - this.pos.z;
    const dist = Math.hypot(dx, dz);
    const moving = dist > 0.14;

    if (moving) {
      const speed = 3.4;
      const step = Math.min(dist, speed * dt);
      this.pos.x += (dx / dist) * step;
      this.pos.z += (dz / dist) * step;
      this.group.position.copy(this.pos);

      const desiredYaw = Math.atan2(dx, dz);
      this.facing = lerpAngle(this.facing, desiredYaw, Math.min(1, dt * 10));
      this.group.rotation.y = this.facing;

      // Crisp OSRS walk cycle
      this.walkPhase += dt * 10;
      const swing = Math.sin(this.walkPhase) * 0.65;
      this.leftLeg.rotation.x = swing;
      this.rightLeg.rotation.x = -swing;
      this.leftArm.rotation.x = -swing * 0.7;
      this.rightArm.rotation.x = swing * 0.7;
      this.bodyPivot.position.y = Math.abs(Math.sin(this.walkPhase)) * 0.08;
      this.cape.rotation.x = 0.25 + Math.abs(swing) * 0.22;
      this.lastPulseBeat = -1;
      return;
    }

    // Arrived at station: face station center
    const stationYaw = Math.atan2(this.lookTarget.x - this.pos.x, this.lookTarget.z - this.pos.z);
    this.facing = lerpAngle(this.facing, stationYaw, Math.min(1, dt * 8));
    this.group.rotation.y = this.facing;

    // Reset legs
    this.leftLeg.rotation.x = THREE.MathUtils.lerp(this.leftLeg.rotation.x, 0, dt * 10);
    this.rightLeg.rotation.x = THREE.MathUtils.lerp(this.rightLeg.rotation.x, 0, dt * 10);
    this.bodyPivot.position.y = 0;

    this.actionPhase += dt;
    const anim = this.state.anim;

    if (anim === 'smith' || anim === 'mine') {
      const speed = anim === 'smith' ? 6.5 : 5.2;
      const cycle = this.actionPhase * speed;
      const beat = Math.floor(cycle / (Math.PI * 2));
      const strike = Math.sin(cycle);
      this.rightArm.rotation.x = -1.45 + strike * 1.15;
      this.leftArm.rotation.x = -0.35;
      this.cape.rotation.x = 0.16 + Math.max(0, strike) * 0.14;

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
      this.cape.rotation.x = 0.12;
    } else {
      // Idle breathing by campfire
      const breath = Math.sin(time * 2.1 + this.slotIndex) * 0.06;
      this.rightArm.rotation.x = breath;
      this.leftArm.rotation.x = -breath;
      this.cape.rotation.x = 0.12 + breath * 0.3;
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
