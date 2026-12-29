/**
 * Maps sanitized OpenCode tool/session events to RuneScape stations,
 * animations, skill XP drops, and overhead chat flavor text.
 */

export const STATIONS = {
  anvil: {
    id: 'anvil',
    name: 'Smithing Anvil',
    skill: 'Smithing',
    color: '#f97316',
    x: -6.4,
    z: -3.2,
    standOffsets: [
      { x: 1.4, z: 0.7 },
      { x: 1.4, z: -0.9 },
      { x: -1.4, z: 0.8 },
    ],
    examine: 'A sturdy Lumbridge-grade anvil for forging patches and refactors.',
  },
  mine: {
    id: 'mine',
    name: 'Runite Rocks',
    skill: 'Mining',
    color: '#38bdf8',
    x: 6.6,
    z: -3.6,
    standOffsets: [
      { x: -1.6, z: 0.8 },
      { x: -1.2, z: -1.2 },
      { x: 0.6, z: 1.5 },
    ],
    examine: 'Rich veins of source code waiting to be grepped and inspected.',
  },
  altar: {
    id: 'altar',
    name: 'Runecrafting Altar',
    skill: 'Runecrafting',
    color: '#a855f7',
    x: 0,
    z: -7.6,
    standOffsets: [
      { x: -1.5, z: 1.8 },
      { x: 0, z: 2.1 },
      { x: 1.5, z: 1.8 },
    ],
    examine: 'A humming local-LLM obelisk. Pure inference, zero cloud latency.',
  },
  combat: {
    id: 'combat',
    name: 'Combat Dummy',
    skill: 'Defence',
    color: '#ef4444',
    x: 6.4,
    z: 4.4,
    standOffsets: [
      { x: -1.5, z: -0.6 },
      { x: -1.4, z: 0.9 },
      { x: 0.2, z: -1.6 },
    ],
    examine: 'Takes a beating from bash scripts, fuzzers, and test suites.',
  },
  pond: {
    id: 'pond',
    name: 'Fishing Pond',
    skill: 'Fishing',
    color: '#22c55e',
    x: -6.5,
    z: 4.6,
    standOffsets: [
      { x: 2.1, z: -0.7 },
      { x: 1.9, z: 0.8 },
      { x: 0.5, z: -2.0 },
    ],
    examine: 'Peaceful waters where idle agents cast a line between prompts.',
  },
  campfire: {
    id: 'campfire',
    name: 'Campfire Clearing',
    skill: 'Firemaking',
    color: '#eab308',
    x: 0,
    z: 1.6,
    standOffsets: [
      { x: -1.8, z: 0.9 },
      { x: 1.8, z: 0.9 },
      { x: 0, z: 2.1 },
      { x: -1.6, z: -1.1 },
      { x: 1.6, z: -1.1 },
    ],
    examine: 'A warm gathering fire in the center of your local workspace.',
  },
};

export function mapToolToActivity(toolName = '', status = 'busy') {
  const tool = String(toolName || '').toLowerCase();

  if (status === 'permission') {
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
    const idleSpot = Math.random() < 0.45 ? 'pond' : 'campfire';
    return {
      station: idleSpot,
      anim: idleSpot === 'pond' ? 'fish' : 'idle',
      skill: idleSpot === 'pond' ? 'Fishing' : 'Firemaking',
      xp: 0,
      label: idleSpot === 'pond' ? 'Fishing (Idle)' : 'Resting by Fire',
      chat: '',
    };
  }

  if (status === 'thinking' || !tool) {
    return {
      station: 'altar',
      anim: 'cast',
      skill: 'Runecrafting',
      xp: 35,
      label: 'Reasoning at Altar',
      chat: 'Channeling local model...',
    };
  }

  if (
    tool.includes('edit') ||
    tool.includes('write') ||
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
      chat: `Forging with ${toolName}!`,
    };
  }

  if (
    tool.includes('bash') ||
    tool.includes('shell') ||
    tool.includes('exec') ||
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
    tool.includes('grep') ||
    tool.includes('glob') ||
    tool.includes('search') ||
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

  if (tool.includes('subagent') || tool.includes('task')) {
    return {
      station: 'altar',
      anim: 'cast',
      skill: 'Magic',
      xp: 42,
      label: 'Summoning Subagent',
      chat: 'Summoning ally!',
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
  const hay = `${agent.id || ''} ${agent.name || ''} ${agent.description || ''}`.toLowerCase();
  if (hay.includes('sec') || hay.includes('audit') || hay.includes('review') || hay.includes('vuln')) {
    return 'knight';
  }
  if (hay.includes('threat') || hay.includes('plan') || hay.includes('arch') || hay.includes('model')) {
    return 'wizard';
  }
  if (hay.includes('explore') || hay.includes('recon') || hay.includes('search')) {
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
    knight: 'Never trusts unsanitized input. Ever.',
    wizard: 'Maps attack surfaces from the Runecrafting Altar.',
    ranger: 'Tracks down references across the darkest repositories.',
    smith: 'Hammers clean patches on the Lumbridge anvil.',
  };
  return `${agent.name} (lvl-${agent.level || 1}): ${defaults[archetype]}`;
}
