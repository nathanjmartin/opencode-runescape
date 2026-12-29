/**
 * Local demo presets & event generator so the user can test
 * 1-agent (default Build), 2-agent, or 3-agent security squad
 * setups right away before or alongside live OpenCode sessions.
 */

export const ROSTER_PRESETS = {
  single: [
    {
      id: 'build',
      name: 'Build',
      mode: 'primary',
      color: '#e67e22',
      description: 'Default OpenCode coding agent. Writes code and runs local checks.',
    },
  ],
  duo: [
    {
      id: 'build',
      name: 'Build',
      mode: 'primary',
      color: '#e67e22',
      description: 'Default OpenCode coding agent. Forges patches and runs tests.',
    },
    {
      id: 'plan',
      name: 'Plan',
      mode: 'primary',
      color: '#8b5cf6',
      description: 'Read-only architect that investigates and plans before editing.',
    },
  ],
  squad: [
    {
      id: 'developer',
      name: 'Developer',
      mode: 'primary',
      color: '#e67e22',
      description: 'Implements features, fixes bugs, and runs local test suites.',
    },
    {
      id: 'security-auditor',
      name: 'Security Auditor',
      mode: 'subagent',
      color: '#38bdf8',
      description: 'Read-only vulnerability, auth, and secret scanner.',
    },
    {
      id: 'threat-modeler',
      name: 'Threat Modeler',
      mode: 'primary',
      color: '#a855f7',
      description: 'Designs threat models and trust boundaries without editing files.',
    },
  ],
};

const DEMO_SCRIPTS = {
  developer: [
    { status: 'thinking', tool: '', duration: 2800 },
    { status: 'busy', tool: 'read', duration: 3000 },
    { status: 'busy', tool: 'edit', duration: 4200 },
    { status: 'busy', tool: 'bash', duration: 3800, ok: true },
    { status: 'idle', tool: '', duration: 4200 },
  ],
  'security-auditor': [
    { status: 'busy', tool: 'grep', duration: 3600 },
    { status: 'thinking', tool: '', duration: 3000 },
    { status: 'busy', tool: 'read', duration: 3400 },
    { status: 'busy', tool: 'bash', duration: 3200, ok: false },
    { status: 'permission', tool: 'bash', duration: 3000 },
    { status: 'idle', tool: '', duration: 3800 },
  ],
  'threat-modeler': [
    { status: 'thinking', tool: '', duration: 4000 },
    { status: 'busy', tool: 'glob', duration: 3000 },
    { status: 'thinking', tool: '', duration: 3600 },
    { status: 'idle', tool: '', duration: 4500 },
  ],
  build: [
    { status: 'thinking', tool: '', duration: 2800 },
    { status: 'busy', tool: 'grep', duration: 3200 },
    { status: 'busy', tool: 'edit', duration: 4200 },
    { status: 'busy', tool: 'bash', duration: 3600, ok: true },
    { status: 'idle', tool: '', duration: 4000 },
  ],
  plan: [
    { status: 'busy', tool: 'glob', duration: 3200 },
    { status: 'thinking', tool: '', duration: 3800 },
    { status: 'busy', tool: 'read', duration: 3000 },
    { status: 'idle', tool: '', duration: 4200 },
  ],
};

export class DemoSimulator {
  constructor(onEvent) {
    this.onEvent = onEvent;
    this.enabled = true;
    this.timers = new Map();
    this.stepIndex = new Map();
    this.roster = [];
  }

  setRoster(agents) {
    this.stop();
    this.roster = agents;
    this.stepIndex.clear();
    if (this.enabled) {
      this.start();
    }
  }

  setEnabled(flag) {
    this.enabled = flag;
    if (flag) {
      this.start();
    } else {
      this.stop();
    }
  }

  start() {
    this.stop();
    if (!this.enabled) return;
    this.roster.forEach((agent, idx) => {
      // Stagger initial actions so agents don't move in lockstep
      const delay = 400 + idx * 1400;
      const timer = setTimeout(() => this.tickAgent(agent), delay);
      this.timers.set(agent.id, timer);
    });
  }

  stop() {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
  }

  tickAgent(agent) {
    if (!this.enabled) return;
    const script = DEMO_SCRIPTS[agent.id] || DEMO_SCRIPTS.build;
    const i = this.stepIndex.get(agent.id) || 0;
    const step = script[i % script.length];
    this.stepIndex.set(agent.id, i + 1);

    this.onEvent({
      type: step.status === 'idle' ? 'session.idle' : 'agent.activity',
      agentId: agent.id,
      status: step.status,
      tool: step.tool,
      ok: step.ok ?? true,
      timestamp: Date.now(),
    });

    const jitter = Math.floor(Math.random() * 1400);
    const timer = setTimeout(() => this.tickAgent(agent), step.duration + jitter);
    this.timers.set(agent.id, timer);
  }
}
