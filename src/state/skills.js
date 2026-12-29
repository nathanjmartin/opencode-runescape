/**
 * Persistent per-agent + squad OSRS Skill XP tracker and SWE Loop Quest Journal.
 * Stores strictly numeric XP counters locally in localStorage and
 * optionally syncs with the localhost bridge (/api/stats).
 */

export const SKILL_DEFS = [
  { id: 'Smithing', icon: '⚒', color: '#f97316', desc: 'Editing & writing code' },
  { id: 'Mining', icon: '⛏', color: '#38bdf8', desc: 'Reading, grepping & auditing' },
  { id: 'Runecrafting', icon: '✦', color: '#a855f7', desc: 'Local LLM reasoning' },
  { id: 'Defence', icon: '⚔', color: '#ef4444', desc: 'Running tests, ASAN & bash' },
  { id: 'Woodcutting', icon: '🪓', color: '#84cc16', desc: 'AFK chopping Varrock trees' },
  { id: 'Fishing', icon: '🎣', color: '#22c55e', desc: 'AFK fishing at Varrock Canal' },
  { id: 'Firemaking', icon: '🔥', color: '#fb923c', desc: 'Tending Varrock Bonfire' },
  { id: 'Construction', icon: '🏠', color: '#eab308', desc: 'Resting in Hero Cottages' },
];

const STORAGE_KEY = 'gielinorcode_skills_v2';

function emptySkillMap() {
  const m = {};
  for (const s of SKILL_DEFS) m[s.id] = 0;
  return m;
}

export function xpToLevel(xp) {
  return Math.min(99, 1 + Math.floor(Math.sqrt(Math.max(0, xp) / 24)));
}

export function xpForLevel(lvl) {
  if (lvl <= 1) return 0;
  return Math.pow(lvl - 1, 2) * 24;
}

export class SkillTracker {
  constructor() {
    this.xp = emptySkillMap();
    this.byAgent = {};
    this.questSteps = [
      { id: 'patch', label: 'Forge patch at Horvik’s Smithy', role: 'Developer', state: 'pending' },
      { id: 'test', label: 'Defeat Test Boss in Arena', role: 'Tester', state: 'pending' },
      { id: 'review', label: 'Mine & audit diff for flaws', role: 'Reviewer', state: 'pending' },
      { id: 'threat', label: 'Channel threat model at Altar', role: 'Threat Modeler', state: 'pending' },
    ];
    this.completedLoops = 0;
    this._syncTimer = null;
    this.loadLocal();
  }

  ensureAgent(agentId) {
    const id = String(agentId || 'build').slice(0, 48);
    if (!this.byAgent[id]) this.byAgent[id] = emptySkillMap();
    return this.byAgent[id];
  }

  loadLocal() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY) || localStorage.getItem('gielinorcode_skills_v1');
      if (!raw) return;
      const parsed = JSON.parse(raw);
      const srcSkills = parsed.skills && typeof parsed.skills === 'object' ? parsed.skills : parsed;
      for (const s of SKILL_DEFS) {
        if (typeof srcSkills[s.id] === 'number' && Number.isFinite(srcSkills[s.id]) && srcSkills[s.id] >= 0) {
          this.xp[s.id] = Math.floor(srcSkills[s.id]);
        }
      }
      if (parsed.byAgent && typeof parsed.byAgent === 'object') {
        for (const [aid, map] of Object.entries(parsed.byAgent)) {
          if (!map || typeof map !== 'object') continue;
          const clean = this.ensureAgent(aid);
          for (const s of SKILL_DEFS) {
            if (typeof map[s.id] === 'number' && Number.isFinite(map[s.id]) && map[s.id] >= 0) {
              clean[s.id] = Math.floor(map[s.id]);
            }
          }
        }
      }
      if (typeof parsed._loops === 'number') this.completedLoops = Math.floor(parsed._loops);
      if (typeof parsed.completedLoops === 'number') this.completedLoops = Math.floor(parsed.completedLoops);
    } catch {
      // ignore storage errors
    }
  }

  saveLocal() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ skills: this.xp, byAgent: this.byAgent, completedLoops: this.completedLoops })
      );
    } catch {
      // ignore storage errors
    }
  }

  async syncFromBridge() {
    try {
      const res = await fetch('/api/stats');
      if (!res.ok) return false;
      const data = await res.json();
      if (!data || typeof data.skills !== 'object') return false;
      let changed = false;
      for (const s of SKILL_DEFS) {
        const remote = Number(data.skills[s.id] || 0);
        if (remote > this.xp[s.id]) {
          this.xp[s.id] = Math.floor(remote);
          changed = true;
        }
      }
      if (data.byAgent && typeof data.byAgent === 'object') {
        for (const [aid, map] of Object.entries(data.byAgent)) {
          if (!map || typeof map !== 'object') continue;
          const clean = this.ensureAgent(aid);
          for (const s of SKILL_DEFS) {
            const rv = Number(map[s.id] || 0);
            if (rv > clean[s.id]) {
              clean[s.id] = Math.floor(rv);
              changed = true;
            }
          }
        }
      }
      if (typeof data.completedLoops === 'number' && data.completedLoops > this.completedLoops) {
        this.completedLoops = Math.floor(data.completedLoops);
        changed = true;
      }
      if (changed) this.saveLocal();
      return changed;
    } catch {
      return false;
    }
  }

  scheduleBridgeSave() {
    if (this._syncTimer) clearTimeout(this._syncTimer);
    this._syncTimer = setTimeout(() => {
      fetch('/api/stats', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          skills: this.xp,
          byAgent: this.byAgent,
          completedLoops: this.completedLoops,
        }),
      }).catch(() => {});
    }, 1200);
  }

  addXp(skillName, amount, agentId = null) {
    if (!amount || amount <= 0) return { leveledUp: false, skill: skillName, level: 1 };
    const key = SKILL_DEFS.some((s) => s.id === skillName) ? skillName : 'Firemaking';
    const gain = Math.floor(amount);
    const prevSquadLvl = xpToLevel(this.xp[key]);
    this.xp[key] += gain;
    const nextSquadLvl = xpToLevel(this.xp[key]);

    let agentLeveled = false;
    let agentLvl = nextSquadLvl;
    if (agentId) {
      const aMap = this.ensureAgent(agentId);
      const prevAgentLvl = xpToLevel(aMap[key]);
      aMap[key] += gain;
      agentLvl = xpToLevel(aMap[key]);
      agentLeveled = agentLvl > prevAgentLvl;
    }

    this.saveLocal();
    this.scheduleBridgeSave();
    return {
      leveledUp: agentId ? agentLeveled : nextSquadLvl > prevSquadLvl,
      skill: key,
      level: agentId ? agentLvl : nextSquadLvl,
      totalXp: this.getTotalXp(),
    };
  }

  getMapFor(agentId = null) {
    if (!agentId || agentId === 'squad') return this.xp;
    return this.ensureAgent(agentId);
  }

  getTotalXp(agentId = null) {
    return Object.values(this.getMapFor(agentId)).reduce((sum, v) => sum + v, 0);
  }

  getTotalLevel(agentId = null) {
    const m = this.getMapFor(agentId);
    return SKILL_DEFS.reduce((sum, s) => sum + xpToLevel(m[s.id]), 0);
  }

  getSkillSnapshot(agentId = null) {
    const m = this.getMapFor(agentId);
    return SKILL_DEFS.map((def) => {
      const curXp = m[def.id] || 0;
      const lvl = xpToLevel(curXp);
      const curFloor = xpForLevel(lvl);
      const nextFloor = xpForLevel(Math.min(99, lvl + 1));
      const toNext = lvl >= 99 ? 0 : Math.max(0, nextFloor - curXp);
      const pct = lvl >= 99 ? 100 : Math.min(100, Math.round(((curXp - curFloor) / Math.max(1, nextFloor - curFloor)) * 100));
      return { ...def, xp: curXp, level: lvl, pct, toNext };
    });
  }

  updateQuestFromActivity(station, ok = true) {
    const map = { anvil: 'patch', combat: 'test', mine: 'review', altar: 'threat' };
    const stepId = map[station];
    if (!stepId) return false;

    const target = this.questSteps.find((q) => q.id === stepId);
    if (!target) return false;

    for (const q of this.questSteps) {
      if (q.id !== stepId && q.state === 'active') {
        q.state = 'done';
      }
    }
    target.state = ok === false && stepId === 'test' ? 'failed' : 'active';

    const doneCount = this.questSteps.filter((q) => q.state === 'done').length;
    if (doneCount >= 3 && target.state === 'active') {
      target.state = 'done';
      this.completedLoops += 1;
      this.saveLocal();
      this.scheduleBridgeSave();
      setTimeout(() => {
        for (const q of this.questSteps) q.state = 'pending';
      }, 2600);
      return true;
    }
    return false;
  }
}
