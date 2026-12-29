/**
 * Local demo presets & event generator so the user can test
 * 1-agent (default Build), 2-agent, or the 4-agent SWE/Security squad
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
      id: 'developer',
      name: 'Developer',
      mode: 'primary',
      color: '#e67e22',
      description: 'Generalist engineer (Python, C, Bash) who implements changes and updates docs.',
    },
    {
      id: 'reviewer',
      name: 'Reviewer',
      mode: 'subagent',
      color: '#38bdf8',
      description: 'Read-only Code Reviewer & Security Auditor checking bugs, memory safety, and vulns.',
    },
  ],
  squad: [
    {
      id: 'developer',
      name: 'Developer',
      mode: 'primary',
      color: '#e67e22',
      description: 'Generalist engineer (Python, C, Bash) who implements changes and coordinates the loop.',
    },
    {
      id: 'tester',
      name: 'Tester',
      mode: 'subagent',
      color: '#22c55e',
      description: 'Adversarial QA engineer locked to test files, pytest, ASAN, and shellcheck.',
    },
    {
      id: 'reviewer',
      name: 'Reviewer',
      mode: 'subagent',
      color: '#38bdf8',
      description: 'Read-only Code Reviewer & Security Auditor inspecting diffs for bugs and vulns.',
    },
    {
      id: 'threat-modeler',
      name: 'Threat Modeler',
      mode: 'all',
      color: '#a855f7',
      description: 'Read-only STRIDE security architect mapping trust boundaries before big edits.',
    },
  ],
};

const DEMO_SCRIPTS = {
  developer: [
    { status: 'thinking', tool: '', duration: 2800 },
    { status: 'busy', tool: 'read', duration: 2900 },
    { status: 'busy', tool: 'edit', duration: 4200 },
    { status: 'busy', tool: 'bash', duration: 3400, ok: true },
    { status: 'idle', tool: '', duration: 3800 },
  ],
  tester: [
    { status: 'busy', tool: 'bash', duration: 3800, ok: true },
    { status: 'busy', tool: 'edit', duration: 3200 },
    { status: 'busy', tool: 'bash', duration: 3500, ok: false },
    { status: 'busy', tool: 'bash', duration: 3400, ok: true },
    { status: 'idle', tool: '', duration: 3600 },
  ],
  reviewer: [
    { status: 'busy', tool: 'grep', duration: 3600 },
    { status: 'thinking', tool: '', duration: 3000 },
    { status: 'busy', tool: 'read', duration: 3400 },
    { status: 'permission', tool: 'bash', duration: 2800 },
    { status: 'idle', tool: '', duration: 3800 },
  ],
  'threat-modeler': [
    { status: 'thinking', tool: '', duration: 4000 },
    { status: 'busy', tool: 'glob', duration: 3000 },
    { status: 'thinking', tool: '', duration: 3600 },
    { status: 'idle', tool: '', duration: 4200 },
  ],
  build: [
    { status: 'thinking', tool: '', duration: 2800 },
    { status: 'busy', tool: 'grep', duration: 3200 },
    { status: 'busy', tool: 'edit', duration: 4200 },
    { status: 'busy', tool: 'bash', duration: 3600, ok: true },
    { status: 'idle', tool: '', duration: 4000 },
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
      const delay = 400 + idx * 1100;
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
