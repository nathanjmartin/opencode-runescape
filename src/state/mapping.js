/**
 * Maps sanitized OpenCode tool/session events to Varrock Square stations,
 * animations, skill XP drops, and overhead chat flavor text.
 */

export const STATIONS = {
  anvil: {
    id: 'anvil',
    name: "Horvik's Smithy & Anvil",
    skill: 'Smithing',
    color: '#f97316',
    x: -6.8,
    z: -2.6,
    standOffsets: [
      { x: 1.55, z: 1.25 },
      { x: 1.85, z: -0.4 },
      { x: 0.4, z: 1.85 },
    ],
    examine: "Horvik's Varrock anvil — hammers out clean patches and refactors.",
  },
  mine: {
    id: 'mine',
    name: 'Varrock East Mine',
    skill: 'Mining',
    color: '#38bdf8',
    x: 7.0,
    z: -3.0,
    standOffsets: [
      { x: -1.7, z: 0.8 },
      { x: -1.3, z: -1.1 },
      { x: 0.5, z: 1.7 },
    ],
    examine: 'Rich veins of source code in the Varrock East quarry.',
  },
  altar: {
    id: 'altar',
    name: "Aubury's Rune Circle",
    skill: 'Runecrafting',
    color: '#a855f7',
    x: 0,
    z: -6.8,
    standOffsets: [
      { x: -1.65, z: 1.85 },
      { x: 0, z: 2.15 },
      { x: 1.65, z: 1.85 },
    ],
    examine: "Aubury's arcane obelisk in Varrock — pure local-LLM inference.",
  },
  combat: {
    id: 'combat',
    name: 'Varrock Guard Dummies',
    skill: 'Defence',
    color: '#ef4444',
    x: 6.6,
    z: 4.5,
    standOffsets: [
      { x: -1.6, z: -0.6 },
      { x: -1.5, z: 0.9 },
      { x: 0.2, z: -1.65 },
    ],
    examine: 'Varrock training dummies taking hits from bash scripts and test suites.',
  },
  pond: {
    id: 'pond',
    name: 'Varrock Canal Dock',
    skill: 'Fishing',
    color: '#22c55e',
    x: -6.8,
    z: 4.8,
    standOffsets: [
      { x: 2.2, z: -0.5 },
      { x: 2.0, z: 0.8 },
      { x: 0.6, z: -2.0 },
    ],
    examine: 'Quiet stone-walled Varrock canal where idle agents cast a line.',
  },
  woodcut: {
    id: 'woodcut',
    name: 'Varrock Trees (Woodcutting)',
    skill: 'Woodcutting',
    color: '#84cc16',
    x: -9.8,
    z: -7.8,
    standOffsets: [
      { x: 1.4, z: 1.1 },
      { x: 19.6, z: 0.9 },
      { x: 1.5, z: 15.8 },
      { x: 19.8, z: 16.2 },
    ],
    examine: 'Oak, Willow, Maple, Yew, Magic, and Redwood trees — peak AFK Woodcutting.',
  },
  home: {
    id: 'home',
    name: 'Varrock Hero Cottages',
    skill: 'Construction',
    color: '#f59e0b',
    x: 0,
    z: 0,
    // Exact front-door entry points for each hero's individual cottage (slots 0..3)
    standOffsets: [
      { x: -10.8, z: -2.5 }, // Cottage 1 (Developer - West North, orange sign)
      { x: 10.8, z: -2.5 },  // Cottage 2 (Tester - East North, green sign)
      { x: 10.8, z: 4.5 },   // Cottage 3 (Reviewer - East South, cyan sign)
      { x: -10.8, z: 9.2 },  // Cottage 4 (Designer - SW Cottage, purple sign)
    ],
    examine: 'Cozy Varrock cottages where idle agents head home to sleep between prompts.',
  },
  campfire: {
    id: 'campfire',
    name: 'Varrock Square Bonfire',
    skill: 'Firemaking',
    color: '#f97316',
    x: 0,
    z: 1.6,
    standOffsets: [
      { x: -2.25, z: 1.25 },
      { x: 2.25, z: 1.25 },
      { x: 0, z: 2.55 },
      { x: -2.1, z: -1.15 },
      { x: 2.1, z: -1.15 },
    ],
    examine: 'A roaring Varrock Square Bonfire — warm light, crackling logs, and peak Firemaking vibes.',
  },
};

export const BOSS_CATALOG = [
  {
    id: 'dark-wizard',
    name: 'Dark Wizard Bug',
    level: 72,
    color: '#c026d3',
    sparkHex: 0xc026d3,
    anchorY: 3.15,
    loot: 'Rune Scimitar & Clean Diff',
  },
  {
    id: 'bryophyta',
    name: 'Bryophyta the Flaky Test',
    level: 128,
    color: '#22c55e',
    sparkHex: 0x4ade80,
    anchorY: 3.45,
    loot: "Bryophyta's Essence (Zero Flakes)",
  },
  {
    id: 'obor',
    name: 'Obor the Segfault Giant',
    level: 106,
    color: '#f59e0b',
    sparkHex: 0xf59e0b,
    anchorY: 3.55,
    loot: 'Hill Giant Club (Memory Safe)',
  },
  {
    id: 'elvarg',
    name: 'Elvarg the Prod Dragon',
    level: 83,
    color: '#f97316',
    sparkHex: 0xff6200,
    anchorY: 3.5,
    loot: 'Anti-Dragon Shield (Prod Green)',
  },
];

export const BOSS_SPAWN_SPOTS = [
  {
    id: 'arena',
    name: 'SE Guard Arena',
    x: 6.6,
    z: 4.5,
    standOffsets: [
      { x: -1.7, z: -0.6 },
      { x: -1.6, z: 0.9 },
      { x: 0.2, z: -1.75 },
    ],
  },
  {
    id: 'palace',
    name: 'Palace Courtyard',
    x: 0.0,
    z: -3.2,
    standOffsets: [
      { x: -1.75, z: 1.35 },
      { x: 1.75, z: 1.35 },
      { x: 0.0, z: 2.05 },
    ],
  },
  {
    id: 'south',
    name: 'South Varrock Gate',
    x: 2.2,
    z: 7.5,
    standOffsets: [
      { x: -1.7, z: -0.95 },
      { x: 1.7, z: -0.95 },
      { x: 0.0, z: -1.9 },
    ],
  },
  {
    id: 'west',
    name: 'West Smithy Courtyard',
    x: -5.8,
    z: 1.1,
    standOffsets: [
      { x: 1.75, z: 0.45 },
      { x: 1.65, z: -0.95 },
      { x: 0.1, z: 1.85 },
    ],
  },
];

export const OSRS_CITIES = [
  {
    id: 'varrock',
    name: 'Varrock Square',
    shortName: 'Varrock',
    subtitle: 'Grand Kingdom Capital',
    grassA: 0x4f7f30,
    grassB: 0x457128,
    plazaA: 0x8d8980,
    plazaB: 0x7e7a71,
    trim: 0x9a958b,
    pondBed: 0x6d685e,
    stone: 0x9b968c,
    darkStone: 0x6c6860,
    roof: 0xb8553a,
    plaster: 0xffffff,
    timber: 0x6b4527,
    banner: 0x1d4ed8,
    bannerStripe: 0xfacc15,
    keepFlag: 0xdc2626,
    waterDeep: 0x14537c,
    waterShallow: 0x3caad0,
    waterFoam: 0xe0f7ff,
    fireOuter: 0xff6200,
    fireMid: 0xf59e0b,
    fireCore: 0xfef08a,
    fireLight: 0xff7718,
    altar: 0xa855f7,
    foliageTint: null,
    skyTint: null,
    fogTint: null,
    miniGrass: '#335c24',
    miniPlaza: '#8b877d',
    miniWater: '#25709b',
  },
  {
    id: 'lumbridge',
    name: 'Lumbridge Castle',
    shortName: 'Lumbridge',
    subtitle: 'River Lum Courtyard',
    grassA: 0x5c9b34,
    grassB: 0x4f8a2b,
    plazaA: 0xc2b8a3,
    plazaB: 0xb3a892,
    trim: 0xd2c8b4,
    pondBed: 0x7c745c,
    stone: 0xd5ccb8,
    darkStone: 0x9c9381,
    roof: 0x3b5c7e,
    plaster: 0xfff8e7,
    timber: 0x784f2c,
    banner: 0xb91c1c,
    bannerStripe: 0xfacc15,
    keepFlag: 0xeab308,
    waterDeep: 0x0e7490,
    waterShallow: 0x38bdf8,
    waterFoam: 0xf0f9ff,
    fireOuter: 0xf97316,
    fireMid: 0xfbbf24,
    fireCore: 0xfef9c3,
    fireLight: 0xff942e,
    altar: 0x38bdf8,
    foliageTint: 0x66b032,
    skyTint: 0x8cc7eb,
    fogTint: 0xc9e2d8,
    miniGrass: '#3e7c26',
    miniPlaza: '#bfb59e',
    miniWater: '#2898c8',
  },
  {
    id: 'kourend',
    name: 'Kourend Castle',
    shortName: 'Kourend',
    subtitle: 'Great Kourend · Zeah',
    grassA: 0x355845,
    grassB: 0x2c4b3b,
    plazaA: 0x616c7d,
    plazaB: 0x525d6e,
    trim: 0x7a8699,
    pondBed: 0x3f4959,
    stone: 0x6d788a,
    darkStone: 0x444e5e,
    roof: 0x2a3b66,
    plaster: 0xd9e1ec,
    timber: 0x423848,
    banner: 0x6d28d9,
    bannerStripe: 0x38bdf8,
    keepFlag: 0x7c3aed,
    waterDeep: 0x1e3a8a,
    waterShallow: 0x3b82f6,
    waterFoam: 0xc7d2fe,
    fireOuter: 0x7c3aed,
    fireMid: 0xa855f7,
    fireCore: 0xe9d5ff,
    fireLight: 0xa855f7,
    altar: 0x6366f1,
    foliageTint: 0x2e6456,
    skyTint: 0x506694,
    fogTint: 0x6c7ea8,
    miniGrass: '#284a3c',
    miniPlaza: '#5b6678',
    miniWater: '#254ea8',
  },
  {
    id: 'prifddinas',
    name: 'Prifddinas',
    shortName: 'Prifddinas',
    subtitle: 'Elven Crystal City',
    grassA: 0x479e7c,
    grassB: 0x3b8c6d,
    plazaA: 0xe2ecec,
    plazaB: 0xcfdede,
    trim: 0x99e6e6,
    pondBed: 0x7fb5b5,
    stone: 0xeaf2f2,
    darkStone: 0xa8c6cc,
    roof: 0x14b8a6,
    plaster: 0xf4fbfb,
    timber: 0x8eaeb3,
    banner: 0x06b6d4,
    bannerStripe: 0xfde047,
    keepFlag: 0x2dd4bf,
    waterDeep: 0x0891b2,
    waterShallow: 0x67e8f9,
    waterFoam: 0xecfeff,
    fireOuter: 0x06b6d4,
    fireMid: 0x22d3ee,
    fireCore: 0xe0f2fe,
    fireLight: 0x22d3ee,
    altar: 0x2dd4bf,
    foliageTint: 0x74d4c0,
    skyTint: 0x8ad6e8,
    fogTint: 0xbceef0,
    miniGrass: '#388568',
    miniPlaza: '#d8e6e6',
    miniWater: '#22c6dc',
  },
  {
    id: 'morytania',
    name: 'Morytania',
    shortName: 'Morytania',
    subtitle: 'Darkmeyer & Canifis',
    grassA: 0x343f2d,
    grassB: 0x293323,
    plazaA: 0x45434c,
    plazaB: 0x38363e,
    trim: 0x5c4f58,
    pondBed: 0x252e27,
    stone: 0x4d4a54,
    darkStone: 0x2e2b33,
    roof: 0x7f1d1d,
    plaster: 0x9e958e,
    timber: 0x332420,
    banner: 0x991b1b,
    bannerStripe: 0x18181b,
    keepFlag: 0xdc2626,
    waterDeep: 0x133329,
    waterShallow: 0x2d6a4f,
    waterFoam: 0x86efac,
    fireOuter: 0x16a34a,
    fireMid: 0x4ade80,
    fireCore: 0xdcfce7,
    fireLight: 0x22c55e,
    altar: 0xef4444,
    foliageTint: 0x6b2832,
    skyTint: 0x2a243b,
    fogTint: 0x3b2f4a,
    miniGrass: '#283324',
    miniPlaza: '#403e47',
    miniWater: '#1e523d',
  },
];

export function mapToolToActivity(toolName = '', status = 'busy') {
  const tool = String(toolName || '').toLowerCase();

  if (status === 'permission' || tool.includes('ask_question')) {
    return {
      station: 'campfire',
      anim: 'permission',
      skill: 'Prayer',
      xp: 0,
      label: 'Awaiting Approval',
      chat: 'Awaiting your approval!',
    };
  }

  if (status === 'idle') {
    const roll = Math.random();
    if (roll < 0.36) {
      return {
        station: 'woodcut',
        anim: 'chop',
        skill: 'Woodcutting',
        xp: 0,
        label: 'Chopping Wood (Idle)',
        chat: 'AFK Woodcutting...',
      };
    }
    if (roll < 0.68) {
      return {
        station: 'pond',
        anim: 'fish',
        skill: 'Fishing',
        xp: 0,
        label: 'Fishing at Canal (Idle)',
        chat: 'AFK Fishing...',
      };
    }
    return {
      station: 'home',
      anim: 'sleep',
      skill: 'Construction',
      xp: 0,
      label: 'Sleeping at Home',
      chat: 'Heading home to nap...',
    };
  }

  if (status === 'thinking' || !tool) {
    return {
      station: 'altar',
      anim: 'cast',
      skill: 'Runecrafting',
      xp: 35,
      label: "Aubury's Rune Circle",
      chat: 'Channeling model...',
    };
  }

  if (
    tool.includes('edit') ||
    tool.includes('write') ||
    tool.includes('replace') ||
    tool.includes('patch') ||
    tool.includes('create') ||
    tool.includes('format')
  ) {
    return {
      station: 'anvil',
      anim: 'smith',
      skill: 'Smithing',
      xp: 48,
      label: `Smithing (${toolName})`,
      chat: `Forging via ${toolName}!`,
    };
  }

  if (
    tool.includes('bash') ||
    tool.includes('shell') ||
    tool.includes('exec') ||
    tool.includes('command') ||
    tool.includes('test') ||
    tool.includes('run')
  ) {
    return {
      station: 'combat',
      anim: 'attack',
      skill: 'Defence',
      xp: 56,
      label: `Sparring (${toolName})`,
      chat: `Running ${toolName}!`,
    };
  }

  if (
    tool.includes('read') ||
    tool.includes('view') ||
    tool.includes('grep') ||
    tool.includes('glob') ||
    tool.includes('search') ||
    tool.includes('browse') ||
    tool.includes('list') ||
    tool.includes('find')
  ) {
    return {
      station: 'mine',
      anim: 'mine',
      skill: 'Mining',
      xp: 28,
      label: `Mining (${toolName})`,
      chat: `Scanning via ${toolName}...`,
    };
  }

  if (tool.includes('subagent') || tool.includes('swarm') || tool.includes('task')) {
    return {
      station: 'altar',
      anim: 'cast',
      skill: 'Magic',
      xp: 42,
      label: 'Summoning Subagent',
      chat: 'Summoning Varrock ally!',
    };
  }

  return {
    station: 'altar',
    anim: 'cast',
    skill: 'Runecrafting',
    xp: 30,
    label: `Casting (${toolName})`,
    chat: `Using ${toolName}...`,
  };
}

export function inferArchetype(agent) {
  const id = String(agent.id || '').toLowerCase();
  if (id === 'antigravity' || id === 'agy') {
    return 'wizard';
  }
  if (id.startsWith('agy-sub-')) {
    const hex = parseInt(id.slice(8, 12), 16) || 0;
    return ['ranger', 'knight', 'smith', 'wizard'][hex % 4];
  }
  const hay = `${id} ${agent.name || ''} ${agent.description || ''}`.toLowerCase();
  if (hay.includes('sec') || hay.includes('audit') || hay.includes('review') || hay.includes('vuln')) {
    return 'knight';
  }
  if (hay.includes('design') || hay.includes('plan') || hay.includes('arch') || hay.includes('model') || hay.includes('threat')) {
    return 'wizard';
  }
  if (hay.includes('test') || hay.includes('qa') || hay.includes('explore') || hay.includes('recon') || hay.includes('search')) {
    return 'ranger';
  }
  return 'smith';
}

export function getExamineLine(agent) {
  const archetype = inferArchetype(agent);
  if (agent.description) {
    return `${agent.name} (lvl-${agent.level || 1}): ${agent.description}`;
  }
  const defaults = {
    knight: 'Sworn defender of Varrock. Never trusts unsanitized input.',
    wizard: "Drafts architecture blueprints at Aubury's Rune Circle.",
    ranger: 'Stress-tests every edge case on the Varrock Guard Dummies.',
    smith: "Hammers clean patches at Horvik's Varrock anvil.",
  };
  return `${agent.name} (lvl-${agent.level || 1}): ${defaults[archetype]}`;
}
