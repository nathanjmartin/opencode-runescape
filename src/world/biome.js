import * as THREE from 'three';
import { STATIONS, OSRS_CITIES, CITY_LAYOUTS, applyCityLayout } from '../state/mapping.js';
import { createWorldTextures } from './textures.js';

function flatMat(color, opts = {}) {
  const base = {
    color,
    flatShading: opts.flatShading ?? true,
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 0,
    map: opts.map ?? null,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1,
    side: opts.side ?? THREE.FrontSide,
  };
  if ((opts.metalness ?? 0) > 0.45) {
    return new THREE.MeshPhongMaterial({
      ...base,
      specular: 0x667788,
      shininess: Math.round(25 + (1 - (opts.roughness ?? 0.35)) * 45),
    });
  }
  return new THREE.MeshLambertMaterial(base);
}

function tagInteractive(obj, meta) {
  obj.traverse((child) => {
    if (child.isMesh) {
      if (meta.castShadow !== undefined) child.castShadow = meta.castShadow;
      if (meta.receiveShadow !== undefined) child.receiveShadow = meta.receiveShadow;
      child.userData.interact = meta;
    }
  });
}

function createWaterMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    uniforms: {
      uTime: { value: 0 },
      uDeep: { value: new THREE.Color(0x14537c) },
      uShallow: { value: new THREE.Color(0x3caad0) },
      uFoam: { value: new THREE.Color(0xe0f7ff) },
    },
    vertexShader: `
      uniform float uTime;
      varying vec2 vUv;
      varying float vWave;
      void main() {
        vUv = uv;
        vec3 p = position;
        float w = sin(p.x * 2.8 + uTime * 2.4) * 0.03 + cos(p.z * 3.1 - uTime * 2.0) * 0.025;
        p.y += w;
        vWave = w;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uDeep;
      uniform vec3 uShallow;
      uniform vec3 uFoam;
      varying vec2 vUv;
      varying float vWave;
      void main() {
        float dist = length(vUv - vec2(0.5)) * 2.0;
        float ripple = sin(dist * 20.0 - uTime * 3.4) * 0.5 + 0.5;
        vec3 col = mix(uDeep, uShallow, smoothstep(0.2, 0.95, dist));
        float glint = smoothstep(0.03, 0.055, vWave + ripple * 0.022);
        col += vec3(0.35, 0.45, 0.5) * glint;
        float foam = smoothstep(0.82, 0.98, dist + ripple * 0.06);
        col = mix(col, uFoam, foam * 0.65);
        gl_FragColor = vec4(col, 0.9);
      }
    `,
  });
}

function createGlowSprite(colorHex, size = 1.6, opacity = 0.65) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  const col = new THREE.Color(colorHex);
  const r = Math.round(col.r * 255), gr = Math.round(col.g * 255), b = Math.round(col.b * 255);
  g.addColorStop(0, `rgba(255,255,240,${opacity})`);
  g.addColorStop(0.28, `rgba(${r},${gr},${b},${opacity * 0.75})`);
  g.addColorStop(0.65, `rgba(${r},${gr},${b},${opacity * 0.22})`);
  g.addColorStop(1, `rgba(${r},${gr},${b},0)`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  const mat = new THREE.SpriteMaterial({
    map: tex,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(size, size, 1);
  return sprite;
}

function createSkyDome() {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uZenith: { value: new THREE.Color(0x3a6fa8) },
      uHorizon: { value: new THREE.Color(0xf2c28d) },
      uSunDir: { value: new THREE.Vector3(0.62, 0.48, 0.52).normalize() },
      uSunCol: { value: new THREE.Color(0xffe6b3) },
      uStars: { value: 0.0 },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uZenith;
      uniform vec3 uHorizon;
      uniform vec3 uSunDir;
      uniform vec3 uSunCol;
      uniform float uStars;
      varying vec3 vDir;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y * 1.45, 0.0, 1.0);
        vec3 col = mix(uHorizon, uZenith, pow(h, 0.62));
        float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
        col += uSunCol * pow(sunDot, 220.0) * 1.6;
        col += uSunCol * pow(sunDot, 12.0) * 0.32;
        if (uStars > 0.05 && d.y > 0.08) {
          vec2 cell = floor(d.xz / (d.y + 0.15) * 48.0);
          float s = hash(cell);
          if (s > 0.992) col += vec3(0.95, 0.96, 1.0) * uStars * smoothstep(0.08, 0.35, d.y);
        }
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  return { mesh: new THREE.Mesh(new THREE.SphereGeometry(85, 24, 16), mat), mat };
}

/**
 * Builds an iconic RuneLite 117 HD Varrock Square biome with sky dome,
 * additive glow halos, Tudor townhomes, 6 OSRS tree species, and landmarks.
 */
export function buildBiome(scene) {
  const tex = createWorldTextures();
  const biomeGroup = new THREE.Group();
  const skyDome = createSkyDome();
  biomeGroup.add(skyDome.mesh);

  const animated = {
    flames: [],
    torchLights: [],
    glowSprites: [],
    banners: [],
    forgeLight: null,
    altarCrystal: null,
    altarRing: null,
    altarBeam: null,
    altarLight: null,
    waterMats: [],
    bonfireFlames: [],
    bonfireEmbers: [],
    bonfireSmoke: [],
    bonfireLight: null,
    bobber: null,
    dummyGroup: null,
    dummyWobble: 0,
    trees: [],
    clouds: [],
    fireflies: [],
    smokePuffs: [],
  };

  // --- 1. Varrock Cobblestone Plaza + City Park Lawns ---
  const terrainGeo = new THREE.PlaneGeometry(46, 46, 40, 40);
  terrainGeo.rotateX(-Math.PI / 2);
  const pos = terrainGeo.attributes.position;
  const colors = [];
  const terrainKinds = [];
  const color = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const dist = Math.hypot(x, z);

    let y = 0;
    if (dist > 13.8) {
      y = (dist - 13.8) * 0.18 + Math.sin(x * 0.4) * 0.28;
    }

    const pondDist = Math.hypot(x - STATIONS.pond.x, z - STATIONS.pond.z);
    if (pondDist < 3.4) {
      y -= (3.4 - pondDist) * 0.35;
    }
    pos.setY(i, y);

    const inPlaza = Math.abs(x) < 4.8 && Math.abs(z - 1.4) < 4.5;
    const onAvenue =
      (Math.abs(x) < 1.85 && z > -12.5 && z < 11.5) ||
      (Math.abs(z - 1.5) < 1.55 && Math.abs(x) < 11.0) ||
      (Math.abs(z + 2.8) < 1.35 && Math.abs(x) < 8.5);
    const onBorderTrim =
      (Math.abs(x) < 5.2 && Math.abs(z - 1.4) < 4.9 && !inPlaza);

    if (pondDist < 3.4) {
      terrainKinds.push('pondBed');
      color.setHex(0x6d685e);
    } else if (onBorderTrim) {
      terrainKinds.push('trim');
      color.setHex(0x9a958b);
    } else if (inPlaza || onAvenue) {
      const alt = ((Math.floor(x * 1.4) + Math.floor(z * 1.4)) & 1) === 1;
      terrainKinds.push(alt ? 'plazaA' : 'plazaB');
      color.setHex(alt ? 0x8d8980 : 0x7e7a71);
    } else {
      const alt = ((Math.floor(x) + Math.floor(z)) & 1) === 1;
      terrainKinds.push(alt ? 'grassA' : 'grassB');
      color.setHex(alt ? 0x4f7f30 : 0x457128);
    }
    colors.push(color.r, color.g, color.b);
  }
  terrainGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const terrain = new THREE.Mesh(
    terrainGeo,
    new THREE.MeshLambertMaterial({
      vertexColors: true,
      map: tex.grassDetail,
      flatShading: true,
    })
  );
  terrain.receiveShadow = true;
  biomeGroup.add(terrain);

  const stoneMat = flatMat(0x9b968c, { map: tex.stoneWall, flatShading: false, roughness: 0.88 });
  const darkStoneMat = flatMat(0x6c6860, { roughness: 0.9 });
  const timberMat = flatMat(0x6b4527, { map: tex.timber, flatShading: false });
  const roofMat = flatMat(0xb8553a, { map: tex.roofTile, flatShading: false, roughness: 0.82 });

  for (const [lx, lz] of [[-4.8, -2.8], [4.8, -2.8], [-4.8, 5.6], [4.8, 5.6]]) {
    const lamp = new THREE.Group();
    lamp.position.set(lx, 0, lz);
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.45, 0.42), darkStoneMat);
    base.position.y = 0.22;
    lamp.add(base);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 2.8, 6), flatMat(0x2d3036, { metalness: 0.6 }));
    pole.position.y = 1.6;
    lamp.add(pole);
    const globe = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.22, 0),
      flatMat(0xffe082, { emissive: 0xffb300, emissiveIntensity: 1.7 })
    );
    globe.position.y = 3.1;
    lamp.add(globe);
    const halo = createGlowSprite(0xffb74d, 2.3, 0.78);
    halo.position.y = 3.1;
    lamp.add(halo);
    animated.glowSprites.push(halo);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.22, 6), flatMat(0x26292e, { metalness: 0.6 }));
    cap.position.y = 3.38;
    lamp.add(cap);
    biomeGroup.add(lamp);
  }

  // --- 2. Grand Varrock Palace Gatehouse, Central Keep, Buttresses & Spire Pennants ---
  const palace = new THREE.Group();
  palace.position.set(0, 0, -12.6);

  // Central Palace Keep rising behind the archway
  const keep = new THREE.Mesh(new THREE.BoxGeometry(6.8, 7.6, 3.2), stoneMat);
  keep.position.set(0, 3.8, -1.6);
  keep.castShadow = true;
  keep.receiveShadow = true;
  palace.add(keep);
  const keepRoof = new THREE.Mesh(new THREE.ConeGeometry(4.4, 3.2, 4), roofMat);
  keepRoof.position.set(0, 9.1, -1.6);
  keepRoof.rotation.y = Math.PI / 4;
  keepRoof.castShadow = true;
  palace.add(keepRoof);
  const keepFlagMat = flatMat(0xdc2626);
  const castleBannerMat = flatMat(0x1d4ed8, { roughness: 0.7 });
  const castleStripeMat = flatMat(0xfacc15, { metalness: 0.5 });
  const keepFlag = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.55, 0.06), keepFlagMat);
  keepFlag.position.set(0.55, 10.6, -1.6);
  palace.add(keepFlag);
  animated.banners.push({ mesh: keepFlag, phase: 2.2 });

  // Tall glowing stained-glass palace window on the central keep
  const keepWin = new THREE.Mesh(
    new THREE.BoxGeometry(1.4, 2.4, 0.16),
    flatMat(0xffe082, { emissive: 0xffb300, emissiveIntensity: 0.95 })
  );
  keepWin.position.set(0, 5.4, 0.04);
  palace.add(keepWin);

  // Central Archway, Cornice Molding & Iron Portcullis
  const archTop = new THREE.Mesh(new THREE.BoxGeometry(5.6, 2.2, 1.8), stoneMat);
  archTop.position.set(0, 4.4, 0);
  archTop.castShadow = true;
  palace.add(archTop);
  const archCornice = new THREE.Mesh(new THREE.BoxGeometry(6.0, 0.32, 2.15), darkStoneMat);
  archCornice.position.set(0, 5.55, 0);
  palace.add(archCornice);
  for (let cm = -2; cm <= 2; cm++) {
    const merl = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.68, 1.9), darkStoneMat);
    merl.position.set(cm * 1.15, 6.02, 0);
    palace.add(merl);
  }

  for (let b = -3; b <= 3; b++) {
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 3.4, 5), flatMat(0x272a30, { metalness: 0.85 }));
    bar.position.set(b * 0.42, 1.9, 0);
    palace.add(bar);
  }
  const crest = new THREE.Mesh(new THREE.OctahedronGeometry(0.48, 0), flatMat(0xeab308, { metalness: 0.8, roughness: 0.22 }));
  crest.position.set(0, 4.4, 0.96);
  palace.add(crest);

  for (const side of [-1, 1]) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(10.0, 4.0, 1.65), stoneMat);
    wall.position.set(side * 8.4, 2.0, 0);
    wall.castShadow = true;
    wall.receiveShadow = true;
    palace.add(wall);

    // Stepped stone cornice belt + stone buttresses + arrow slits
    const wallBelt = new THREE.Mesh(new THREE.BoxGeometry(10.2, 0.28, 1.92), darkStoneMat);
    wallBelt.position.set(side * 8.4, 3.95, 0);
    palace.add(wallBelt);
    for (const bx of [5.8, 9.6, 12.6]) {
      const buttress = new THREE.Mesh(new THREE.BoxGeometry(0.62, 3.8, 0.55), darkStoneMat);
      buttress.position.set(side * bx, 1.9, 0.92);
      palace.add(buttress);
    }
    for (const sx of [7.6, 11.1]) {
      const slit = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.95, 0.12), flatMat(0x111318));
      slit.position.set(side * sx, 2.55, 0.84);
      palace.add(slit);
    }

    for (let m = 0; m < 6; m++) {
      const merlon = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.78, 1.85), darkStoneMat);
      merlon.position.set(side * (4.3 + m * 1.65), 4.42, 0);
      palace.add(merlon);
    }

    // Twin Varrock Palace Round Towers with stone collar rings & pennants
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 2.02, 6.7, 12), stoneMat);
    tower.position.set(side * 3.55, 3.35, 0.3);
    tower.castShadow = true;
    tower.receiveShadow = true;
    palace.add(tower);

    const collar = new THREE.Mesh(new THREE.CylinderGeometry(2.05, 1.92, 0.45, 12), darkStoneMat);
    collar.position.set(side * 3.55, 6.55, 0.3);
    palace.add(collar);

    const spire = new THREE.Mesh(new THREE.ConeGeometry(2.28, 3.0, 12), roofMat);
    spire.position.set(side * 3.55, 8.2, 0.3);
    spire.castShadow = true;
    palace.add(spire);

    const finial = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.0, 5), flatMat(0xeab308, { metalness: 0.8 }));
    finial.position.set(side * 3.55, 9.95, 0.3);
    palace.add(finial);
    const pennant = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.38, 0.05), castleBannerMat);
    pennant.position.set(side * 3.55 + 0.42, 10.25, 0.3);
    palace.add(pennant);
    animated.banners.push({ mesh: pennant, phase: side * 1.5 });

    const banner = new THREE.Mesh(new THREE.BoxGeometry(0.95, 2.4, 0.06), castleBannerMat);
    banner.position.set(side * 3.55, 3.7, 2.06);
    palace.add(banner);
    const goldStripe = new THREE.Mesh(new THREE.BoxGeometry(0.24, 2.1, 0.08), castleStripeMat);
    goldStripe.position.set(side * 3.55, 3.7, 2.07);
    palace.add(goldStripe);
    animated.banners.push({ mesh: banner, phase: side });

    const bracket = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.05, 0.7, 5), flatMat(0x2c241b));
    bracket.rotation.x = 0.45;
    bracket.position.set(side * 2.15, 2.8, 1.35);
    palace.add(bracket);
    const tFlame = new THREE.Mesh(
      new THREE.ConeGeometry(0.2, 0.5, 5),
      flatMat(0xffaa22, { emissive: 0xff6600, emissiveIntensity: 1.6 })
    );
    tFlame.position.set(side * 2.15, 3.15, 1.55);
    palace.add(tFlame);
    animated.flames.push(tFlame);
    const tHalo = createGlowSprite(0xff9830, 2.5, 0.8);
    tHalo.position.set(side * 2.15, 3.2, 1.65);
    palace.add(tHalo);
    animated.glowSprites.push(tHalo);
  }
  biomeGroup.add(palace);

  // --- 3. Station: Grand Varrock Square Bonfire (Centerpiece) ---
  const bonfire = new THREE.Group();
  bonfire.position.set(STATIONS.campfire.x, 0.02, STATIONS.campfire.z);

  // Low octagonal cobblestone hearth base + rugged ring of firepit boulders
  const hearthBase = new THREE.Mesh(new THREE.CylinderGeometry(1.92, 2.12, 0.28, 10), stoneMat);
  hearthBase.position.y = 0.14;
  hearthBase.receiveShadow = true;
  bonfire.add(hearthBase);

  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const r = 1.66 + (i % 2) * 0.08;
    const rock = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.32 + (i % 3) * 0.05, 0),
      i % 2 === 0 ? stoneMat : darkStoneMat
    );
    rock.position.set(Math.cos(a) * r, 0.34, Math.sin(a) * r);
    rock.scale.set(1.1, 0.72, 1.0);
    rock.rotation.set(i * 0.4, a, i * 0.2);
    rock.receiveShadow = true;
    bonfire.add(rock);
  }

  // Dark ash pit + glowing molten ember bed
  const ashBed = new THREE.Mesh(new THREE.CylinderGeometry(1.48, 1.54, 0.24, 12), flatMat(0x211a17, { roughness: 0.98 }));
  ashBed.position.y = 0.22;
  bonfire.add(ashBed);

  const emberBed = new THREE.Mesh(
    new THREE.CylinderGeometry(1.12, 1.25, 0.16, 12),
    flatMat(0xff5a00, { emissive: 0xff4500, emissiveIntensity: 1.85, roughness: 0.7 })
  );
  emberBed.position.y = 0.34;
  bonfire.add(emberBed);

  // Stacked timber pyre: criss-cross base logs + tall angled teepee logs
  const charredLogMat = flatMat(0x4a2c17, { roughness: 0.92 });
  const barkLogMat = flatMat(0x5e3a20, { roughness: 0.9 });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI;
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 2.25, 6), i % 2 === 0 ? charredLogMat : barkLogMat);
    log.position.set(Math.cos(a + Math.PI / 2) * 0.14, 0.46 + (i % 2) * 0.14, Math.sin(a + Math.PI / 2) * 0.14);
    log.rotation.z = Math.PI / 2;
    log.rotation.y = a;
    bonfire.add(log);
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.2;
    const teepee = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, 1.95, 6), i % 2 === 0 ? barkLogMat : charredLogMat);
    teepee.position.set(Math.cos(a) * 0.56, 0.98, Math.sin(a) * 0.56);
    teepee.rotation.order = 'YXZ';
    teepee.rotation.y = -a + Math.PI / 2;
    teepee.rotation.x = 0.54;
    bonfire.add(teepee);
  }

  // Multi-layered roaring flame tongues (crimson-orange outer, amber mid, bright gold core)
  const flameSpecs = [
    { x: 0, z: 0, r: 0.68, h: 2.35, y: 1.55, col: 0xff6200, em: 0xff4500, spd: 8.5, ph: 0.0 },
    { x: 0, z: 0, r: 0.42, h: 1.85, y: 1.45, col: 0xfef08a, em: 0xfacc15, spd: 11.2, ph: 1.1 },
    { x: 0.44, z: 0.22, r: 0.42, h: 1.62, y: 1.25, col: 0xf97316, em: 0xea580c, spd: 9.6, ph: 2.0 },
    { x: -0.46, z: 0.18, r: 0.4, h: 1.55, y: 1.22, col: 0xf97316, em: 0xea580c, spd: 10.4, ph: 3.2 },
    { x: 0.18, z: -0.46, r: 0.4, h: 1.58, y: 1.24, col: 0xf59e0b, em: 0xd97706, spd: 9.1, ph: 4.1 },
    { x: -0.24, z: -0.42, r: 0.36, h: 1.44, y: 1.18, col: 0xfb923c, em: 0xea580c, spd: 10.8, ph: 5.0 },
    { x: 0.28, z: 0.44, r: 0.34, h: 1.38, y: 1.14, col: 0xfacc15, em: 0xf59e0b, spd: 12.0, ph: 0.7 },
    { x: -0.34, z: 0.36, r: 0.32, h: 1.32, y: 1.12, col: 0xfbbf24, em: 0xf59e0b, spd: 11.5, ph: 2.7 },
  ];
  for (const fs of flameSpecs) {
    const flame = new THREE.Mesh(
      new THREE.ConeGeometry(fs.r, fs.h, 5),
      flatMat(fs.col, { emissive: fs.em, emissiveIntensity: 1.85, roughness: 0.4 })
    );
    flame.position.set(fs.x, fs.y, fs.z);
    bonfire.add(flame);
    animated.bonfireFlames.push({ mesh: flame, baseY: fs.y, baseX: fs.x, baseZ: fs.z, spd: fs.spd, ph: fs.ph });
  }

  // Rising glowing ember sparks spiraling up from the bonfire
  for (let e = 0; e < 16; e++) {
    const ember = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.075, 0),
      new THREE.MeshBasicMaterial({ color: e % 3 === 0 ? 0xfef08a : 0xff7b1a })
    );
    bonfire.add(ember);
    animated.bonfireEmbers.push({
      mesh: ember,
      angle: (e / 16) * Math.PI * 2,
      radius: 0.25 + (e % 4) * 0.22,
      phase: e / 16,
      speed: 0.42 + (e % 3) * 0.14,
    });
  }

  // Soft rising bonfire smoke wisps
  for (let s = 0; s < 5; s++) {
    const wisp = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.32, 0),
      flatMat(0xd6d3d1, { transparent: true, opacity: 0.32, roughness: 1 })
    );
    bonfire.add(wisp);
    animated.bonfireSmoke.push({ mesh: wisp, offset: s * 0.2 });
  }

  // Warm roaring bonfire point light + big additive 117 HD bloom halo
  const bonfireLight = new THREE.PointLight(0xff7722, 4.4, 15);
  bonfireLight.position.set(0, 2.0, 0);
  bonfire.add(bonfireLight);
  animated.bonfireLight = bonfireLight;

  const bonfireHalo = createGlowSprite(0xff8c2b, 6.2, 0.85);
  bonfireHalo.position.set(0, 1.8, 0);
  bonfire.add(bonfireHalo);
  animated.glowSprites.push(bonfireHalo);

  // Cozy timber-and-stone benches + spare stacked firewood facing the bonfire
  for (const [bx, bz, ry] of [[-2.55, 1.25, 0.52], [2.55, 1.25, -0.52]]) {
    const bench = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.38, 0.52), timberMat);
    bench.position.set(bx, 0.22, bz);
    bench.rotation.y = ry;
    bench.receiveShadow = true;
    bonfire.add(bench);
  }
  for (let w = 0; w < 3; w++) {
    const spare = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.95, 6), barkLogMat);
    spare.position.set(-2.35 + (w === 2 ? 0.11 : w * 0.22), 0.14 + (w === 2 ? 0.17 : 0), -1.2);
    spare.rotation.z = Math.PI / 2;
    spare.rotation.y = 0.4;
    bonfire.add(spare);
  }

  tagInteractive(bonfire, { type: 'station', id: 'campfire', name: STATIONS.campfire.name });
  biomeGroup.add(bonfire);

  // --- 4. Station: Horvik's Varrock Smithy & Anvil (Edit / Write) ---
  const smithy = new THREE.Group();
  smithy.position.set(STATIONS.anvil.x, 0.02, STATIONS.anvil.z);

  const slab = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.18, 4.0), darkStoneMat);
  slab.position.set(-0.35, 0.09, -0.35);
  slab.receiveShadow = true;
  smithy.add(slab);

  for (const [px, pz] of [[-2.4, -2.1], [1.7, -2.1], [-2.4, 1.3], [1.7, 1.3]]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, 2.7, 0.24), timberMat);
    post.position.set(px, 1.45, pz);
    smithy.add(post);
  }
  const backWall = new THREE.Mesh(
    new THREE.BoxGeometry(4.3, 2.6, 0.24),
    flatMat(0xffffff, { map: tex.plaster, flatShading: false })
  );
  backWall.position.set(-0.35, 1.4, -2.1);
  backWall.castShadow = true;
  backWall.receiveShadow = true;
  smithy.add(backWall);

  // Pitched Varrock terracotta roof
  const roofL = new THREE.Mesh(new THREE.BoxGeometry(5.1, 0.2, 2.55), roofMat);
  roofL.position.set(-0.35, 3.25, -1.32);
  roofL.rotation.x = -0.45;
  roofL.castShadow = true;
  smithy.add(roofL);
  const roofR = new THREE.Mesh(new THREE.BoxGeometry(5.1, 0.2, 2.55), roofMat);
  roofR.position.set(-0.35, 3.25, 0.62);
  roofR.rotation.x = 0.45;
  roofR.castShadow = true;
  smithy.add(roofR);
  const ridge = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.26, 0.26), timberMat);
  ridge.position.set(-0.35, 3.82, -0.35);
  smithy.add(ridge);

  // Brick Furnace + Tall Chimney with Smoke
  const furnace = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.7, 1.45), stoneMat);
  furnace.position.set(-1.35, 0.95, -1.2);
  furnace.castShadow = true;
  smithy.add(furnace);
  const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.95, 3.5, 0.95), stoneMat);
  chimney.position.set(-1.35, 3.2, -1.4);
  chimney.castShadow = true;
  smithy.add(chimney);
  const coals = new THREE.Mesh(
    new THREE.BoxGeometry(0.98, 0.56, 0.35),
    flatMat(0xff6200, { emissive: 0xff4500, emissiveIntensity: 1.8 })
  );
  coals.position.set(-1.35, 0.72, -0.46);
  smithy.add(coals);

  const forgeHalo = createGlowSprite(0xff7722, 2.8, 0.78);
  forgeHalo.position.set(-1.35, 0.85, -0.15);
  smithy.add(forgeHalo);
  animated.glowSprites.push(forgeHalo);

  for (let s = 0; s < 5; s++) {
    const puff = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.3, 0),
      flatMat(0xd6d3d1, { transparent: true, opacity: 0.4, roughness: 1 })
    );
    puff.position.set(-1.35, 5.0 + s * 0.65, -1.4);
    smithy.add(puff);
    animated.smokePuffs.push({ mesh: puff, offset: s * 0.2 });
  }

  // Sculpted Anvil + Quench Barrel
  const stump = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.52, 0.62, 8), timberMat);
  stump.position.set(0.55, 0.4, 0.15);
  smithy.add(stump);
  const anvilFoot = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.24, 0.4), flatMat(0x3a3f47, { metalness: 0.78, roughness: 0.32 }));
  anvilFoot.position.set(0.55, 0.82, 0.15);
  smithy.add(anvilFoot);
  const anvilBody = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.28, 0.46), flatMat(0x525b68, { metalness: 0.82, roughness: 0.28 }));
  anvilBody.position.set(0.55, 1.06, 0.15);
  smithy.add(anvilBody);
  const anvilHorn = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.6, 5), flatMat(0x5c6675, { metalness: 0.82, roughness: 0.28 }));
  anvilHorn.rotation.z = -Math.PI / 2;
  anvilHorn.position.set(1.22, 1.06, 0.15);
  smithy.add(anvilHorn);

  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.34, 0.82, 8), timberMat);
  barrel.position.set(1.3, 0.52, -1.15);
  smithy.add(barrel);

  tagInteractive(smithy, { type: 'station', id: 'anvil', name: STATIONS.anvil.name });
  biomeGroup.add(smithy);

  // --- 5. Station: Varrock East Mine (Read / Grep / Glob) ---
  const mine = new THREE.Group();
  mine.position.set(STATIONS.mine.x, 0.02, STATIONS.mine.z);

  const rockClusters = [
    { x: 0.2, z: -0.2, s: 1.5, ore: 0x38bdf8, col: 0x5c616a },   // Runite
    { x: 1.9, z: -0.95, s: 1.28, ore: 0x22c55e, col: 0x50555d }, // Adamant
    { x: -0.95, z: -1.45, s: 1.05, ore: 0x60a5fa, col: 0x646972 }, // Mithril
    { x: 1.15, z: 1.25, s: 0.95, ore: 0xf59e0b, col: 0x5a5e66 }, // Gold
  ];
  for (const r of rockClusters) {
    const boulder = new THREE.Mesh(new THREE.DodecahedronGeometry(r.s, 0), flatMat(r.col, { roughness: 0.92 }));
    boulder.position.set(r.x, r.s * 0.58, r.z);
    boulder.scale.set(1.2, 0.94, 1.05);
    boulder.rotation.set(0.25, r.x * 1.5, 0.12);
    boulder.castShadow = true;
    boulder.receiveShadow = true;
    mine.add(boulder);

    for (let k = 0; k < 4; k++) {
      const a = k * 1.55 + r.x;
      const vein = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.25 * r.s, 0),
        flatMat(r.ore, { metalness: 0.55, roughness: 0.25, emissive: r.ore, emissiveIntensity: 0.48 })
      );
      vein.position.set(
        r.x + Math.cos(a) * r.s * 0.8,
        r.s * (0.55 + (k % 2) * 0.28),
        r.z + Math.sin(a) * r.s * 0.8
      );
      mine.add(vein);
    }
  }

  const crate = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.76, 0.88), timberMat);
  crate.position.set(-1.35, 0.38, 1.05);
  crate.rotation.y = 0.35;
  mine.add(crate);

  const lPost = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 2.3, 6), timberMat);
  lPost.position.set(-1.55, 1.15, -0.35);
  mine.add(lPost);
  const lArm = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.08, 0.08), timberMat);
  lArm.position.set(-1.28, 2.2, -0.35);
  mine.add(lArm);
  const lantern = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.22, 0),
    flatMat(0xfef08a, { emissive: 0xfacc15, emissiveIntensity: 1.6 })
  );
  lantern.position.set(-1.05, 1.98, -0.35);
  mine.add(lantern);
  const mineHalo = createGlowSprite(0xfacc15, 2.2, 0.72);
  mineHalo.position.set(-1.05, 1.98, -0.35);
  mine.add(mineHalo);
  animated.glowSprites.push(mineHalo);

  tagInteractive(mine, { type: 'station', id: 'mine', name: STATIONS.mine.name });
  biomeGroup.add(mine);

  // --- 6. Station: Aubury's Rune Circle (Thinking / Local LLM) ---
  const altar = new THREE.Group();
  altar.position.set(STATIONS.altar.x, 0.06, STATIONS.altar.z);

  const dais1 = new THREE.Mesh(new THREE.CylinderGeometry(2.65, 2.95, 0.3, 8), stoneMat);
  dais1.position.y = 0.15;
  dais1.receiveShadow = true;
  altar.add(dais1);
  const dais2 = new THREE.Mesh(new THREE.CylinderGeometry(1.85, 2.05, 0.3, 8), darkStoneMat);
  dais2.position.y = 0.44;
  dais2.receiveShadow = true;
  altar.add(dais2);

  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.46, 2.05, 0.46), stoneMat);
    pillar.position.set(Math.cos(a) * 2.1, 1.25, Math.sin(a) * 2.1);
    pillar.rotation.y = a;
    pillar.castShadow = true;
    altar.add(pillar);

    const runeCap = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.22, 0),
      flatMat(0x38bdf8, { emissive: 0x0ea5e9, emissiveIntensity: 1.25 })
    );
    runeCap.position.set(Math.cos(a) * 2.1, 2.52, Math.sin(a) * 2.1);
    altar.add(runeCap);
  }

  const obelisk = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.78, 2.0, 6), flatMat(0x4c5261));
  obelisk.position.y = 1.55;
  obelisk.castShadow = true;
  altar.add(obelisk);

  const crystal = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.68, 0),
    flatMat(0xc084fc, { emissive: 0x9333ea, emissiveIntensity: 1.45, roughness: 0.2 })
  );
  crystal.position.y = 3.25;
  altar.add(crystal);
  animated.altarCrystal = crystal;

  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.56, 6.8, 8, 1, true),
    flatMat(0xa855f7, {
      emissive: 0x9333ea,
      emissiveIntensity: 1.1,
      transparent: true,
      opacity: 0.2,
      side: THREE.DoubleSide,
    })
  );
  beam.position.y = 4.65;
  altar.add(beam);
  animated.altarBeam = beam;

  const runeRing = new THREE.Group();
  runeRing.position.y = 3.0;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const shard = new THREE.Mesh(
      new THREE.TetrahedronGeometry(0.2, 0),
      flatMat(0x38bdf8, { emissive: 0x0ea5e9, emissiveIntensity: 1.25 })
    );
    shard.position.set(Math.cos(a) * 1.4, Math.sin(i) * 0.12, Math.sin(a) * 1.4);
    runeRing.add(shard);
  }
  altar.add(runeRing);
  animated.altarRing = runeRing;

  const altarLight = new THREE.PointLight(0xa855f7, 3.0, 12);
  altarLight.position.set(0, 3.25, 0);
  altar.add(altarLight);
  animated.altarLight = altarLight;

  tagInteractive(altar, { type: 'station', id: 'altar', name: STATIONS.altar.name });
  biomeGroup.add(altar);

  // --- 7. Station: Varrock Guard Training Yard (Bash / Tests) ---
  const combat = new THREE.Group();
  combat.position.set(STATIONS.combat.x, 0.02, STATIONS.combat.z);

  const sandPit = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.45, 0.08, 12), flatMat(0xb69562));
  sandPit.position.y = 0.04;
  combat.add(sandPit);

  for (let i = 0; i < 5; i++) {
    const a = -0.6 + i * 0.55;
    const fp = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.08, 0.16), timberMat);
    fp.position.set(Math.cos(a) * 2.35, 0.54, Math.sin(a) * 2.35);
    combat.add(fp);
  }

  const dummyGroup = new THREE.Group();
  dummyGroup.position.set(0, 0.08, 0);
  const dPost = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.15, 2.05, 6), timberMat);
  dPost.position.y = 1.02;
  dummyGroup.add(dPost);
  const dBar = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.7, 6), timberMat);
  dBar.rotation.z = Math.PI / 2;
  dBar.position.y = 1.5;
  dummyGroup.add(dBar);
  const strawBody = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.44, 1.0, 8), flatMat(0xd4a957));
  strawBody.position.y = 1.3;
  dummyGroup.add(strawBody);
  const strawHead = new THREE.Mesh(new THREE.DodecahedronGeometry(0.3, 0), flatMat(0xe0b768));
  strawHead.position.y = 2.02;
  dummyGroup.add(strawHead);
  const guardHelm = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.28, 8), flatMat(0x7c8594, { metalness: 0.78 }));
  guardHelm.position.y = 2.22;
  dummyGroup.add(guardHelm);
  const targetShield = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.09, 10), flatMat(0xb91c1c));
  targetShield.rotation.x = Math.PI / 2;
  targetShield.position.set(0, 1.3, 0.44);
  dummyGroup.add(targetShield);
  const bullseye = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.1, 10), flatMat(0xfef08a));
  bullseye.rotation.x = Math.PI / 2;
  bullseye.position.set(0, 1.3, 0.45);
  dummyGroup.add(bullseye);

  combat.add(dummyGroup);
  animated.dummyGroup = dummyGroup;

  tagInteractive(combat, { type: 'station', id: 'combat', name: STATIONS.combat.name });
  biomeGroup.add(combat);

  // --- 7b. Dynamic Multi-Spot Boss Arena (4 Iconic OSRS Bosses + Movable Loot Beam) ---
  const bossArenaRoot = new THREE.Group();
  bossArenaRoot.position.set(STATIONS.combat.x, 0.08, STATIONS.combat.z);
  bossArenaRoot.visible = false;
  biomeGroup.add(bossArenaRoot);

  // Boss 1: Dark Wizard Bug (lvl-72)
  const darkWizardGroup = new THREE.Group();
  const bossRobe = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.68, 1.85, 8), flatMat(0x2e1065, { roughness: 0.8 }));
  bossRobe.position.y = 0.95;
  bossRobe.castShadow = true;
  darkWizardGroup.add(bossRobe);
  const bossTrim = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.44, 0.16, 8), flatMat(0xdc2626, { emissive: 0x991b1b, emissiveIntensity: 0.6 }));
  bossTrim.position.y = 1.62;
  darkWizardGroup.add(bossTrim);
  const bossHead = new THREE.Mesh(new THREE.DodecahedronGeometry(0.36, 0), flatMat(0x1e1b4b));
  bossHead.position.y = 2.02;
  darkWizardGroup.add(bossHead);
  const bossHat = new THREE.Mesh(new THREE.ConeGeometry(0.55, 0.92, 7), flatMat(0x1e1b4b));
  bossHat.position.y = 2.58;
  darkWizardGroup.add(bossHat);
  for (const ex of [-0.12, 0.12]) {
    const eye = new THREE.Mesh(new THREE.OctahedronGeometry(0.065, 0), new THREE.MeshBasicMaterial({ color: 0xff2a2a }));
    eye.position.set(ex, 2.05, 0.32);
    darkWizardGroup.add(eye);
  }
  const bossStaff = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 2.25, 6), flatMat(0x27190f));
  bossStaff.position.set(0.62, 1.2, 0.15);
  darkWizardGroup.add(bossStaff);
  const bossOrb = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.22, 0),
    flatMat(0xef4444, { emissive: 0xdc2626, emissiveIntensity: 1.6 })
  );
  bossOrb.position.set(0.62, 2.42, 0.15);
  darkWizardGroup.add(bossOrb);
  const dwAura = createGlowSprite(0xc026d3, 3.8, 0.72);
  dwAura.position.y = 1.6;
  darkWizardGroup.add(dwAura);
  bossArenaRoot.add(darkWizardGroup);

  // Boss 2: Bryophyta the Flaky Test (lvl-128) — Moss Giantess with vine antlers & mossy club
  const bryoGroup = new THREE.Group();
  bryoGroup.visible = false;
  const mossDarkMat = flatMat(0x1e4620, { roughness: 0.92 });
  const mossBrightMat = flatMat(0x4d7c0f, { roughness: 0.85 });
  const barkMat = flatMat(0x4a3520, { roughness: 0.95 });
  const bryoLegs = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.56, 1.0, 7), barkMat);
  bryoLegs.position.y = 0.5;
  bryoLegs.castShadow = true;
  bryoGroup.add(bryoLegs);
  const bryoTorso = new THREE.Mesh(new THREE.DodecahedronGeometry(0.78, 0), mossDarkMat);
  bryoTorso.scale.set(1.15, 1.2, 0.85);
  bryoTorso.position.y = 1.55;
  bryoTorso.castShadow = true;
  bryoGroup.add(bryoTorso);
  for (const sx of [-0.78, 0.78]) {
    const sh = new THREE.Mesh(new THREE.DodecahedronGeometry(0.42, 0), mossBrightMat);
    sh.position.set(sx, 2.05, 0);
    sh.castShadow = true;
    bryoGroup.add(sh);
  }
  const bryoHead = new THREE.Mesh(new THREE.DodecahedronGeometry(0.4, 0), barkMat);
  bryoHead.position.y = 2.55;
  bryoGroup.add(bryoHead);
  for (const ex of [-0.14, 0.14]) {
    const eye = new THREE.Mesh(new THREE.OctahedronGeometry(0.07, 0), new THREE.MeshBasicMaterial({ color: 0x4ade80 }));
    eye.position.set(ex, 2.58, 0.34);
    bryoGroup.add(eye);
    const antler = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.75, 5), mossBrightMat);
    antler.position.set(ex * 2.2, 3.05, -0.02);
    antler.rotation.z = ex < 0 ? 0.38 : -0.38;
    bryoGroup.add(antler);
  }
  const bryoClub = new THREE.Group();
  bryoClub.position.set(0.88, 1.75, 0.25);
  const clubShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.13, 1.75, 6), barkMat);
  clubShaft.position.y = 0.2;
  bryoClub.add(clubShaft);
  const clubHead = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32, 0), mossBrightMat);
  clubHead.position.y = 1.1;
  bryoClub.add(clubHead);
  bryoGroup.add(bryoClub);
  const bryoSpores = [];
  for (let i = 0; i < 4; i++) {
    const sp = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.11, 0),
      flatMat(0x4ade80, { emissive: 0x22c55e, emissiveIntensity: 1.5 })
    );
    bryoGroup.add(sp);
    bryoSpores.push({ mesh: sp, angle: (i / 4) * Math.PI * 2 });
  }
  const bryoAura = createGlowSprite(0x22c55e, 4.1, 0.65);
  bryoAura.position.y = 1.8;
  bryoGroup.add(bryoAura);
  bossArenaRoot.add(bryoGroup);

  // Boss 3: Obor the Segfault Giant (lvl-106) — Hulking Hill Giant with spiked greatclub
  const oborGroup = new THREE.Group();
  oborGroup.visible = false;
  const giantSkinMat = flatMat(0xb58d63, { roughness: 0.85 });
  const giantTunicMat = flatMat(0x451a03, { roughness: 0.92 });
  const ironSpikeMat = flatMat(0x64748b, { metalness: 0.78, roughness: 0.28 });
  for (const lx of [-0.34, 0.34]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.95, 7), giantSkinMat);
    leg.position.set(lx, 0.48, 0);
    leg.castShadow = true;
    oborGroup.add(leg);
  }
  const oborWaist = new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.72, 0.62, 8), giantTunicMat);
  oborWaist.position.y = 1.1;
  oborWaist.castShadow = true;
  oborGroup.add(oborWaist);
  const oborChest = new THREE.Mesh(new THREE.BoxGeometry(1.42, 1.12, 0.88), giantSkinMat);
  oborChest.position.y = 1.92;
  oborChest.castShadow = true;
  oborGroup.add(oborChest);
  const oborHead = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.62, 0.58), giantSkinMat);
  oborHead.position.y = 2.74;
  oborGroup.add(oborHead);
  for (const hx of [-0.26, 0.26]) {
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.52, 5), flatMat(0xe7e5e4));
    horn.position.set(hx * 1.35, 3.12, 0.04);
    horn.rotation.z = hx < 0 ? 0.52 : -0.52;
    oborGroup.add(horn);
    const eye = new THREE.Mesh(new THREE.OctahedronGeometry(0.065, 0), new THREE.MeshBasicMaterial({ color: 0xfbbf24 }));
    eye.position.set(hx * 0.55, 2.78, 0.31);
    oborGroup.add(eye);
  }
  const oborClub = new THREE.Group();
  oborClub.position.set(0.95, 1.9, 0.28);
  const oShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.22, 1.95, 6), flatMat(0x5c3c22));
  oShaft.position.y = 0.25;
  oShaft.castShadow = true;
  oborClub.add(oShaft);
  for (let s = 0; s < 4; s++) {
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.26, 5), ironSpikeMat);
    const a = (s / 4) * Math.PI * 2;
    spike.position.set(Math.cos(a) * 0.2, 0.92, Math.sin(a) * 0.2);
    spike.rotation.z = -Math.cos(a) * 1.2;
    spike.rotation.x = Math.sin(a) * 1.2;
    oborClub.add(spike);
  }
  oborGroup.add(oborClub);
  const oborAura = createGlowSprite(0xf59e0b, 4.2, 0.66);
  oborAura.position.y = 1.9;
  oborGroup.add(oborAura);
  bossArenaRoot.add(oborGroup);

  // Boss 4: Elvarg the Prod Dragon (lvl-83) — Classic OSRS Green Dragon with flapping wings!
  const elvargGroup = new THREE.Group();
  elvargGroup.visible = false;
  const dragGreenMat = flatMat(0x15803d, { roughness: 0.65, metalness: 0.15 });
  const dragDarkMat = flatMat(0x14532d, { roughness: 0.72 });
  const dragBellyMat = flatMat(0xd9f99d, { roughness: 0.8 });
  const dragBody = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.84, 1.65), dragGreenMat);
  dragBody.position.set(0, 1.35, -0.1);
  dragBody.castShadow = true;
  elvargGroup.add(dragBody);
  const dragBelly = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.26, 1.48), dragBellyMat);
  dragBelly.position.set(0, 0.96, -0.08);
  elvargGroup.add(dragBelly);
  const dragNeck = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.34, 0.95, 7), dragGreenMat);
  dragNeck.position.set(0, 2.02, 0.65);
  dragNeck.rotation.x = 0.42;
  elvargGroup.add(dragNeck);
  const dragHead = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.46, 0.96), dragGreenMat);
  dragHead.position.set(0, 2.46, 1.05);
  dragHead.castShadow = true;
  elvargGroup.add(dragHead);
  for (const hx of [-0.22, 0.22]) {
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.56, 5), flatMat(0xfef3c7));
    horn.position.set(hx, 2.8, 0.72);
    horn.rotation.x = -0.58;
    elvargGroup.add(horn);
    const eye = new THREE.Mesh(new THREE.OctahedronGeometry(0.065, 0), new THREE.MeshBasicMaterial({ color: 0xfef08a }));
    eye.position.set(hx * 1.05, 2.55, 1.35);
    elvargGroup.add(eye);
  }
  const dragFire = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.2, 0),
    flatMat(0xff6200, { emissive: 0xf97316, emissiveIntensity: 1.8 })
  );
  dragFire.position.set(0, 2.36, 1.6);
  elvargGroup.add(dragFire);
  const dragTail = new THREE.Mesh(new THREE.ConeGeometry(0.24, 1.45, 6), dragDarkMat);
  dragTail.rotation.x = -Math.PI * 0.45;
  dragTail.position.set(0, 1.15, -1.45);
  elvargGroup.add(dragTail);
  // Articulated flapping dragon wings
  const makeWing = (side) => {
    const piv = new THREE.Group();
    piv.position.set(side * 0.48, 1.65, -0.05);
    const wing = new THREE.Mesh(new THREE.BoxGeometry(1.65, 0.08, 1.05), dragDarkMat);
    wing.position.set(side * 0.82, 0.12, -0.1);
    wing.castShadow = true;
    piv.add(wing);
    const edge = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.12, 0.14), dragGreenMat);
    edge.position.set(side * 0.82, 0.15, 0.42);
    piv.add(edge);
    return piv;
  };
  const elvargLeftWing = makeWing(-1);
  const elvargRightWing = makeWing(1);
  elvargGroup.add(elvargLeftWing, elvargRightWing);
  const elvargAura = createGlowSprite(0xff6200, 4.4, 0.72);
  elvargAura.position.set(0, 1.8, 0.2);
  elvargGroup.add(elvargAura);
  bossArenaRoot.add(elvargGroup);

  const bossModels = {
    'dark-wizard': darkWizardGroup,
    bryophyta: bryoGroup,
    obor: oborGroup,
    elvarg: elvargGroup,
  };
  let activeBossId = 'dark-wizard';

  // Movable Golden OSRS Loot Beam + Chest (drops wherever the boss was slain!)
  const lootRoot = new THREE.Group();
  lootRoot.position.set(STATIONS.combat.x, 0.04, STATIONS.combat.z);
  biomeGroup.add(lootRoot);
  const lootBeam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.55, 8.2, 10, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  lootBeam.position.set(0, 4.15, 0);
  lootBeam.visible = false;
  lootRoot.add(lootBeam);
  const lootChest = new THREE.Mesh(
    new THREE.BoxGeometry(0.52, 0.36, 0.38),
    flatMat(0xfacc15, { emissive: 0xd97706, emissiveIntensity: 0.9, metalness: 0.7 })
  );
  lootChest.position.set(0, 0.25, 0);
  lootChest.visible = false;
  lootRoot.add(lootChest);

  // --- 8. Station: Stone-Walled Varrock Canal Dock (Idle Fishing) ---
  const pond = new THREE.Group();
  pond.position.set(STATIONS.pond.x, 0, STATIONS.pond.z);

  // Stone canal curbing ring around pond
  const canalRim = new THREE.Mesh(new THREE.TorusGeometry(2.95, 0.24, 6, 18), stoneMat);
  canalRim.rotation.x = Math.PI / 2;
  canalRim.position.y = 0.02;
  pond.add(canalRim);

  const waterMat = createWaterMaterial();
  const waterGeo = new THREE.CircleGeometry(2.9, 28);
  waterGeo.rotateX(-Math.PI / 2);
  const water = new THREE.Mesh(waterGeo, waterMat);
  water.position.y = -0.2;
  pond.add(water);
  animated.waterMats.push(waterMat);

  for (let p = 0; p < 5; p++) {
    const plank = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.12, 1.15), timberMat);
    plank.position.set(1.25 + p * 0.38, 0.08, 0.0);
    pond.add(plank);
  }
  const bobber = new THREE.Mesh(new THREE.SphereGeometry(0.11, 7, 7), flatMat(0xef4444, { emissive: 0x991b1b, emissiveIntensity: 0.3 }));
  bobber.position.set(-0.2, -0.16, 0.3);
  pond.add(bobber);
  animated.bobber = bobber;

  for (const [lx, lz, s] of [[-1.1, -0.7, 0.32], [-1.5, 0.5, 0.25], [0.2, 1.4, 0.28]]) {
    const lily = new THREE.Mesh(new THREE.CylinderGeometry(s, s, 0.04, 8), flatMat(0x2e7d32));
    lily.position.set(lx, -0.15, lz);
    pond.add(lily);
  }

  tagInteractive(pond, { type: 'station', id: 'pond', name: STATIONS.pond.name, castShadow: false });
  biomeGroup.add(pond);

  // --- 9. Classic Varrock Market Stall + Flanking Tudor Townhomes & Rose Planters ---
  const stall = new THREE.Group();
  stall.position.set(-2.2, 0.02, 7.6);
  const counter = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.9, 1.0), timberMat);
  counter.position.y = 0.45;
  stall.add(counter);
  for (const [sx, sz] of [[-1.05, -0.4], [1.05, -0.4], [-1.05, 0.4], [1.05, 0.4]]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.2, 0.12), timberMat);
    p.position.set(sx, 1.1, sz);
    stall.add(p);
  }
  for (let i = 0; i < 5; i++) {
    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 0.08, 1.35),
      flatMat(i % 2 === 0 ? 0xb91c1c : 0xfef3c7, { roughness: 0.85 })
    );
    stripe.position.set(-1.0 + i * 0.5, 2.24, 0);
    stripe.rotation.x = 0.18;
    stall.add(stripe);
  }
  biomeGroup.add(stall);

  // 4 Individual Hero Cottages around Varrock Square (Developer, Tester, Reviewer, Designer)
  const glowingWindows = [];
  const cottageData = [];
  const snowCaps = [];
  const plasterMat = flatMat(0xffffff, { map: tex.plaster, flatShading: false, roughness: 0.88 });
  const buildHeroCottage = (hx, hz, ry, signColor, ownerLabel) => {
    const h = new THREE.Group();
    h.position.set(hx, 0, hz);
    h.rotation.y = ry;
    const base = new THREE.Mesh(new THREE.BoxGeometry(4.2, 2.2, 3.4), stoneMat);
    base.position.y = 1.1;
    base.castShadow = true;
    base.receiveShadow = true;
    h.add(base);
    const upper = new THREE.Mesh(new THREE.BoxGeometry(4.55, 2.1, 3.7), plasterMat);
    upper.position.y = 3.25;
    upper.castShadow = true;
    upper.receiveShadow = true;
    h.add(upper);
    const rL = new THREE.Mesh(new THREE.BoxGeometry(4.9, 0.22, 2.65), roofMat);
    rL.position.set(0, 4.92, -1.0);
    rL.rotation.x = -0.58;
    rL.castShadow = true;
    h.add(rL);
    const rR = new THREE.Mesh(new THREE.BoxGeometry(4.9, 0.22, 2.65), roofMat);
    rR.position.set(0, 4.92, 1.0);
    rR.rotation.x = 0.58;
    rR.castShadow = true;
    h.add(rR);
    // Stone hearth chimney on the roof
    const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.66, 1.85, 0.66), stoneMat);
    chimney.position.set(1.45, 5.2, -0.7);
    chimney.castShadow = true;
    h.add(chimney);
    const chimneyCap = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.16, 0.82), darkStoneMat);
    chimneyCap.position.set(1.45, 6.14, -0.7);
    h.add(chimneyCap);

    // Cozy smoke puffs that animate whenever this cottage's owner is sleeping indoors!
    const smokePuffs = [];
    for (let s = 0; s < 4; s++) {
      const puff = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.24, 0),
        flatMat(0xe7e5e4, { transparent: true, opacity: 0.36, roughness: 1 })
      );
      puff.position.set(1.45, 6.35 + s * 0.5, -0.7);
      puff.visible = false;
      h.add(puff);
      smokePuffs.push({ mesh: puff, offset: s * 0.25 });
    }

    // Optional snow blankets on roof (visible when Snow mode is active!)
    const snowMat = flatMat(0xf1f5f9, { roughness: 0.95 });
    const sL = new THREE.Mesh(new THREE.BoxGeometry(4.95, 0.14, 2.68), snowMat);
    sL.position.set(0, 5.04, -1.0);
    sL.rotation.x = -0.58;
    sL.visible = false;
    h.add(sL);
    const sR = new THREE.Mesh(new THREE.BoxGeometry(4.95, 0.14, 2.68), snowMat);
    sR.position.set(0, 5.04, 1.0);
    sR.rotation.x = 0.58;
    sR.visible = false;
    h.add(sR);
    snowCaps.push(sL, sR);

    const winMat = flatMat(0xffd27d, { emissive: 0xffa726, emissiveIntensity: 0.9, roughness: 0.2 });
    glowingWindows.push(winMat);
    for (const wx of [-1.05, 1.05]) {
      const win = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.9, 0.14), winMat);
      win.position.set(wx, 3.25, 1.88);
      h.add(win);
    }
    const door = new THREE.Mesh(new THREE.BoxGeometry(1.0, 1.8, 0.16), timberMat);
    door.position.set(0, 0.9, 1.72);
    h.add(door);
    const sign = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.34, 0.14), flatMat(signColor, { metalness: 0.55, roughness: 0.3 }));
    sign.position.set(0, 2.08, 1.82);
    h.add(sign);
    tagInteractive(h, { type: 'station', id: 'home', name: `${ownerLabel}'s Cottage` });
    biomeGroup.add(h);
    cottageData.push({ group: h, winMat, smokePuffs, sleeping: false });
  };
  buildHeroCottage(-12.6, -2.5, Math.PI / 2, 0xe67e22, 'Developer');
  buildHeroCottage(12.6, -2.5, -Math.PI / 2, 0x22c55e, 'Tester');
  buildHeroCottage(12.6, 4.5, -Math.PI / 2, 0x38bdf8, 'Reviewer');
  buildHeroCottage(-12.6, 9.2, Math.PI / 2, 0xa855f7, 'Designer');

  // Stone rose planters around Varrock Square corners (Varrock-only)
  const varrockPlanters = new THREE.Group();
  for (const [px, pz] of [[-4.0, -0.7], [4.0, -0.7], [-4.0, 3.8], [4.0, 3.8]]) {
    const planter = new THREE.Group();
    planter.position.set(px, 0, pz);
    const box = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.42, 1.05), stoneMat);
    box.position.y = 0.21;
    planter.add(box);
    const bush = new THREE.Mesh(new THREE.DodecahedronGeometry(0.46, 0), flatMat(0x2f6b24));
    bush.position.y = 0.56;
    planter.add(bush);
    for (let r = 0; r < 4; r++) {
      const a = r * 1.57;
      const rose = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.11, 0),
        flatMat(r % 2 === 0 ? 0xe11d48 : 0xfacc15, { emissive: r % 2 === 0 ? 0x9f1239 : 0xca8a04, emissiveIntensity: 0.25 })
      );
      rose.position.set(Math.cos(a) * 0.28, 0.78, Math.sin(a) * 0.28);
      planter.add(rose);
    }
    varrockPlanters.add(planter);
  }
  biomeGroup.add(varrockPlanters);

  // --- 10. Iconic OSRS Tree Species: Yew, Magic, Willow, Maple, Oak & Redwood ---
  const magicSparkles = [];
  const treeSpecs = [
    { x: -10.0, z: -8.2, kind: 'yew', name: 'Yew Tree', scale: 1.25 },          // Classic Varrock Palace Yew!
    { x: 10.4, z: -7.8, kind: 'magic', name: 'Magic Tree', scale: 1.22 },       // Shimmering arcane Magic Tree!
    { x: -9.8, z: 7.4, kind: 'willow', name: 'Willow Tree', scale: 1.15 },      // Weeping Willow by the Canal!
    { x: 10.8, z: 8.6, kind: 'maple', name: 'Maple Tree', scale: 1.18 },        // Fiery autumn Maple!
    { x: 5.2, z: 11.2, kind: 'oak', name: 'Oak Tree', scale: 1.2 },             // Sturdy classic Oak!
    { x: -5.8, z: 11.4, kind: 'redwood', name: 'Redwood Tree', scale: 1.35 },   // Towering thick Redwood!
    { x: 13.4, z: 4.4, kind: 'maple', name: 'Maple Tree', scale: 1.05 },
    { x: -13.4, z: 3.8, kind: 'oak', name: 'Oak Tree', scale: 1.1 },
  ];

  for (const spec of treeSpecs) {
    const { x: tx, z: tz, kind, name, scale } = spec;
    const tree = new THREE.Group();
    tree.position.set(tx, 0.1, tz);

    if (kind === 'willow') {
      // Gnarled olive-brown trunk + long drooping weeping willow vines
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.26 * scale, 0.44 * scale, 2.0 * scale, 7), flatMat(0x5b4a32));
      trunk.position.y = 1.0 * scale;
      trunk.castShadow = true;
      tree.add(trunk);
      const top = new THREE.Mesh(new THREE.DodecahedronGeometry(1.35 * scale, 0), flatMat(0x6c8c3e));
      top.position.y = 2.45 * scale;
      top.scale.set(1.2, 0.72, 1.2);
      top.castShadow = true;
      tree.add(top);
      for (let f = 0; f < 7; f++) {
        const a = (f / 7) * Math.PI * 2;
        const frond = new THREE.Mesh(new THREE.CylinderGeometry(0.14 * scale, 0.06 * scale, 1.85 * scale, 5), flatMat(0x7d9e48));
        frond.position.set(Math.cos(a) * 1.1 * scale, 1.45 * scale, Math.sin(a) * 1.1 * scale);
        frond.rotation.z = Math.cos(a) * 0.16;
        frond.rotation.x = -Math.sin(a) * 0.16;
        tree.add(frond);
      }
    } else if (kind === 'maple') {
      // Classic OSRS fiery orange-crimson autumn Maple
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.24 * scale, 0.38 * scale, 2.1 * scale, 7), flatMat(0x5b3b22));
      trunk.position.y = 1.05 * scale;
      trunk.castShadow = true;
      tree.add(trunk);
      let first = true;
      for (const [ox, oy, oz, rad, col] of [
        [0, 2.55, 0, 1.42, 0xc2410c],
        [0.72, 2.9, 0.35, 1.0, 0xea580c],
        [-0.68, 2.75, -0.3, 0.95, 0xd97706],
      ]) {
        const crown = new THREE.Mesh(new THREE.DodecahedronGeometry(rad * scale, 0), flatMat(col));
        crown.position.set(ox * scale, oy * scale, oz * scale);
        if (first) { crown.castShadow = true; first = false; }
        tree.add(crown);
      }
    } else if (kind === 'yew') {
      // Iconic thick gnarled Varrock Palace Yew with deep dark-emerald layered canopy
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.38 * scale, 0.58 * scale, 2.3 * scale, 7), flatMat(0x3f2a1d));
      trunk.position.y = 1.15 * scale;
      trunk.castShadow = true;
      tree.add(trunk);
      let first = true;
      for (const [oy, rad, ht, col] of [
        [2.3, 1.65, 1.55, 0x1b4322],
        [3.2, 1.32, 1.45, 0x225429],
        [4.05, 0.86, 1.25, 0x2b6632],
      ]) {
        const layer = new THREE.Mesh(new THREE.ConeGeometry(rad * scale, ht * scale, 7), flatMat(col));
        layer.position.y = oy * scale;
        if (first) { layer.castShadow = true; first = false; }
        tree.add(layer);
      }
    } else if (kind === 'magic') {
      // Iconic silvery-grey bark + mystical blue-teal foliage + orbiting golden sparkles!
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.3 * scale, 0.48 * scale, 2.4 * scale, 7), flatMat(0x8e959e, { roughness: 0.7 }));
      trunk.position.y = 1.2 * scale;
      trunk.castShadow = true;
      tree.add(trunk);
      let first = true;
      for (const [ox, oy, oz, rad, col] of [
        [0, 2.85, 0, 1.48, 0x1f6e78],
        [0.7, 3.2, 0.35, 1.02, 0x2a8a94],
        [-0.65, 3.05, -0.35, 0.98, 0x1a5b66],
      ]) {
        const crown = new THREE.Mesh(new THREE.DodecahedronGeometry(rad * scale, 0), flatMat(col, { emissive: 0x0e4d57, emissiveIntensity: 0.3 }));
        crown.position.set(ox * scale, oy * scale, oz * scale);
        if (first) { crown.castShadow = true; first = false; }
        tree.add(crown);
      }
      for (let sp = 0; sp < 7; sp++) {
        const star = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.11, 0),
          flatMat(sp % 2 === 0 ? 0xfef08a : 0x67e8f9, { emissive: sp % 2 === 0 ? 0xfacc15 : 0x38bdf8, emissiveIntensity: 1.6 })
        );
        tree.add(star);
        magicSparkles.push({ mesh: star, angle: (sp / 7) * Math.PI * 2, radius: 1.65 * scale, baseY: 2.4 * scale, idx: sp });
      }
    } else if (kind === 'redwood') {
      // Massive towering russet-red Redwood trunk with high dense evergreen crown
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.55 * scale, 0.78 * scale, 4.2 * scale, 8), flatMat(0x7c2d12));
      trunk.position.y = 2.1 * scale;
      trunk.castShadow = true;
      tree.add(trunk);
      let first = true;
      for (const [oy, rad, ht, col] of [
        [3.9, 1.75, 1.7, 0x265928],
        [4.95, 1.38, 1.6, 0x306e31],
        [5.85, 0.88, 1.35, 0x3d823b],
      ]) {
        const tier = new THREE.Mesh(new THREE.ConeGeometry(rad * scale, ht * scale, 8), flatMat(col));
        tier.position.y = oy * scale;
        if (first) { tier.castShadow = true; first = false; }
        tree.add(tier);
      }
    } else {
      // Classic sturdy Varrock Oak
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.28 * scale, 0.44 * scale, 2.1 * scale, 7), flatMat(0x523620));
      trunk.position.y = 1.05 * scale;
      trunk.castShadow = true;
      tree.add(trunk);
      let first = true;
      for (const [ox, oy, oz, rad, col] of [
        [0, 2.55, 0, 1.48, 0x2f6b24],
        [0.72, 2.9, 0.35, 1.02, 0x3f7f2d],
        [-0.65, 2.75, -0.3, 0.96, 0x377427],
      ]) {
        const crown = new THREE.Mesh(new THREE.DodecahedronGeometry(rad * scale, 0), flatMat(col));
        crown.position.set(ox * scale, oy * scale, oz * scale);
        if (first) { crown.castShadow = true; first = false; }
        tree.add(crown);
      }
    }

    tagInteractive(tree, { type: 'station', id: 'woodcut', name });
    animated.trees.push({ group: tree, phase: tx * 0.5 + tz * 0.4 });
    biomeGroup.add(tree);
  }

  for (let i = 0; i < 16; i++) {
    const ff = new THREE.Mesh(new THREE.OctahedronGeometry(0.06, 0), new THREE.MeshBasicMaterial({ color: 0xfef08a }));
    const base = new THREE.Vector3((Math.random() - 0.5) * 18, 1.0 + Math.random() * 2.5, (Math.random() - 0.5) * 16);
    ff.position.copy(base);
    biomeGroup.add(ff);
    animated.fireflies.push({ mesh: ff, base, phase: Math.random() * Math.PI * 2, speed: 0.6 + Math.random() * 0.7 });
  }

  for (let c = 0; c < 6; c++) {
    const cloud = new THREE.Group();
    const cMat = flatMat(0xfff7ed, { roughness: 1, transparent: true, opacity: 0.82 });
    for (const [cx, cy, cz, r] of [[0, 0, 0, 1.7], [1.45, -0.15, 0.2, 1.2], [-1.4, -0.2, -0.15, 1.15]]) {
      const puff = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 0), cMat);
      puff.position.set(cx, cy, cz);
      puff.scale.set(1.3, 0.65, 0.95);
      cloud.add(puff);
    }
    cloud.position.set(-22 + c * 9, 13.5 + (c % 3) * 1.4, -14 + (c % 2) * 8);
    biomeGroup.add(cloud);
    animated.clouds.push({ group: cloud, speed: 0.35 + (c % 3) * 0.14 });
  }

  // 3D Falling Snow Particle System
  const SNOW_COUNT = 240;
  const snowPositions = new Float32Array(SNOW_COUNT * 3);
  for (let i = 0; i < SNOW_COUNT; i++) {
    snowPositions[i * 3] = (Math.random() - 0.5) * 34;
    snowPositions[i * 3 + 1] = Math.random() * 16;
    snowPositions[i * 3 + 2] = (Math.random() - 0.5) * 32;
  }
  const snowGeo = new THREE.BufferGeometry();
  snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPositions, 3));
  const snowPoints = new THREE.Points(
    snowGeo,
    new THREE.PointsMaterial({ color: 0xffffff, size: 0.22, transparent: true, opacity: 0.9 })
  );
  snowPoints.visible = false;
  biomeGroup.add(snowPoints);

  // 3D Slanted Rain Streaks Particle System
  const RAIN_COUNT = 200;
  const rainPos = new Float32Array(RAIN_COUNT * 6);
  for (let i = 0; i < RAIN_COUNT; i++) {
    const rx = (Math.random() - 0.5) * 34;
    const ry = Math.random() * 16;
    const rz = (Math.random() - 0.5) * 32;
    rainPos[i * 6] = rx;
    rainPos[i * 6 + 1] = ry;
    rainPos[i * 6 + 2] = rz;
    rainPos[i * 6 + 3] = rx - 0.14;
    rainPos[i * 6 + 4] = ry - 0.72;
    rainPos[i * 6 + 5] = rz;
  }
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rainLines = new THREE.LineSegments(
    rainGeo,
    new THREE.LineBasicMaterial({ color: 0xbae6fd, transparent: true, opacity: 0.52 })
  );
  rainLines.visible = false;
  biomeGroup.add(rainLines);

  scene.add(biomeGroup);

  let lightBoost = 1.0;
  let baseWinGlow = 0.9;
  let weatherMode = 'clear';
  let qualityMode = 'hd';
  let bossActive = false;
  let bossFailing = false;
  let lootBeamTimer = 0;

  function applyWeather(mode) {
    weatherMode = mode;
    const isSnow = mode === 'snow';
    const isRain = mode === 'rain';
    snowPoints.visible = isSnow;
    rainLines.visible = isRain;
    for (const sc of snowCaps) sc.visible = isSnow;
    terrain.material.color.setHex(isSnow ? 0xdbeafe : isRain ? 0xcbd5e1 : 0xffffff);
  }

  // --- 14. Varrock Context Desk & Growing Paper/Scroll Stack (East of Bonfire) ---
  const CTX_X = 3.55;
  const CTX_Z = 1.55;
  const contextDesk = new THREE.Group();
  contextDesk.position.set(CTX_X, 0, CTX_Z);

  // Sturdy oak scribe table
  const darkWoodMat = flatMat(0x4a2f1a, { roughness: 0.9 });
  const deskTop = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.12, 1.15), timberMat);
  deskTop.position.y = 0.72;
  deskTop.castShadow = true;
  deskTop.receiveShadow = true;
  contextDesk.add(deskTop);
  for (const [lx, lz] of [[-0.62, -0.44], [0.62, -0.44], [-0.62, 0.44], [0.62, 0.44]]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.72, 0.12), darkWoodMat);
    leg.position.set(lx, 0.36, lz);
    contextDesk.add(leg);
  }
  const deskBlotter = new THREE.Mesh(
    new THREE.BoxGeometry(1.18, 0.02, 0.86),
    flatMat(0x2d4a36, { roughness: 0.9 })
  );
  deskBlotter.position.y = 0.79;
  contextDesk.add(deskBlotter);
  // Inkwell & white quill feather on the corner
  const inkwell = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.12, 8), darkStoneMat);
  inkwell.position.set(0.55, 0.84, 0.34);
  contextDesk.add(inkwell);
  const quill = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.36, 5), flatMat(0xf8fafc, { roughness: 0.7 }));
  quill.position.set(0.59, 1.02, 0.36);
  quill.rotation.z = -0.35;
  contextDesk.add(quill);

  // Dynamic tower of parchment reams, logbooks, and wax-sealed scrolls
  const stackTower = new THREE.Group();
  stackTower.position.set(-0.08, 0.80, -0.02);
  contextDesk.add(stackTower);

  const paperLightMat = flatMat(0xf4e8c8, { roughness: 0.88 });
  const paperWarmMat = flatMat(0xe8d5ab, { roughness: 0.9 });
  const tomeRedMat = flatMat(0x7c2d12, { roughness: 0.78 });
  const tomeBlueMat = flatMat(0x1e3a5f, { roughness: 0.78 });
  const sealMat = flatMat(0xdc2626, { roughness: 0.5 });
  const inkLineMat = flatMat(0x3f3222, { roughness: 0.95 });

  const MAX_STACK_LAYERS = 26;
  const stackLayers = [];
  for (let i = 0; i < MAX_STACK_LAYERS; i++) {
    const layer = new THREE.Group();
    const y = i * 0.095;
    // Slight organic lean & jitter so tall stacks look precariously piled up!
    const ox = Math.sin(i * 1.7) * 0.045;
    const oz = Math.cos(i * 2.1) * 0.04;
    layer.position.set(ox, y, oz);
    layer.rotation.y = Math.sin(i * 2.4) * 0.28;

    if (i % 6 === 4) {
      // Leather-bound context logbook tome
      const book = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.09, 0.56), i % 12 === 4 ? tomeRedMat : tomeBlueMat);
      layer.add(book);
      const pages = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.072, 0.52), paperLightMat);
      pages.position.x = 0.025;
      layer.add(pages);
    } else {
      // Stack of parchment papers
      const ream = new THREE.Mesh(
        new THREE.BoxGeometry(0.68 + (i % 3) * 0.04, 0.078, 0.52 + ((i + 1) % 3) * 0.03),
        i % 2 === 0 ? paperLightMat : paperWarmMat
      );
      layer.add(ream);
      // Ink lines on top sheet
      const ink = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.008, 0.3), inkLineMat);
      ink.position.y = 0.042;
      layer.add(ink);
      // Rolled parchment scroll with red wax seal on every 3rd paper ream
      if (i % 3 === 1) {
        const scroll = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.44, 7), paperLightMat);
        scroll.rotation.z = Math.PI / 2;
        scroll.rotation.y = 0.35;
        scroll.position.set(0.06, 0.065, 0.14);
        layer.add(scroll);
        const seal = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.03, 6), sealMat);
        seal.position.set(0.06, 0.088, 0.14);
        layer.add(seal);
      }
    }
    layer.visible = i < 2;
    stackTower.add(layer);
    stackLayers.push(layer);
  }

  // Overflow loose sheets & scrolls scattered around the desk when context >= 75%
  const overflowPapers = [];
  const overflowCoords = [
    [-0.86, 0.02, 0.55, 0.4],
    [0.82, 0.02, -0.42, -0.6],
    [-0.78, 0.02, -0.58, 1.1],
    [0.88, 0.02, 0.48, -0.25],
    [0.12, 0.02, 0.78, 0.8],
    [-0.25, 0.02, -0.76, -0.9],
  ];
  for (const [px, py, pz, ry] of overflowCoords) {
    const sheet = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.015, 0.32), paperLightMat);
    sheet.position.set(px, py, pz);
    sheet.rotation.y = ry;
    sheet.visible = false;
    contextDesk.add(sheet);
    overflowPapers.push(sheet);
  }

  // Lightweight additive warning halo atop the stack when context is getting high (zero PointLight cost)
  const contextGlowSprite = createGlowSprite(0xffffff, 2.3, 0.85);
  contextGlowSprite.position.set(0, 2.2, 0);
  contextGlowSprite.visible = false;
  contextDesk.add(contextGlowSprite);

  let contextPctVal = 12;
  let visibleLayerCount = 3;
  tagInteractive(contextDesk, { type: 'station', id: 'context', name: 'Context Scroll Stack' });
  biomeGroup.add(contextDesk);

  // --- 15. Distinct Monumental 3D Worlds for Lumbridge, Kourend, Prifddinas & Morytania ---
  const cityWaterMat = createWaterMaterial();
  animated.waterMats.push(cityWaterMat);

  // A. LUMBRIDGE CASTLE (West Castle Keep facing East + Full N-S River Lum + Wooden Bridge + SW Church!)
  const lumbridgeArch = new THREE.Group();
  lumbridgeArch.visible = false;
  // West Castle Keep & Twin Square Gatehouse Towers
  const lKeep = new THREE.Mesh(new THREE.BoxGeometry(4.4, 7.8, 10.6), stoneMat);
  lKeep.position.set(-12.2, 3.9, 0.4);
  lKeep.castShadow = true; lKeep.receiveShadow = true;
  lumbridgeArch.add(lKeep);
  for (const tz of [-4.2, 5.0]) {
    const t = new THREE.Mesh(new THREE.BoxGeometry(3.4, 9.2, 3.4), stoneMat);
    t.position.set(-9.4, 4.6, tz);
    t.castShadow = true; t.receiveShadow = true;
    lumbridgeArch.add(t);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(2.6, 2.8, 4), roofMat);
    cap.position.set(-9.4, 10.5, tz);
    cap.rotation.y = Math.PI / 4;
    lumbridgeArch.add(cap);
    const lBan = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.6, 1.1), castleBannerMat);
    lBan.position.set(-7.65, 4.2, tz);
    lumbridgeArch.add(lBan);
    const lStr = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.2, 0.26), castleStripeMat);
    lStr.position.set(-7.63, 4.2, tz);
    lumbridgeArch.add(lStr);
  }
  const lArch = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.4, 6.2), stoneMat);
  lArch.position.set(-9.2, 4.6, 0.4);
  lumbridgeArch.add(lArch);
  const lCourtyardWallN = new THREE.Mesh(new THREE.BoxGeometry(5.6, 2.6, 0.9), stoneMat);
  lCourtyardWallN.position.set(-6.4, 1.3, -4.6);
  lumbridgeArch.add(lCourtyardWallN);
  const lCourtyardWallS = new THREE.Mesh(new THREE.BoxGeometry(5.6, 2.6, 0.9), stoneMat);
  lCourtyardWallS.position.set(-6.4, 1.3, 5.4);
  lumbridgeArch.add(lCourtyardWallS);
  // Full North-South River Lum flowing down x = +7.4
  const riverGeo = new THREE.PlaneGeometry(4.4, 38, 10, 28);
  riverGeo.rotateX(-Math.PI / 2);
  const riverLum = new THREE.Mesh(riverGeo, cityWaterMat);
  riverLum.position.set(7.4, -0.18, 0);
  lumbridgeArch.add(riverLum);
  // Iconic Wooden Lumbridge Bridge crossing the River Lum at z = -1.2
  const lBridge = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.24, 2.8), timberMat);
  lBridge.position.set(7.4, 0.22, -1.2);
  lBridge.castShadow = true; lBridge.receiveShadow = true;
  lumbridgeArch.add(lBridge);
  for (const bz of [-2.45, 0.05]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.55, 0.16), timberMat);
    rail.position.set(7.4, 0.62, bz);
    lumbridgeArch.add(rail);
  }
  // SW Lumbridge Church Steeple behind the Church Altar
  const lChurch = new THREE.Mesh(new THREE.BoxGeometry(4.2, 3.6, 3.2), stoneMat);
  lChurch.position.set(-9.6, 1.8, 9.6);
  lChurch.castShadow = true;
  lumbridgeArch.add(lChurch);
  const lSteeple = new THREE.Mesh(new THREE.ConeGeometry(1.4, 4.2, 4), roofMat);
  lSteeple.position.set(-9.6, 5.6, 9.6);
  lSteeple.rotation.y = Math.PI / 4;
  lumbridgeArch.add(lSteeple);
  biomeGroup.add(lumbridgeArch);

  // B. KOUREND CASTLE (Massive Central 4-Turret Fortress Island + Square Water Moat + 4 Stone Bridges!)
  const kourendArch = new THREE.Group();
  kourendArch.visible = false;
  // Square Moat Water surrounding the central castle island
  const moatGeo = new THREE.RingGeometry(4.4, 6.9, 4);
  moatGeo.rotateX(-Math.PI / 2);
  moatGeo.rotateY(Math.PI / 4);
  const kourendMoat = new THREE.Mesh(moatGeo, cityWaterMat);
  kourendMoat.position.set(0, -0.18, -1.6);
  kourendArch.add(kourendMoat);
  // Central Royal Kourend Keep Island (raised dais + 4 corner towers + central citadel)
  const kDais = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.7, 6.4), darkStoneMat);
  kDais.position.set(0, 0.35, -1.6);
  kDais.receiveShadow = true;
  kourendArch.add(kDais);
  const kKeep = new THREE.Mesh(new THREE.BoxGeometry(3.8, 5.4, 3.8), stoneMat);
  kKeep.position.set(0, 3.0, -1.6);
  kKeep.castShadow = true; kKeep.receiveShadow = true;
  kourendArch.add(kKeep);
  const kRoof = new THREE.Mesh(new THREE.ConeGeometry(3.2, 2.8, 4), roofMat);
  kRoof.position.set(0, 7.0, -1.6);
  kRoof.rotation.y = Math.PI / 4;
  kourendArch.add(kRoof);
  // 4 Corner Turrets + 5 Great Kourend House Banners!
  const kHouseCols = [0x7c3aed, 0x22c55e, 0xf97316, 0x06b6d4];
  [[-2.5, -4.1], [2.5, -4.1], [-2.5, 0.9], [2.5, 0.9]].forEach(([tx, tz], i) => {
    const tur = new THREE.Mesh(new THREE.CylinderGeometry(0.88, 1.02, 6.6, 8), stoneMat);
    tur.position.set(tx, 3.3, tz);
    tur.castShadow = true;
    kourendArch.add(tur);
    const sp = new THREE.Mesh(new THREE.ConeGeometry(1.18, 2.2, 8), roofMat);
    sp.position.set(tx, 7.6, tz);
    kourendArch.add(sp);
    const hb = new THREE.Mesh(
      new THREE.BoxGeometry(0.75, 2.1, 0.1),
      flatMat(kHouseCols[i], { emissive: kHouseCols[i], emissiveIntensity: 0.25 })
    );
    hb.position.set(tx, 3.4, tz + (tz > -1.6 ? 1.05 : -1.05));
    kourendArch.add(hb);
  });
  // Shayzien Crimson Banner on the South Arch
  const shayBanner = new THREE.Mesh(new THREE.BoxGeometry(0.95, 2.1, 0.1), flatMat(0xdc2626, { emissive: 0x991b1b, emissiveIntensity: 0.25 }));
  shayBanner.position.set(0, 3.6, 0.36);
  kourendArch.add(shayBanner);
  // 4 Stone Causeway Bridges crossing the moat (N/S/E/W)
  for (const [bx, bz, bw, bd] of [[0, 2.3, 2.4, 3.2], [0, -5.5, 2.4, 3.2], [-3.9, -1.6, 3.2, 2.4], [3.9, -1.6, 3.2, 2.4]]) {
    const br = new THREE.Mesh(new THREE.BoxGeometry(bw, 0.32, bd), stoneMat);
    br.position.set(bx, 0.18, bz);
    br.castShadow = true; br.receiveShadow = true;
    kourendArch.add(br);
  }
  // Shayzien Red War Tent in SW quadrant
  const tent = new THREE.Mesh(new THREE.ConeGeometry(1.85, 2.6, 4), flatMat(0x991b1b));
  tent.position.set(-11.4, 1.3, 8.6);
  tent.rotation.y = Math.PI / 4;
  tent.castShadow = true;
  kourendArch.add(tent);
  biomeGroup.add(kourendArch);

  // C. PRIFDDINAS (Soaring Central Tower of Voices Crystal Spire + Giant Circular Crystal Lagoon + 6 Star Bridges!)
  const prifArch = new THREE.Group();
  prifArch.visible = false;
  const crystalMat = flatMat(0x67e8f9, {
    emissive: 0x06b6d4, emissiveIntensity: 0.65, transparent: true, opacity: 0.88, roughness: 0.12, metalness: 0.35,
  });
  // Giant Circular Turquoise Crystal Lagoon spanning the entire inner city
  const lagoonGeo = new THREE.RingGeometry(3.2, 10.2, 28);
  lagoonGeo.rotateX(-Math.PI / 2);
  const prifLagoon = new THREE.Mesh(lagoonGeo, cityWaterMat);
  prifLagoon.position.set(0, -0.18, 0);
  prifArch.add(prifLagoon);
  // Central White-Marble Hexagonal Island + Soaring Tower of Voices Spire
  const pIsland = new THREE.Mesh(new THREE.CylinderGeometry(3.5, 3.9, 0.55, 6), stoneMat);
  pIsland.position.set(0, 0.24, 0);
  pIsland.receiveShadow = true;
  prifArch.add(pIsland);
  const tovBase = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.85, 4.2, 6), stoneMat);
  tovBase.position.set(0, 2.4, 0);
  tovBase.castShadow = true;
  prifArch.add(tovBase);
  const tovSpire = new THREE.Mesh(new THREE.ConeGeometry(1.35, 6.2, 6), crystalMat);
  tovSpire.position.set(0, 7.6, 0);
  prifArch.add(tovSpire);
  const prifRing = new THREE.Mesh(new THREE.TorusGeometry(2.3, 0.11, 6, 18), crystalMat);
  prifRing.rotation.x = Math.PI / 2;
  prifRing.position.set(0, 5.4, 0);
  prifArch.add(prifRing);
  // 6 Radial White-Marble Star Bridges + 6 Outer Glowing Elven Crystal Pillars
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.28, 7.6), stoneMat);
    bridge.position.set(Math.cos(a) * 6.7, 0.16, Math.sin(a) * 6.7);
    bridge.rotation.y = -a + Math.PI / 2;
    bridge.receiveShadow = true;
    prifArch.add(bridge);
    const pillar = new THREE.Mesh(new THREE.OctahedronGeometry(0.65, 0), crystalMat);
    pillar.scale.set(0.75, 4.2, 0.75);
    pillar.position.set(Math.cos(a + Math.PI / 6) * 11.4, 2.4, Math.sin(a + Math.PI / 6) * 11.4);
    prifArch.add(pillar);
  }
  biomeGroup.add(prifArch);

  // D. MORYTANIA (NW Crag Gothic Vampire Cathedral + Sunken Green Swamp Basin + Elevated Wooden Boardwalks + Barrows Mounds!)
  const morytaniaArch = new THREE.Group();
  morytaniaArch.visible = false;
  // Sunken Murky Swamp Water covering West & South-West lowlands
  const swampGeo = new THREE.PlaneGeometry(18, 22, 12, 12);
  swampGeo.rotateX(-Math.PI / 2);
  const swampWater = new THREE.Mesh(swampGeo, cityWaterMat);
  swampWater.position.set(-7.2, -0.18, 4.8);
  morytaniaArch.add(swampWater);
  // Elevated Rickety Wooden Swamp Boardwalks on stilts crossing the bog!
  const makeBoardwalk = (x, z, w, d) => {
    const deck = new THREE.Mesh(new THREE.BoxGeometry(w, 0.16, d), timberMat);
    deck.position.set(x, 0.22, z);
    deck.castShadow = true; deck.receiveShadow = true;
    morytaniaArch.add(deck);
    for (const sx of [-w * 0.42, w * 0.42]) {
      for (const sz of [-d * 0.42, d * 0.42]) {
        const stilt = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.9, 5), darkStoneMat);
        stilt.position.set(x + sx, -0.1, z + sz);
        morytaniaArch.add(stilt);
      }
    }
  };
  makeBoardwalk(-3.2, 1.4, 9.6, 2.2);   // East-West main bog causeway
  makeBoardwalk(-1.2, 4.2, 2.4, 8.6);   // North-South boardwalk to Werewolf Arena
  makeBoardwalk(-6.8, -1.6, 2.4, 8.2);  // Boardwalk up to Cathedral
  // NW Crag Gothic Vampire Cathedral (Sanguinesti Keep)
  const mCath = new THREE.Group();
  mCath.position.set(-8.6, 0.4, -8.8);
  mCath.rotation.y = Math.PI / 4;
  const mNave = new THREE.Mesh(new THREE.BoxGeometry(6.2, 6.2, 4.4), stoneMat);
  mNave.position.y = 3.1; mNave.castShadow = true;
  mCath.add(mNave);
  const mRoof = new THREE.Mesh(new THREE.ConeGeometry(4.6, 3.8, 4), roofMat);
  mRoof.position.y = 8.0; mRoof.rotation.y = Math.PI / 4;
  mCath.add(mRoof);
  for (const sx of [-3.4, 3.4]) {
    const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 1.15, 7.4, 6), darkStoneMat);
    sp.position.set(sx, 3.7, 1.2); sp.castShadow = true;
    mCath.add(sp);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.95, 3.2, 6), roofMat);
    tip.position.set(sx, 8.9, 1.2);
    mCath.add(tip);
  }
  const bloodWin = new THREE.Mesh(
    new THREE.BoxGeometry(1.2, 2.8, 0.16),
    flatMat(0xef4444, { emissive: 0xdc2626, emissiveIntensity: 1.4 })
  );
  bloodWin.position.set(0, 3.6, 2.25);
  mCath.add(bloodWin);
  morytaniaArch.add(mCath);
  // SE Barrows Crypt Burial Mounds & Tilted Gravestones
  const graveMat = flatMat(0x3a3742, { roughness: 0.95 });
  for (const [mx, mz] of [[10.6, 4.2], [5.4, 9.4], [9.8, 9.6]]) {
    const mound = new THREE.Mesh(new THREE.SphereGeometry(2.0, 9, 6, 0, Math.PI * 2, 0, Math.PI / 2), flatMat(0x2b3626));
    mound.scale.set(1.1, 0.72, 1.1);
    mound.position.set(mx, 0, mz);
    mound.receiveShadow = true;
    morytaniaArch.add(mound);
  }
  for (const [gx, gz, ry] of [[3.8, 4.5, 0.3], [5.6, 7.6, -0.35], [10.4, 7.2, 0.25], [-4.8, 7.8, -0.4], [4.2, -5.8, 0.2]]) {
    const stone = new THREE.Mesh(new THREE.BoxGeometry(0.75, 1.25, 0.22), graveMat);
    stone.position.set(gx, 0.62, gz);
    stone.rotation.y = ry;
    stone.rotation.z = ry > 0 ? 0.09 : -0.08;
    stone.castShadow = true;
    morytaniaArch.add(stone);
  }
  biomeGroup.add(morytaniaArch);

  // Cache original tree foliage colors once so city tints can be cleanly restored
  const foliageMeshes = [];
  for (const t of animated.trees) {
    t.group.traverse((child) => {
      if (child.isMesh && child.material && child.material.color) {
        const hex = child.material.color.getHex();
        if (child.position.y > 1.35) {
          foliageMeshes.push({ mesh: child, baseHex: hex });
        }
      }
    });
  }

  function rebuildTerrainForCity(city) {
    const posAttr = terrainGeo.attributes.position;
    const colAttr = terrainGeo.attributes.color;
    const tmpCol = new THREE.Color();
    for (let i = 0; i < posAttr.count; i++) {
      const x = posAttr.getX(i);
      const z = posAttr.getZ(i);
      const dist = Math.hypot(x, z);
      let y = dist > 14.2 ? (dist - 14.2) * 0.18 + Math.sin(x * 0.4) * 0.25 : 0;
      let kind = ((Math.floor(x) + Math.floor(z)) & 1) ? 'grassA' : 'grassB';

      if (city.id === 'varrock') {
        const pondDist = Math.hypot(x - STATIONS.pond.x, z - STATIONS.pond.z);
        const inPlaza = Math.abs(x) < 4.8 && Math.abs(z - 1.4) < 4.5;
        const onAve =
          (Math.abs(x) < 1.85 && z > -12.5 && z < 11.5) ||
          (Math.abs(z - 1.5) < 1.55 && Math.abs(x) < 11.0) ||
          (Math.abs(z + 2.8) < 1.35 && Math.abs(x) < 8.5);
        if (pondDist < 3.4) { y -= (3.4 - pondDist) * 0.35; kind = 'pondBed'; }
        else if (inPlaza || onAve) { kind = ((Math.floor(x * 1.4) + Math.floor(z * 1.4)) & 1) ? 'plazaA' : 'plazaB'; }
      } else if (city.id === 'lumbridge') {
        // River Lum channel along East (x = 7.4) + West Castle Courtyard & Road to Bridge
        const riverDist = Math.abs(x - 7.4);
        const inCourtyard = x > -9.2 && x < 1.2 && Math.abs(z - 0.4) < 4.4;
        const onRoad = (Math.abs(z + 1.2) < 1.45 && x > -9.0 && x < 13.5) || (Math.abs(x + 2.0) < 1.3 && Math.abs(z) < 9.5);
        if (riverDist < 2.3) { y = -0.85 + (riverDist / 2.3) * 0.4; kind = 'pondBed'; }
        else if (inCourtyard || onRoad) { kind = ((Math.floor(x * 1.4) + Math.floor(z * 1.4)) & 1) ? 'plazaA' : 'plazaB'; }
      } else if (city.id === 'kourend') {
        // Central Castle Island + Square Moat Trench + 4 Radial Causeways
        const cheb = Math.max(Math.abs(x), Math.abs(z + 1.6));
        const onBridge = Math.abs(x) < 1.6 || Math.abs(z + 1.6) < 1.6;
        if (cheb > 3.6 && cheb < 6.4 && !onBridge) { y = -0.9; kind = 'pondBed'; }
        else if (cheb <= 3.8 || onBridge || (Math.abs(x) < 3.5 && z > 3.5 && z < 9.5)) {
          kind = ((Math.floor(x * 1.3) + Math.floor(z * 1.3)) & 1) ? 'plazaA' : 'plazaB';
        }
      } else if (city.id === 'prifddinas') {
        // Circular Crystal Lagoon + Central Island + 6 Star Walkways + Outer Clan Ring
        const ang = Math.atan2(z, x);
        const sector = Math.abs((((ang + Math.PI * 2 + Math.PI / 6) % (Math.PI / 3)) - Math.PI / 6));
        const onStarBridge = sector < 0.14 && dist < 11.2;
        if (dist > 3.4 && dist < 9.8 && !onStarBridge) { y = -0.85; kind = 'pondBed'; }
        else if (dist <= 3.6 || onStarBridge || (dist >= 9.6 && dist <= 12.2)) {
          kind = ((Math.floor(x * 1.3) + Math.floor(z * 1.3)) & 1) ? 'plazaA' : 'plazaB';
        }
      } else if (city.id === 'morytania') {
        // Elevated NW Crag + Sunken West/SW Swamp Bog + Winding Dark Dirt Paths
        const inCrag = x < -4.5 && z < -4.5;
        const inSwamp = x < 1.2 && z > -2.5 && x > -15.5 && z < 14.5;
        const onPath = Math.abs(x - 2.2) < 1.4 || Math.abs(z + 0.6) < 1.3;
        if (inCrag) { y += 0.55; kind = 'plazaB'; }
        else if (inSwamp) { y = -0.75; kind = 'pondBed'; }
        else if (onPath) { kind = ((Math.floor(x) + Math.floor(z)) & 1) ? 'plazaA' : 'plazaB'; }
      }

      posAttr.setY(i, y);
      tmpCol.setHex(city[kind] ?? city.grassA);
      colAttr.setXYZ(i, tmpCol.r, tmpCol.g, tmpCol.b);
    }
    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
    terrainGeo.computeVertexNormals();
  }

  let currentCity = OSRS_CITIES[0];
  function applyCity(cityId) {
    const city = OSRS_CITIES.find((c) => c.id === cityId) || OSRS_CITIES[0];
    currentCity = city;
    const layout = applyCityLayout(city.id);

    // 1. Reshape terrain heightmap & vertex colors uniquely for this city!
    rebuildTerrainForCity(city);

    // 2. Relocate all interactive stations, context desk, 4 hero cottages, and 4 woodcutting trees!
    bonfire.position.set(STATIONS.campfire.x, 0.02, STATIONS.campfire.z);
    smithy.position.set(STATIONS.anvil.x, 0.02, STATIONS.anvil.z);
    mine.position.set(STATIONS.mine.x, 0.02, STATIONS.mine.z);
    altar.position.set(STATIONS.altar.x, 0.06, STATIONS.altar.z);
    combat.position.set(STATIONS.combat.x, 0.02, STATIONS.combat.z);
    pond.position.set(STATIONS.pond.x, 0, STATIONS.pond.z);
    // In Lumbridge/Prifddinas/Morytania the river/lagoon/swamp already provides water, so keep dock clean
    pond.visible = city.id === 'varrock' || city.id === 'kourend';
    contextDesk.position.set(layout.contextDesk.x, 0, layout.contextDesk.z);

    cottageData.forEach((c, idx) => {
      const def = layout.cottages[idx % layout.cottages.length];
      if (def && c.group) {
        c.group.position.set(def.x, 0, def.z);
        c.group.rotation.y = def.ry;
      }
    });
    for (let i = 0; i < Math.min(4, animated.trees.length, layout.treeCenters.length); i++) {
      animated.trees[i].group.position.set(layout.treeCenters[i][0], 0, layout.treeCenters[i][1]);
    }

    // 3. Toggle each city's unique monumental architecture!
    const isVarrock = city.id === 'varrock';
    palace.visible = isVarrock;
    stall.visible = isVarrock;
    varrockPlanters.visible = isVarrock;
    lumbridgeArch.visible = city.id === 'lumbridge';
    kourendArch.visible = city.id === 'kourend';
    prifArch.visible = city.id === 'prifddinas';
    morytaniaArch.visible = city.id === 'morytania';

    // 4. Architecture materials, roofs, plaster, timber & banners
    stoneMat.color.setHex(city.stone);
    darkStoneMat.color.setHex(city.darkStone);
    roofMat.color.setHex(city.roof);
    plasterMat.color.setHex(city.plaster);
    timberMat.color.setHex(city.timber);
    castleBannerMat.color.setHex(city.banner);
    castleStripeMat.color.setHex(city.bannerStripe);
    keepFlagMat.color.setHex(city.keepFlag);

    // 5. Water shader uniforms
    for (const wm of animated.waterMats) {
      wm.uniforms.uDeep.value.setHex(city.waterDeep);
      wm.uniforms.uShallow.value.setHex(city.waterShallow);
      wm.uniforms.uFoam.value.setHex(city.waterFoam);
    }

    // 6. Central Bonfire magical fire colors
    if (emberBed.material?.color) emberBed.material.color.setHex(city.fireOuter);
    if (emberBed.material?.emissive) emberBed.material.emissive.setHex(city.fireOuter);
    if (animated.bonfireLight) animated.bonfireLight.color.setHex(city.fireLight);
    animated.bonfireFlames.forEach((bf, i) => {
      const colHex = i === 1 ? city.fireCore : i % 2 === 0 ? city.fireOuter : city.fireMid;
      if (bf.mesh.material?.color) bf.mesh.material.color.setHex(colHex);
      if (bf.mesh.material?.emissive) bf.mesh.material.emissive.setHex(colHex);
    });
    animated.bonfireEmbers.forEach((be, i) => {
      const colHex = i % 3 === 0 ? city.fireCore : city.fireOuter;
      if (be.mesh.material?.color) be.mesh.material.color.setHex(colHex);
      if (be.mesh.material?.emissive) be.mesh.material.emissive.setHex(colHex);
    });

    // 7. Altar arcane crystal & beam accent
    if (animated.altarCrystal) {
      if (animated.altarCrystal.material?.color) animated.altarCrystal.material.color.setHex(city.altar);
      if (animated.altarCrystal.material?.emissive) animated.altarCrystal.material.emissive.setHex(city.altar);
    }
    if (animated.altarBeam?.material?.color) animated.altarBeam.material.color.setHex(city.altar);
    if (animated.altarBeam?.material?.emissive) animated.altarBeam.material.emissive.setHex(city.altar);
    if (animated.altarLight) animated.altarLight.color.setHex(city.altar);

    // 8. Tree foliage tint (or restore authentic 6-species Varrock palette)
    const tmpCol = new THREE.Color();
    const tint = city.foliageTint ? new THREE.Color(city.foliageTint) : null;
    for (const f of foliageMeshes) {
      tmpCol.setHex(f.baseHex);
      if (tint) tmpCol.lerp(tint, 0.58);
      f.mesh.material.color.copy(tmpCol);
    }

    return city;
  }

  const contextAnchorVec = new THREE.Vector3();

  return {
    group: biomeGroup,
    setCity(cityId) {
      return applyCity(cityId);
    },
    getCity() {
      return currentCity;
    },
    setWeather(mode) {
      applyWeather(mode);
    },
    setSnow(enabled) {
      applyWeather(enabled ? 'snow' : 'clear');
    },
    setQuality(mode) {
      qualityMode = mode === 'fast' ? 'fast' : 'hd';
      const fast = qualityMode === 'fast';
      if (animated.bonfireLight) animated.bonfireLight.visible = !fast;
      if (animated.altarLight) animated.altarLight.visible = !fast;
      animated.fireflies.forEach((ff, idx) => {
        ff.mesh.visible = !fast || idx < 6;
      });
      animated.clouds.forEach((c, idx) => {
        c.group.visible = !fast || idx < 3;
      });
      animated.bonfireEmbers.forEach((be, idx) => {
        be.mesh.visible = !fast || idx % 2 === 0;
      });
      animated.bonfireSmoke.forEach((bs, idx) => {
        bs.mesh.visible = !fast || idx < 2;
      });
    },
    setContextPct(pct) {
      contextPctVal = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
      visibleLayerCount = Math.max(1, Math.min(MAX_STACK_LAYERS, Math.ceil((contextPctVal / 100) * MAX_STACK_LAYERS)));
      for (let i = 0; i < MAX_STACK_LAYERS; i++) {
        stackLayers[i].visible = i < visibleLayerCount;
      }
      const overflowCount = contextPctVal >= 72 ? Math.min(overflowPapers.length, Math.ceil(((contextPctVal - 68) / 32) * overflowPapers.length)) : 0;
      for (let i = 0; i < overflowPapers.length; i++) {
        overflowPapers[i].visible = i < overflowCount;
      }
      contextGlowSprite.position.y = 1.05 + visibleLayerCount * 0.095;
      if (contextPctVal >= 80) {
        contextGlowSprite.visible = true;
        contextGlowSprite.material.color.setHex(0xef4444);
      } else if (contextPctVal >= 60) {
        contextGlowSprite.visible = true;
        contextGlowSprite.material.color.setHex(0xf59e0b);
      } else {
        contextGlowSprite.visible = false;
      }
    },
    getContextAnchor() {
      return contextAnchorVec.set(contextDesk.position.x, 1.15 + visibleLayerCount * 0.095, contextDesk.position.z);
    },
    setBossState(active, failing = false, triggerLoot = false, bossId = null, spot = null) {
      bossActive = active;
      bossFailing = failing;
      if (bossId && bossModels[bossId]) activeBossId = bossId;
      for (const [id, grp] of Object.entries(bossModels)) {
        grp.visible = id === activeBossId;
      }
      const bx = spot ? spot.x : STATIONS.combat.x;
      const bz = spot ? spot.z : STATIONS.combat.z;
      bossArenaRoot.position.set(bx, 0.08, bz);
      bossArenaRoot.visible = active;
      // Only hide the SE Guard Dummy when a boss spawns directly on the SE Guard Arena!
      const onArena = !spot || spot.id === 'arena';
      dummyGroup.visible = !(active && onArena);
      if (triggerLoot) {
        lootRoot.position.set(bx, 0.04, bz);
        lootBeamTimer = 3.2;
        lootBeam.visible = true;
        lootChest.visible = true;
      }
    },
    setSleepingCottages(slotSet) {
      cottageData.forEach((c, idx) => {
        c.sleeping = slotSet.has(idx);
        c.winMat.emissiveIntensity = c.sleeping ? Math.max(1.85, baseWinGlow + 0.95) : baseWinGlow;
        for (const p of c.smokePuffs) p.mesh.visible = c.sleeping;
      });
    },
    setAtmosphere(mode) {
      lightBoost = mode === 'dusk' ? 1.85 : mode === 'golden' ? 1.25 : 0.75;
      baseWinGlow = mode === 'dusk' ? 1.7 : mode === 'golden' ? 0.9 : 0.25;
      for (const wm of glowingWindows) wm.emissiveIntensity = baseWinGlow;
      cottageData.forEach((c) => {
        if (c.sleeping) c.winMat.emissiveIntensity = Math.max(1.85, baseWinGlow + 0.95);
      });
      for (const gs of animated.glowSprites) gs.material.opacity = mode === 'dusk' ? 1.0 : mode === 'golden' ? 0.72 : 0.32;
      if (mode === 'dusk') {
        skyDome.mat.uniforms.uZenith.value.setHex(0x0c1428);
        skyDome.mat.uniforms.uHorizon.value.setHex(0x293556);
        skyDome.mat.uniforms.uSunDir.value.set(-0.6, 0.25, -0.5).normalize();
        skyDome.mat.uniforms.uSunCol.value.setHex(0xff9966);
        skyDome.mat.uniforms.uStars.value = 1.0;
      } else if (mode === 'noon') {
        skyDome.mat.uniforms.uZenith.value.setHex(0x3a82c8);
        skyDome.mat.uniforms.uHorizon.value.setHex(0xb8dcf2);
        skyDome.mat.uniforms.uSunDir.value.set(0.35, 0.85, 0.35).normalize();
        skyDome.mat.uniforms.uSunCol.value.setHex(0xfff9e6);
        skyDome.mat.uniforms.uStars.value = 0.0;
      } else {
        skyDome.mat.uniforms.uZenith.value.setHex(0x3a6fa8);
        skyDome.mat.uniforms.uHorizon.value.setHex(0xf2c28d);
        skyDome.mat.uniforms.uSunDir.value.set(0.62, 0.45, 0.52).normalize();
        skyDome.mat.uniforms.uSunCol.value.setHex(0xffe6b3);
        skyDome.mat.uniforms.uStars.value = 0.0;
      }
    },
    triggerDummyHit() {
      animated.dummyWobble = 1.0;
    },
    update(time, dt) {
      const flicker = Math.sin(time * 13) * 0.18 + Math.cos(time * 21) * 0.12;
      if (animated.bonfireLight && animated.bonfireLight.visible) {
        animated.bonfireLight.intensity = (4.2 + flicker * 1.8) * lightBoost;
      }
      // Context Scroll Stack: sways precariously & glows crimson/amber as context fills up!
      if (contextPctVal >= 80) {
        stackTower.rotation.z = Math.sin(time * 3.4) * 0.068 + Math.cos(time * 7.2) * 0.014;
        stackTower.rotation.x = Math.cos(time * 2.8) * 0.042;
        const pulse = 2.1 + Math.sin(time * 6.5) * 0.55;
        contextGlowSprite.scale.set(pulse, pulse, 1);
      } else if (contextPctVal >= 60) {
        stackTower.rotation.z = Math.sin(time * 2.0) * 0.028;
        stackTower.rotation.x = Math.cos(time * 1.7) * 0.016;
        const pulse = 1.65 + Math.sin(time * 3.2) * 0.25;
        contextGlowSprite.scale.set(pulse, pulse, 1);
      } else {
        stackTower.rotation.z *= 0.9;
        stackTower.rotation.x *= 0.9;
      }

      animated.flames.forEach((fl, i) => {
        const f2 = Math.sin(time * 15 + i * 2.1) * 0.14;
        fl.scale.set(1 + f2, 1 + Math.abs(f2) * 1.6, 1 - f2);
      });

      for (const b of animated.banners) {
        b.mesh.rotation.x = Math.sin(time * 2.4 + b.phase) * 0.08;
      }

      // Roaring bonfire flames, rising embers & gentle smoke
      for (const bf of animated.bonfireFlames) {
        const wave = Math.sin(time * bf.spd + bf.ph);
        const wave2 = Math.cos(time * (bf.spd * 0.7) + bf.ph * 1.7);
        bf.mesh.scale.set(0.88 + wave * 0.18, 0.86 + Math.abs(wave) * 0.38, 0.88 - wave * 0.14);
        bf.mesh.position.set(bf.baseX + wave2 * 0.08, bf.baseY + Math.abs(wave) * 0.14, bf.baseZ + wave * 0.07);
        bf.mesh.rotation.y = time * 1.6 + bf.ph;
      }
      for (const be of animated.bonfireEmbers) {
        if (!be.mesh.visible) continue;
        const cyc = (time * be.speed + be.phase) % 1;
        const spiral = be.angle + time * 1.15 + cyc * 2.2;
        const r = be.radius * (0.65 + cyc * 0.9);
        be.mesh.position.set(Math.cos(spiral) * r, 0.85 + cyc * 3.85, Math.sin(spiral) * r);
        be.mesh.scale.setScalar(Math.max(0.15, (1 - cyc) * 1.25));
      }
      for (const bs of animated.bonfireSmoke) {
        if (!bs.mesh.visible) continue;
        const cyc = (time * 0.34 + bs.offset) % 1;
        bs.mesh.position.set(
          Math.sin(time * 1.1 + bs.offset * 6) * 0.35 + cyc * 0.45,
          2.6 + cyc * 3.1,
          Math.cos(time * 0.9 + bs.offset * 5) * 0.28
        );
        bs.mesh.scale.setScalar(0.55 + cyc * 1.55);
        bs.mesh.material.opacity = (1 - cyc) * 0.28;
      }

      for (const sp of animated.smokePuffs) {
        const cycle = (time * 0.38 + sp.offset) % 1;
        sp.mesh.position.y = 4.9 + cycle * 2.9;
        sp.mesh.position.x = -1.35 + Math.sin(time * 1.2 + sp.offset * 6) * 0.25 + cycle * 0.55;
        sp.mesh.scale.setScalar(0.65 + cycle * 1.5);
        sp.mesh.material.opacity = (1 - cycle) * 0.4;
      }

      // Cozy rising chimney smoke on any cottage where a hero is sleeping indoors!
      for (const c of cottageData) {
        if (!c.sleeping) continue;
        for (const p of c.smokePuffs) {
          const cyc = (time * 0.32 + p.offset) % 1;
          p.mesh.position.set(
            1.45 + Math.sin(time * 1.3 + p.offset * 6) * 0.24 + cyc * 0.35,
            6.3 + cyc * 2.6,
            -0.7 + Math.cos(time * 1.0 + p.offset * 5) * 0.18
          );
          p.mesh.scale.setScalar(0.65 + cyc * 1.45);
          p.mesh.material.opacity = (1 - cyc) * 0.38;
        }
      }

      animated.altarCrystal.rotation.y = time * 1.0;
      animated.altarCrystal.position.y = 3.25 + Math.sin(time * 2.4) * 0.18;
      animated.altarRing.rotation.y = -time * 1.25;
      if (prifArch.visible) {
        prifRing.rotation.z = time * 0.7;
        prifRing.position.y = 5.4 + Math.sin(time * 2.1) * 0.22;
      }
      animated.altarBeam.material.opacity = (0.15 + Math.sin(time * 2.8) * 0.06) * Math.min(1.5, lightBoost);
      if (animated.altarLight && animated.altarLight.visible) {
        animated.altarLight.intensity = (2.8 + Math.sin(time * 3.1) * 0.55) * lightBoost;
      }

      for (const wm of animated.waterMats) wm.uniforms.uTime.value = time;
      animated.bobber.position.y = -0.16 + Math.sin(time * 3.2) * 0.04;

      if (animated.dummyWobble > 0.001) {
        animated.dummyWobble = Math.max(0, animated.dummyWobble - dt * 2.4);
        animated.dummyGroup.rotation.z = Math.sin(time * 28) * 0.3 * animated.dummyWobble;
        animated.dummyGroup.rotation.x = Math.cos(time * 22) * 0.18 * animated.dummyWobble;
      } else {
        animated.dummyGroup.rotation.set(0, 0, 0);
      }

      // Active Varrock Boss animations (unique motion per boss + hit recoil!)
      if (bossActive) {
        const hover = activeBossId === 'elvarg' ? 0.25 + Math.sin(time * 3.8) * 0.2 : activeBossId === 'dark-wizard' ? 0.12 + Math.sin(time * 3.2) * 0.14 : Math.abs(Math.sin(time * 2.2)) * 0.06;
        bossArenaRoot.position.y = 0.08 + hover;
        bossArenaRoot.rotation.y = Math.sin(time * 1.4) * 0.28;
        bossArenaRoot.rotation.z = Math.sin(time * 26) * 0.2 * animated.dummyWobble;

        if (activeBossId === 'dark-wizard') {
          bossOrb.rotation.y = time * 3.0;
          bossOrb.scale.setScalar(bossFailing ? 1.28 + Math.sin(time * 12) * 0.25 : 1.0);
        } else if (activeBossId === 'bryophyta') {
          bryoClub.rotation.x = Math.sin(time * 3.2) * 0.35;
          for (const sp of bryoSpores) {
            const a = sp.angle + time * 1.8;
            sp.mesh.position.set(Math.cos(a) * 1.25, 1.8 + Math.sin(time * 3.5 + sp.angle) * 0.35, Math.sin(a) * 1.25);
          }
        } else if (activeBossId === 'obor') {
          oborClub.rotation.x = Math.sin(time * 2.8) * 0.45 - 0.15;
        } else if (activeBossId === 'elvarg') {
          const flap = Math.sin(time * 6.8) * 0.55;
          elvargLeftWing.rotation.z = flap;
          elvargRightWing.rotation.z = -flap;
          dragFire.scale.setScalar(bossFailing ? 1.45 + Math.sin(time * 14) * 0.35 : 0.85 + Math.sin(time * 7) * 0.2);
        }
      }
      if (lootBeamTimer > 0) {
        lootBeamTimer = Math.max(0, lootBeamTimer - dt);
        lootBeam.rotation.y = time * 1.5;
        lootBeam.material.opacity = Math.min(0.45, lootBeamTimer * 0.25);
        lootChest.rotation.y = time * 1.8;
        if (lootBeamTimer <= 0) {
          lootBeam.visible = false;
          lootChest.visible = false;
        }
      }

      for (const t of animated.trees) t.group.rotation.z = Math.sin(time * 0.9 + t.phase) * 0.022;
      for (const sp of magicSparkles) {
        const a = sp.angle + time * 1.1;
        sp.mesh.position.set(
          Math.cos(a) * sp.radius,
          sp.baseY + Math.sin(time * 2.4 + sp.idx) * 0.65,
          Math.sin(a) * sp.radius
        );
        sp.mesh.rotation.y = time * 2.5;
      }
      for (const ff of animated.fireflies) {
        if (!ff.mesh.visible) continue;
        ff.mesh.position.x = ff.base.x + Math.sin(time * ff.speed + ff.phase) * 0.7;
        ff.mesh.position.y = ff.base.y + Math.cos(time * ff.speed * 1.4 + ff.phase) * 0.35;
        ff.mesh.position.z = ff.base.z + Math.cos(time * ff.speed + ff.phase) * 0.7;
        ff.mesh.scale.setScalar((0.65 + Math.sin(time * 5 + ff.phase) * 0.35) * Math.min(1.5, lightBoost));
      }
      for (const c of animated.clouds) {
        if (!c.group.visible) continue;
        c.group.position.x += dt * c.speed;
        if (c.group.position.x > 26) c.group.position.x = -26;
      }
      if (weatherMode === 'snow') {
        const arr = snowGeo.attributes.position.array;
        for (let i = 0; i < SNOW_COUNT; i++) {
          arr[i * 3] += Math.sin(time * 0.9 + i) * dt * 0.45;
          arr[i * 3 + 1] -= dt * (1.8 + (i % 5) * 0.25);
          if (arr[i * 3 + 1] < 0.05) {
            arr[i * 3 + 1] = 15.5;
            arr[i * 3] = (Math.random() - 0.5) * 34;
          }
        }
        snowGeo.attributes.position.needsUpdate = true;
      } else if (weatherMode === 'rain') {
        const arr = rainGeo.attributes.position.array;
        for (let i = 0; i < RAIN_COUNT; i++) {
          const drop = dt * (14.5 + (i % 4) * 1.8);
          arr[i * 6] -= drop * 0.16;
          arr[i * 6 + 1] -= drop;
          arr[i * 6 + 3] = arr[i * 6] - 0.14;
          arr[i * 6 + 4] = arr[i * 6 + 1] - 0.72;
          if (arr[i * 6 + 1] < 0.2) {
            const rx = (Math.random() - 0.5) * 34;
            const ry = 15.5 + Math.random() * 2;
            const rz = (Math.random() - 0.5) * 32;
            arr[i * 6] = rx;
            arr[i * 6 + 1] = ry;
            arr[i * 6 + 2] = rz;
            arr[i * 6 + 3] = rx - 0.14;
            arr[i * 6 + 4] = ry - 0.72;
            arr[i * 6 + 5] = rz;
          }
        }
        rainGeo.attributes.position.needsUpdate = true;
      }
    },
  };
}
