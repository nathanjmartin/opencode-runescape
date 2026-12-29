/**
 * Persistent OSRS Skill XP tracker + SWE Loop Quest Journal.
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

const STORAGE_KEY = 'gielinorcode_skills_v1';

export function xpToLevel(xp) {
  return Math.min(99, 1 + Math.floor(Math.sqrt(Math.max(0, xp) / 24)));
}

export function xpForLevel(lvl) {
  if (lvl <= 1) return 0;
  return Math.pow(lvl - 1, 2) * 24;
}

export class SkillTracker {
  constructor() {
    this.xp = {};
    for (const s of SKILL_DEFS) this.xp[s.id] = 0;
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

  loadLocal() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      for (const s of SKILL_DEFS) {
        if (typeof parsed[s.id] === 'number' && Number.isFinite(parsed[s.id]) && parsed[s.id] >= 0) {
          this.xp[s.id] = Math.floor(parsed[s.id]);
        }
      }
      if (typeof parsed._loops === 'number') this.completedLoops = Math.floor(parsed._loops);
    } catch {
      // ignore storage errors
    }
  }

  saveLocal() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...this.xp, _loops: this.completedLoops }));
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
        body: JSON.stringify({ skills: this.xp, completedLoops: this.completedLoops }),
      }).catch(() => {});
    }, 1200);
  }

  addXp(skillName, amount) {
    if (!amount || amount <= 0) return { leveledUp: false, skill: skillName, level: 1 };
    const key = SKILL_DEFS.some((s) => s.id === skillName) ? skillName : 'Firemaking';
    const prevLvl = xpToLevel(this.xp[key]);
    this.xp[key] += Math.floor(amount);
    const nextLvl = xpToLevel(this.xp[key]);
    this.saveLocal();
    this.scheduleBridgeSave();
    return { leveledUp: nextLvl > prevLvl, skill: key, level: nextLvl, totalXp: this.getTotalXp() };
  }

  getTotalXp() {
    return Object.values(this.xp).reduce((sum, v) => sum + v, 0);
  }

  getTotalLevel() {
    return SKILL_DEFS.reduce((sum, s) => sum + xpToLevel(this.xp[s.id]), 0);
  }

  getSkillSnapshot() {
    return SKILL_DEFS.map((def) => {
      const curXp = this.xp[def.id] || 0;
      const lvl = xpToLevel(curXp);
      const curFloor = xpForLevel(lvl);
      const nextFloor = xpForLevel(Math.min(99, lvl + 1));
      const pct = lvl >= 99 ? 100 : Math.min(100, Math.round(((curXp - curFloor) / Math.max(1, nextFloor - curFloor)) * 100));
      return { ...def, xp: curXp, level: lvl, pct };
    });
  }

  updateQuestFromActivity(station, ok = true) {
    const map = { anvil: 'patch', combat: 'test', mine: 'review', altar: 'threat' };
    const stepId = map[station];
    if (!stepId) return false;

    const target = this.questSteps.find((q) => q.id === stepId);
    if (!target) return false;

    // Mark previously active steps done when moving forward in the SWE loop
    for (const q of this.questSteps) {
      if (q.id !== stepId && q.state === 'active') {
        q.state = 'done';
      }
    }
    target.state = ok === false && stepId === 'test' ? 'failed' : 'active';

    // If every step has been touched (3 done + 1 active), celebrate loop completion on next cycle!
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
