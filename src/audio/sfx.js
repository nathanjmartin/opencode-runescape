/**
 * 100% offline procedural WebAudio OSRS-inspired SFX engine.
 * Zero external audio assets; starts muted until the user enables sound (M).
 */

export class SoundEngine {
  constructor() {
    this.enabled = false;
    this.ctx = null;
    this.lastPulseAt = 0;
  }

  ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  toggle() {
    this.enabled = !this.enabled;
    if (this.enabled) {
      this.ensureContext();
      this.playApprovalAlert(0.5);
    }
    return this.enabled;
  }

  tone(freq, dur, type = 'triangle', gainVal = 0.08, delay = 0, slideTo = null) {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, now + dur);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainVal, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  playAction(anim, ok = true) {
    if (!this.enabled) return;
    const now = performance.now();
    if (now - this.lastPulseAt < 260) return;
    this.lastPulseAt = now;

    if (anim === 'smith') {
      // Crisp metallic anvil clink
      this.tone(1180, 0.16, 'triangle', 0.065, 0, 960);
      this.tone(2420, 0.12, 'sine', 0.04, 0.01, 2100);
    } else if (anim === 'mine') {
      // Pickaxe strike on ore
      this.tone(760, 0.11, 'square', 0.035, 0, 420);
      this.tone(1480, 0.08, 'triangle', 0.03, 0.015);
    } else if (anim === 'chop') {
      // Hollow woodcutting thud
      this.tone(210, 0.13, 'triangle', 0.075, 0, 95);
    } else if (anim === 'cast') {
      // Arcane shimmer
      this.tone(523.25, 0.22, 'sine', 0.045, 0, 659.25);
      this.tone(783.99, 0.25, 'sine', 0.035, 0.06, 987.77);
    } else if (anim === 'attack') {
      if (ok) {
        this.tone(290, 0.14, 'sawtooth', 0.055, 0, 120);
        this.tone(540, 0.08, 'triangle', 0.04, 0.02, 220);
      } else {
        // Classic OSRS splash / fail hit
        this.tone(360, 0.22, 'sawtooth', 0.06, 0, 150);
        this.tone(190, 0.24, 'square', 0.04, 0.06, 110);
      }
    }
  }

  playHandoff() {
    if (!this.enabled) return;
    // Soft messenger owl / scroll chime
    this.tone(660, 0.14, 'sine', 0.04, 0, 880);
    this.tone(990, 0.18, 'sine', 0.035, 0.08, 1180);
  }

  playLevelUp() {
    if (!this.enabled) return;
    // Classic OSRS-inspired triumphant brassy arpeggio fanfare
    const notes = [
      [392.0, 0.14, 0.0],   // G4
      [493.88, 0.14, 0.12], // B4
      [587.33, 0.14, 0.24], // D5
      [783.99, 0.42, 0.36], // G5
      [659.25, 0.14, 0.56], // E5
      [783.99, 0.52, 0.68], // G5
    ];
    for (const [f, d, delay] of notes) {
      this.tone(f, d, 'triangle', 0.085, delay);
      this.tone(f * 2, d * 0.85, 'sine', 0.028, delay);
    }
  }

  playApprovalAlert(volScale = 1.0) {
    if (!this.enabled) return;
    // Clear, friendly 2-note bell chime so you know to Alt+Tab back to OpenCode
    this.tone(880, 0.22, 'sine', 0.09 * volScale, 0);
    this.tone(1174.66, 0.34, 'sine', 0.095 * volScale, 0.14);
  }
}
