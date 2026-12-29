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
