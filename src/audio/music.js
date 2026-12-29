/**
 * 100% offline procedural Old School RuneScape-inspired medieval music engine.
 * Synthesizes warm retro MIDI-style instruments (Recorder/Flute, Plucked Lute/Harp,
 * Harpsichord, Pizzicato Bass, Soft Strings, Tavern Drum) using WebAudio API.
 * Original compositions — zero external files, zero network calls.
 */

const NOTE_FREQ = {};
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
for (let oct = 2; oct <= 6; oct++) {
  for (let i = 0; i < 12; i++) {
    const midi = (oct + 1) * 12 + i;
    NOTE_FREQ[`${NAMES[i]}${oct}`] = 440 * Math.pow(2, (midi - 69) / 12);
  }
}

export const OSRS_TRACKS = [
  {
    id: 'varrock_dawn',
    title: 'Varrock Dawn',
    subtitle: 'Peaceful flute & lute courtyard',
    bpm: 98,
    // 32 eighth-note steps (4 bars of 4/4) in G Major / E Dorian nostalgic pastoral feel
    melody: [
      'B4', null, 'D5', null, 'E5', null, 'D5', 'B4',
      'A4', null, 'B4', 'A4', 'G4', null, null, null,
      'E4', null, 'G4', null, 'A4', null, 'B4', 'D5',
      'C5', null, 'B4', 'A4', 'B4', null, null, null,
      'D5', null, 'G5', null, 'F#5', null, 'E5', 'D5',
      'E5', null, 'D5', 'B4', 'A4', null, null, null,
      'G4', 'A4', 'B4', 'D5', 'E5', null, 'D5', 'B4',
      'A4', null, 'F#4', null, 'G4', null, null, null,
    ],
    harp: [
      'G3', 'B3', 'D4', 'G4', 'D4', 'B3', 'G3', 'B3',
      'D3', 'F#3', 'A3', 'D4', 'G3', 'B3', 'D4', 'B3',
      'E3', 'G3', 'B3', 'E4', 'C3', 'E3', 'G3', 'C4',
      'A3', 'C4', 'E4', 'A3', 'D3', 'F#3', 'A3', 'D4',
      'G3', 'B3', 'D4', 'G4', 'D3', 'F#3', 'A3', 'D4',
      'E3', 'G3', 'B3', 'E4', 'D3', 'F#3', 'A3', 'D4',
      'C3', 'E3', 'G3', 'C4', 'G3', 'B3', 'D4', 'B3',
      'D3', 'A3', 'F#3', 'D3', 'G3', 'B3', 'D4', 'G4',
    ],
    bass: [
      'G2', null, null, null, 'G2', null, 'D2', null,
      'D2', null, null, null, 'G2', null, 'B2', null,
      'E2', null, null, null, 'C2', null, null, null,
      'A2', null, null, null, 'D2', null, 'A2', null,
      'G2', null, null, null, 'D2', null, null, null,
      'E2', null, null, null, 'D2', null, 'A2', null,
      'C2', null, null, null, 'G2', null, null, null,
      'D2', null, 'D2', null, 'G2', null, null, null,
    ],
    leadVoice: 'flute',
    drum: false,
  },
  {
    id: 'bonfire_tavern',
    title: 'Bonfire Tavern',
    subtitle: 'Lively medieval square jig',
    bpm: 124,
    // Upbeat D Dorian / Mixolydian tavern dance
    melody: [
      'D5', 'E5', 'F5', 'D5', 'A4', null, 'D5', null,
      'C5', 'D5', 'E5', 'C5', 'G4', null, 'C5', null,
      'D5', 'E5', 'F5', 'G5', 'A5', 'G5', 'F5', 'E5',
      'D5', 'C5', 'A4', 'C5', 'D5', null, null, null,
      'A4', 'D5', 'F5', 'A5', 'G5', 'F5', 'E5', 'D5',
      'C5', 'E5', 'G5', 'E5', 'C5', 'D5', 'E5', 'C5',
      'D5', 'F5', 'E5', 'D5', 'C5', 'A4', 'G4', 'A4',
      'C5', 'E5', 'D5', 'C5', 'D5', null, null, null,
    ],
    harp: [
      'D3', 'A3', 'F3', 'A3', 'D3', 'A3', 'F3', 'A3',
      'C3', 'G3', 'E3', 'G3', 'C3', 'G3', 'E3', 'G3',
      'D3', 'A3', 'F3', 'A3', 'G3', 'B3', 'D4', 'B3',
      'A3', 'C4', 'E4', 'A3', 'D3', 'A3', 'F3', 'D3',
      'D3', 'A3', 'F3', 'A3', 'G3', 'D4', 'B3', 'G3',
      'C3', 'G3', 'E3', 'G3', 'C3', 'G3', 'E3', 'C3',
      'A#2', 'F3', 'D3', 'F3', 'C3', 'G3', 'E3', 'G3',
      'A2', 'E3', 'C#3', 'E3', 'D3', 'A3', 'F3', 'D3',
    ],
    bass: [
      'D2', null, 'A2', null, 'D2', null, 'A2', null,
      'C2', null, 'G2', null, 'C2', null, 'G2', null,
      'D2', null, 'A2', null, 'G2', null, 'D2', null,
      'A2', null, 'E2', null, 'D2', null, 'A2', null,
      'D2', null, 'A2', null, 'G2', null, 'B2', null,
      'C2', null, 'G2', null, 'C2', null, 'E2', null,
      'A#2', null, 'F2', null, 'C2', null, 'G2', null,
      'A2', null, 'E2', null, 'D2', null, null, null,
    ],
    leadVoice: 'harpsichord',
    drum: true,
  },
  {
    id: 'dark_wizard_keep',
    title: "Dark Wizard's Keep",
    subtitle: 'Boss fight & Varrock dusk theme',
    bpm: 132,
    // Dramatic D minor harmonic fanfare
    melody: [
      'D4', null, 'A4', null, 'A#4', 'A4', 'G4', 'F4',
      'E4', null, 'C#4', null, 'E4', null, 'A4', null,
      'D5', null, 'C5', 'A#4', 'A4', null, 'G4', 'F4',
      'E4', 'F4', 'G4', 'E4', 'A4', null, null, null,
      'F5', null, 'E5', 'D5', 'C#5', null, 'A4', null,
      'A#4', null, 'A4', 'G4', 'F4', null, 'D4', null,
      'E4', 'G4', 'A#4', 'A4', 'G4', 'F4', 'E4', 'C#4',
      'D4', null, 'A4', null, 'D5', null, null, null,
    ],
    harp: [
      'D3', 'F3', 'A3', 'D4', 'A#2', 'D3', 'F3', 'A#3',
      'A2', 'C#3', 'E3', 'A3', 'A2', 'E3', 'C#3', 'A2',
      'D3', 'F3', 'A3', 'D4', 'G2', 'A#2', 'D3', 'G3',
      'E3', 'G3', 'A#3', 'G3', 'A2', 'C#3', 'E3', 'A3',
      'D3', 'F3', 'A3', 'D4', 'A2', 'C#3', 'E3', 'A3',
      'G2', 'A#2', 'D3', 'G3', 'D3', 'F3', 'A3', 'D4',
      'A#2', 'D3', 'G3', 'A#3', 'A2', 'C#3', 'E3', 'G3',
      'D3', 'A3', 'F3', 'D3', 'D3', 'F3', 'A3', 'D4',
    ],
    bass: [
      'D2', 'D2', null, 'D2', 'A#2', null, 'F2', null,
      'A2', 'A2', null, 'A2', 'E2', null, 'A2', null,
      'D2', null, 'A2', null, 'G2', null, 'D2', null,
      'E2', null, 'G2', null, 'A2', 'A2', 'E2', null,
      'D2', 'D2', null, 'D2', 'A2', null, 'E2', null,
      'G2', 'G2', null, 'G2', 'D2', null, 'A2', null,
      'A#2', null, 'G2', null, 'A2', null, 'E2', null,
      'D2', 'D2', 'A2', null, 'D2', null, null, null,
    ],
    leadVoice: 'brass',
    drum: true,
  },
];

export class MusicEngine {
  constructor() {
    this.enabled = false;
    this.trackIndex = 0;
    this.volume = 0.28;
    this.ctx = null;
    this.masterGain = null;
    this.delayNode = null;
    this.timer = null;
    this.step = 0;
    this.onTrackChange = null;
  }

  ensureContext() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.volume;

      // Subtle medieval hall slapback echo so synth instruments sound lush & nostalgic
      this.delayNode = this.ctx.createDelay(0.5);
      this.delayNode.delayTime.value = 0.24;
      const fb = this.ctx.createGain();
      fb.gain.value = 0.22;
      const wet = this.ctx.createGain();
      wet.gain.value = 0.24;
      const lpf = this.ctx.createBiquadFilter();
      lpf.type = 'lowpass';
      lpf.frequency.value = 2100;

      this.masterGain.connect(this.ctx.destination);
      this.masterGain.connect(this.delayNode);
      this.delayNode.connect(lpf);
      lpf.connect(fb);
      fb.connect(this.delayNode);
      lpf.connect(wet);
      wet.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  get currentTrack() {
    return OSRS_TRACKS[this.trackIndex % OSRS_TRACKS.length];
  }

  setVolume(val) {
    this.volume = Math.max(0.05, Math.min(0.65, Number(val) || 0.28));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.05);
    }
  }

  playTrack(indexOrId) {
    const idx =
      typeof indexOrId === 'number'
        ? ((indexOrId % OSRS_TRACKS.length) + OSRS_TRACKS.length) % OSRS_TRACKS.length
        : Math.max(0, OSRS_TRACKS.findIndex((t) => t.id === indexOrId));
    this.trackIndex = idx;
    this.step = 0;
    if (this.enabled) {
      this.restartLoop();
    }
    if (this.onTrackChange) this.onTrackChange(this.currentTrack, this.enabled);
  }

  toggle() {
    this.enabled = !this.enabled;
    if (this.enabled) {
      this.ensureContext();
      this.restartLoop();
    } else {
      this.stopLoop();
    }
    if (this.onTrackChange) this.onTrackChange(this.currentTrack, this.enabled);
    return this.enabled;
  }

  stopLoop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  restartLoop() {
    this.stopLoop();
    const tr = this.currentTrack;
    const stepMs = (60_000 / tr.bpm) / 2; // Eighth-note grid
    this.tickStep();
    this.timer = setInterval(() => this.tickStep(), stepMs);
  }

  playVoice(freq, dur, voice, vol = 0.22) {
    if (!this.ctx || !this.masterGain || !freq) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    if (voice === 'flute') {
      osc.type = 'triangle';
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1950, now);
      // Gentle medieval recorder vibrato
      const lfo = this.ctx.createOscillator();
      const lfoGain = this.ctx.createGain();
      lfo.frequency.value = 5.2;
      lfoGain.gain.value = 2.8;
      lfo.connect(lfoGain);
      lfoGain.connect(osc.frequency);
      lfo.start(now);
      lfo.stop(now + dur + 0.06);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(vol, now + 0.045);
      gain.gain.exponentialRampToValueAtTime(vol * 0.65, now + dur * 0.72);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    } else if (voice === 'harpsichord') {
      osc.type = 'sawtooth';
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(2800, now);
      filter.frequency.exponentialRampToValueAtTime(750, now + dur);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(vol * 0.85, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    } else if (voice === 'brass') {
      osc.type = 'sawtooth';
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1150, now);
      filter.frequency.linearRampToValueAtTime(1850, now + 0.09);
      filter.frequency.exponentialRampToValueAtTime(900, now + dur);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(vol * 0.8, now + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    } else if (voice === 'lute') {
      osc.type = 'triangle';
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(2400, now);
      filter.frequency.exponentialRampToValueAtTime(620, now + dur);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(vol, now + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    } else {
      // Warm pizzicato bass
      osc.type = 'triangle';
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(520, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(vol * 1.1, now + 0.014);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    }

    osc.frequency.setValueAtTime(freq, now);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + dur + 0.04);
  }

  playDrum(accent = false) {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(accent ? 132 : 175, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.11);
    gain.gain.setValueAtTime(accent ? 0.24 : 0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  tickStep() {
    if (!this.enabled || !this.ctx) return;
    const tr = this.currentTrack;
    const stepSec = 60 / tr.bpm / 2;
    const i = this.step % tr.melody.length;

    const melNote = tr.melody[i];
    if (melNote && NOTE_FREQ[melNote]) {
      // Sustain into following rest steps for smooth phrasing
      let span = 1;
      while (span < 4 && tr.melody[(i + span) % tr.melody.length] === null) span++;
      this.playVoice(NOTE_FREQ[melNote], stepSec * Math.min(span, 3.2) * 0.96, tr.leadVoice, 0.24);
    }

    const harpNote = tr.harp[i];
    if (harpNote && NOTE_FREQ[harpNote]) {
      this.playVoice(NOTE_FREQ[harpNote], stepSec * 1.45, 'lute', 0.13);
    }

    const bassNote = tr.bass[i];
    if (bassNote && NOTE_FREQ[bassNote]) {
      this.playVoice(NOTE_FREQ[bassNote], stepSec * 1.85, 'bass', 0.22);
    }

    if (tr.drum) {
      if (i % 4 === 0) this.playDrum(true);
      else if (i % 4 === 2) this.playDrum(false);
    }

    this.step = (this.step + 1) % tr.melody.length;
  }
}
