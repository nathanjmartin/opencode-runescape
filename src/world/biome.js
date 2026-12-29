import * as THREE from 'three';
import { STATIONS } from '../state/mapping.js';

function flatMat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({
    color,
    flatShading: true,
    roughness: opts.roughness ?? 0.88,
    metalness: opts.metalness ?? 0.05,
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 0,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1,
  });
}

function tagInteractive(obj, meta) {
  obj.traverse((child) => {
    if (child.isMesh) {
      child.castShadow = meta.castShadow ?? true;
      child.receiveShadow = meta.receiveShadow ?? true;
      child.userData.interact = meta;
    }
  });
}

/**
 * Builds the flat-shaded Old School RuneScape clearing biome with
 * six functional skill stations and animated environment props.
 */
export function buildBiome(scene) {
  const biomeGroup = new THREE.Group();
  const animated = {
    flames: [],
    forgeGlow: null,
    campfireLight: null,
    altarCrystal: null,
    altarRing: null,
    altarLight: null,
    water: null,
    dummyGroup: null,
    dummyWobble: 0,
    trees: [],
  };

  // --- 1. Terrain with classic OSRS faceted grass tile variation ---
  const terrainGeo = new THREE.PlaneGeometry(34, 34, 34, 34);
  terrainGeo.rotateX(-Math.PI / 2);
  const pos = terrainGeo.attributes.position;
  const colors = [];
  const color = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);

    // Gentle hill rim around edges; flat usable clearing inside
    const dist = Math.hypot(x, z);
    let y = 0;
    if (dist > 11.5) {
      y = Math.sin(x * 0.45) * 0.35 + Math.cos(z * 0.4) * 0.35 + (dist - 11.5) * 0.16;
    } else {
      y = (Math.sin(x * 0.7) * Math.cos(z * 0.7)) * 0.06;
    }

    // Slight depression for the fishing pond
    const pondDist = Math.hypot(x - STATIONS.pond.x, z - STATIONS.pond.z);
    if (pondDist < 3.4) {
      y -= (3.4 - pondDist) * 0.22;
    }

    pos.setY(i, y);

    // Tile-based OSRS vertex colors (grass, sandy pond shore, dirt paths)
    const isDirtPath =
      (Math.abs(x) < 1.15 && z > -7.5 && z < 4.0) ||
      (Math.abs(z - 1.5) < 1.0 && Math.abs(x) < 6.4) ||
      (Math.abs(z + 3.4) < 0.95 && Math.abs(x) < 6.5) ||
      Math.hypot(x - STATIONS.campfire.x, z - STATIONS.campfire.z) < 2.6;

    if (pondDist < 3.55) {
      color.setHex(pondDist < 2.6 ? 0x9b895c : 0xbca675);
    } else if (isDirtPath) {
      const shade = ((Math.floor(x) + Math.floor(z)) & 1) ? 0x9c845a : 0x8f774f;
      color.setHex(shade);
    } else {
      const checker = ((Math.floor(x) + Math.floor(z)) & 1) ? 0x4f7f31 : 0x45742a;
      color.setHex(checker);
      if (dist > 12) color.offsetHSL(0, -0.04, -0.05);
    }
    colors.push(color.r, color.g, color.b);
  }
  terrainGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.95,
    metalness: 0.02,
  });
  const terrain = new THREE.Mesh(terrainGeo, terrainMat);
  terrain.receiveShadow = true;
  biomeGroup.add(terrain);

  // --- 2. Station: Campfire Hub (Idle) ---
  const campfire = new THREE.Group();
  campfire.position.set(STATIONS.campfire.x, 0.02, STATIONS.campfire.z);

  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(0.22, 0), flatMat(0x6d6c68));
    stone.position.set(Math.cos(a) * 0.72, 0.12, Math.sin(a) * 0.72);
    stone.scale.set(1.1, 0.7, 1);
    campfire.add(stone);
  }
  for (let i = 0; i < 4; i++) {
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 1.05, 6), flatMat(0x52341c));
    log.rotation.z = Math.PI / 2 - 0.25;
    log.rotation.y = (i * Math.PI) / 2 + 0.3;
    log.position.y = 0.16;
    campfire.add(log);
  }
  const outerFlame = new THREE.Mesh(
    new THREE.ConeGeometry(0.42, 1.05, 5),
    flatMat(0xff6b1a, { emissive: 0xff5500, emissiveIntensity: 0.9, roughness: 0.4 })
  );
  outerFlame.position.y = 0.56;
  campfire.add(outerFlame);
  const innerFlame = new THREE.Mesh(
    new THREE.ConeGeometry(0.24, 0.72, 5),
    flatMat(0xffdd44, { emissive: 0xffcc00, emissiveIntensity: 1.1, roughness: 0.3 })
  );
  innerFlame.position.y = 0.46;
  campfire.add(innerFlame);
  animated.flames.push(outerFlame, innerFlame);

  const campfireLight = new THREE.PointLight(0xff8c2b, 2.2, 9);
  campfireLight.position.set(0, 1.1, 0);
  campfire.add(campfireLight);
  animated.campfireLight = campfireLight;

  // Sitting logs around campfire
  for (const bench of [
    { x: -1.9, z: 0.9, ry: 0.55 },
    { x: 1.9, z: 0.9, ry: -0.55 },
  ]) {
    const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.26, 1.65, 7), flatMat(0x5c3c22));
    seat.rotation.z = Math.PI / 2;
    seat.rotation.y = bench.ry;
    seat.position.set(bench.x, 0.22, bench.z);
    campfire.add(seat);
  }

  tagInteractive(campfire, { type: 'station', id: 'campfire', name: STATIONS.campfire.name });
  biomeGroup.add(campfire);

  // --- 3. Station: Smithing Forge & Anvil (Edit / Write) ---
  const smithy = new THREE.Group();
  smithy.position.set(STATIONS.anvil.x, 0.02, STATIONS.anvil.z);

  // Stone furnace behind anvil
  const furnaceBase = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.5, 1.5), flatMat(0x69645d));
  furnaceBase.position.set(-0.9, 0.75, -1.2);
  smithy.add(furnaceBase);
  const chimney = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.7, 1.0), flatMat(0x5a554e));
  chimney.position.set(-0.9, 2.2, -1.35);
  smithy.add(chimney);
  const coals = new THREE.Mesh(
    new THREE.BoxGeometry(0.95, 0.55, 0.4),
    flatMat(0xff5a00, { emissive: 0xff4500, emissiveIntensity: 1.2 })
  );
  coals.position.set(-0.9, 0.55, -0.45);
  smithy.add(coals);

  const forgeGlow = new THREE.PointLight(0xff6b1a, 2.0, 8);
  forgeGlow.position.set(-0.9, 0.9, -0.1);
  smithy.add(forgeGlow);
  animated.forgeGlow = forgeGlow;

  // Anvil on oak stump
  const stump = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 0.58, 7), flatMat(0x593a20));
  stump.position.set(0.35, 0.29, 0.15);
  smithy.add(stump);
  const anvilBase = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.22, 0.36), flatMat(0x3a3f47, { metalness: 0.65, roughness: 0.45 }));
  anvilBase.position.set(0.35, 0.68, 0.15);
  smithy.add(anvilBase);
  const anvilTop = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.24, 0.42), flatMat(0x4f5661, { metalness: 0.7, roughness: 0.38 }));
  anvilTop.position.set(0.35, 0.88, 0.15);
  smithy.add(anvilTop);
  const anvilHorn = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.52, 4), flatMat(0x4f5661, { metalness: 0.7, roughness: 0.38 }));
  anvilHorn.rotation.z = -Math.PI / 2;
  anvilHorn.position.set(0.95, 0.88, 0.15);
  smithy.add(anvilHorn);

  tagInteractive(smithy, { type: 'station', id: 'anvil', name: STATIONS.anvil.name });
  biomeGroup.add(smithy);

  // --- 4. Station: Runite & Iron Mining Outcrop (Read / Grep / Glob) ---
  const mine = new THREE.Group();
  mine.position.set(STATIONS.mine.x, 0.02, STATIONS.mine.z);

  const rockConfigs = [
    { x: 0, z: 0, s: 1.15, ore: 0x38bdf8 },
    { x: 1.45, z: -0.65, s: 0.95, ore: 0xd97706 },
    { x: -0.95, z: -1.15, s: 0.82, ore: 0x38bdf8 },
    { x: 0.75, z: 1.15, s: 0.72, ore: 0x94a3b8 },
  ];
  for (const r of rockConfigs) {
    const boulder = new THREE.Mesh(new THREE.DodecahedronGeometry(r.s, 0), flatMat(0x5e6268));
    boulder.position.set(r.x, r.s * 0.58, r.z);
    boulder.scale.set(1.15, 0.85, 1.0);
    boulder.rotation.set(0.2, r.x * 1.4, 0.1);
    mine.add(boulder);

    // Ore chunks jutting out
    for (let k = 0; k < 3; k++) {
      const a = k * 2.1 + r.x;
      const vein = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.22 * r.s, 0),
        flatMat(r.ore, { metalness: 0.5, roughness: 0.35, emissive: r.ore, emissiveIntensity: 0.18 })
      );
      vein.position.set(r.x + Math.cos(a) * r.s * 0.78, r.s * 0.72, r.z + Math.sin(a) * r.s * 0.72);
      mine.add(vein);
    }
  }

  // Wooden mining crate
  const crate = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.72, 0.8), flatMat(0x7c552e));
  crate.position.set(-1.3, 0.36, 0.95);
  crate.rotation.y = 0.35;
  mine.add(crate);

  tagInteractive(mine, { type: 'station', id: 'mine', name: STATIONS.mine.name });
  biomeGroup.add(mine);

  // --- 5. Station: Runecrafting Altar (Thinking / Reasoning) ---
  const altar = new THREE.Group();
  altar.position.set(STATIONS.altar.x, 0.02, STATIONS.altar.z);

  const dais1 = new THREE.Mesh(new THREE.CylinderGeometry(2.35, 2.6, 0.28, 8), flatMat(0x6b7078));
  dais1.position.y = 0.14;
  altar.add(dais1);
  const dais2 = new THREE.Mesh(new THREE.CylinderGeometry(1.55, 1.75, 0.3, 8), flatMat(0x7c828b));
  dais2.position.y = 0.42;
  altar.add(dais2);

  const obelisk = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.68, 1.7, 6), flatMat(0x525866));
  obelisk.position.y = 1.32;
  altar.add(obelisk);

  const crystal = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.55, 0),
    flatMat(0xa855f7, { emissive: 0x9333ea, emissiveIntensity: 0.95, roughness: 0.25 })
  );
  crystal.position.y = 2.75;
  altar.add(crystal);
  animated.altarCrystal = crystal;

  const runeRing = new THREE.Group();
  runeRing.position.y = 2.45;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const shard = new THREE.Mesh(
      new THREE.TetrahedronGeometry(0.18, 0),
      flatMat(0x38bdf8, { emissive: 0x0ea5e9, emissiveIntensity: 0.9 })
    );
    shard.position.set(Math.cos(a) * 1.15, 0, Math.sin(a) * 1.15);
    runeRing.add(shard);
  }
  altar.add(runeRing);
  animated.altarRing = runeRing;

  const altarLight = new THREE.PointLight(0xa855f7, 2.0, 9);
  altarLight.position.set(0, 2.8, 0);
  altar.add(altarLight);
  animated.altarLight = altarLight;

  tagInteractive(altar, { type: 'station', id: 'altar', name: STATIONS.altar.name });
  biomeGroup.add(altar);

  // --- 6. Station: Combat Training Dummy (Bash / Tests / Scans) ---
  const combat = new THREE.Group();
  combat.position.set(STATIONS.combat.x, 0.02, STATIONS.combat.z);

  const ringBase = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.8, 0.08, 10), flatMat(0x8c714c));
  ringBase.position.y = 0.04;
  combat.add(ringBase);

  const dummyGroup = new THREE.Group();
  dummyGroup.position.set(0, 0.08, 0);
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 1.9, 6), flatMat(0x5c3c22));
  post.position.y = 0.95;
  dummyGroup.add(post);
  const crossbar = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.5, 6), flatMat(0x5c3c22));
  crossbar.rotation.z = Math.PI / 2;
  crossbar.position.y = 1.45;
  dummyGroup.add(crossbar);
  const strawBody = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.42, 0.95, 7), flatMat(0xcfa558));
  strawBody.position.y = 1.25;
  dummyGroup.add(strawBody);
  const strawHead = new THREE.Mesh(new THREE.DodecahedronGeometry(0.28, 0), flatMat(0xdcb466));
  strawHead.position.y = 1.95;
  dummyGroup.add(strawHead);
  const targetShield = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.08, 8), flatMat(0xb91c1c));
  targetShield.rotation.x = Math.PI / 2;
  targetShield.position.set(0, 1.25, 0.4);
  dummyGroup.add(targetShield);
  const bullseye = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.09, 8), flatMat(0xfef08a));
  bullseye.rotation.x = Math.PI / 2;
  bullseye.position.set(0, 1.25, 0.41);
  dummyGroup.add(bullseye);

  combat.add(dummyGroup);
  animated.dummyGroup = dummyGroup;

  tagInteractive(combat, { type: 'station', id: 'combat', name: STATIONS.combat.name });
  biomeGroup.add(combat);

  // --- 7. Station: Fishing Pond & Jetty (Idle) ---
  const pond = new THREE.Group();
  pond.position.set(STATIONS.pond.x, 0, STATIONS.pond.z);

  const water = new THREE.Mesh(
    new THREE.CylinderGeometry(2.65, 2.5, 0.12, 14),
    flatMat(0x28749e, { roughness: 0.22, metalness: 0.25, transparent: true, opacity: 0.88 })
  );
  water.position.y = -0.18;
  water.receiveShadow = true;
  pond.add(water);
  animated.water = water;

  // Wooden dock plank
  const dock = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.14, 0.95), flatMat(0x6e4b2a));
  dock.position.set(1.9, 0.05, 0.05);
  pond.add(dock);

  // Reeds & lily pads
  for (const pad of [
    { x: -0.9, z: -0.6 },
    { x: -1.4, z: 0.4 },
    { x: 0.4, z: 1.2 },
  ]) {
    const lily = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.04, 7), flatMat(0x2e7d32));
    lily.position.set(pad.x, -0.1, pad.z);
    pond.add(lily);
  }

  tagInteractive(pond, { type: 'station', id: 'pond', name: STATIONS.pond.name, castShadow: false });
  biomeGroup.add(pond);

  // --- 8. Perimeter Low-Poly RuneScape Trees & Fence Posts ---
  const treeSpots = [
    [-11.5, -9.5, 1.2, 'oak'],
    [-8.2, -10.8, 0.95, 'pine'],
    [8.8, -10.5, 1.15, 'oak'],
    [11.8, -7.2, 1.05, 'pine'],
    [12.0, 0.5, 1.15, 'oak'],
    [11.2, 9.2, 1.0, 'pine'],
    [4.5, 11.2, 1.1, 'oak'],
    [-3.5, 11.4, 0.95, 'pine'],
    [-11.6, 8.8, 1.2, 'oak'],
    [-12.2, 0.8, 1.0, 'pine'],
    [-11.8, -3.5, 0.85, 'pine'],
    [4.2, -11.4, 0.9, 'pine'],
  ];

  for (const [tx, tz, scale, kind] of treeSpots) {
    const tree = new THREE.Group();
    tree.position.set(tx, 0.15, tz);
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22 * scale, 0.34 * scale, 1.8 * scale, 6), flatMat(0x523620));
    trunk.position.y = 0.9 * scale;
    trunk.castShadow = true;
    tree.add(trunk);

    if (kind === 'oak') {
      const crown1 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.35 * scale, 0), flatMat(0x356e28));
      crown1.position.y = 2.35 * scale;
      crown1.castShadow = true;
      tree.add(crown1);
      const crown2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.95 * scale, 0), flatMat(0x428230));
      crown2.position.set(0.55 * scale, 2.75 * scale, 0.3 * scale);
      crown2.castShadow = true;
      tree.add(crown2);
    } else {
      const c1 = new THREE.Mesh(new THREE.ConeGeometry(1.3 * scale, 1.9 * scale, 6), flatMat(0x285923));
      c1.position.y = 2.1 * scale;
      c1.castShadow = true;
      tree.add(c1);
      const c2 = new THREE.Mesh(new THREE.ConeGeometry(0.95 * scale, 1.7 * scale, 6), flatMat(0x336d2b));
      c2.position.y = 3.1 * scale;
      c2.castShadow = true;
      tree.add(c2);
    }
    animated.trees.push({ group: tree, phase: tx * 0.7 + tz * 0.3 });
    biomeGroup.add(tree);
  }

  // Rustic wooden fence segments along the back edge
  for (let fx = -9; fx <= 9; fx += 3) {
    if (Math.abs(fx) < 4) continue;
    const postMesh = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.05, 0.18), flatMat(0x634427));
    postMesh.position.set(fx, 0.55, -10.2);
    postMesh.castShadow = true;
    biomeGroup.add(postMesh);
  }

  scene.add(biomeGroup);

  return {
    group: biomeGroup,
    triggerDummyHit() {
      animated.dummyWobble = 1.0;
    },
    update(time, dt) {
      // Flicker campfire & forge lights
      const flicker = Math.sin(time * 13) * 0.18 + Math.cos(time * 19) * 0.12;
      animated.campfireLight.intensity = 2.1 + flicker * 1.4;
      animated.forgeGlow.intensity = 1.9 + flicker * 1.1;

      animated.flames[0].scale.set(1 + flicker * 0.12, 1 + flicker * 0.22, 1 + flicker * 0.12);
      animated.flames[1].scale.set(1 - flicker * 0.1, 1 + flicker * 0.26, 1 - flicker * 0.1);

      // Levitate & spin Runecrafting crystal and orbiting shards
      animated.altarCrystal.rotation.y = time * 0.9;
      animated.altarCrystal.position.y = 2.75 + Math.sin(time * 2.2) * 0.16;
      animated.altarRing.rotation.y = -time * 1.15;
      animated.altarLight.intensity = 1.8 + Math.sin(time * 3.0) * 0.45;

      // Subtle pond shimmer
      animated.water.position.y = -0.18 + Math.sin(time * 1.7) * 0.025;

      // Combat dummy hit wobble decay
      if (animated.dummyWobble > 0.001) {
        animated.dummyWobble = Math.max(0, animated.dummyWobble - dt * 2.4);
        animated.dummyGroup.rotation.z = Math.sin(time * 28) * 0.28 * animated.dummyWobble;
        animated.dummyGroup.rotation.x = Math.cos(time * 22) * 0.16 * animated.dummyWobble;
      } else {
        animated.dummyGroup.rotation.set(0, 0, 0);
      }

      // Gentle wind sway on trees
      for (const t of animated.trees) {
        t.group.rotation.z = Math.sin(time * 0.9 + t.phase) * 0.022;
      }
    },
  };
}
