import type { AudioEngine } from '../../engine/types';
import type { BlockMaterialSound } from './constants';

// Peaceful C418-inspired warm Lydian/Major pentatonic piano palette (Hz)
const AMBIENT_PIANO_NOTES = [
  261.63, // C4
  293.66, // D4
  329.63, // E4
  392.0,  // G4
  440.0,  // A4
  493.88, // B4
  523.25, // C5
  587.33, // D5
  659.25, // E5
  783.99, // G5
];

/**
 * Strictly user-gesture-gated Minecraft-inspired Web Audio soundscape.
 * Guarantees ZERO Chrome AudioContext autoplay warnings on deep links.
 */
export class VoxelAudioController {
  private readonly hostAudio: AudioEngine;
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private unlocked = false;
  private paused = false;
  private disposed = false;
  private ambientStarted = false;
  private lastMuted: boolean;
  private pianoTimer = 2.6;
  private lastNoteIdx = 2;

  constructor(hostAudio: AudioEngine) {
    this.hostAudio = hostAudio;
    this.lastMuted = hostAudio.muted;

    if (typeof navigator !== 'undefined' && navigator.userActivation?.hasBeenActive) {
      this.unlocked = true;
    }
    window.addEventListener('keydown', this.onUserGesture, { passive: true, capture: true });
    window.addEventListener('pointerdown', this.onUserGesture, { passive: true, capture: true });
  }

  private onUserGesture = (): void => {
    if (this.disposed) return;
    this.unlocked = true;
    window.removeEventListener('keydown', this.onUserGesture, true);
    window.removeEventListener('pointerdown', this.onUserGesture, true);
    this.hostAudio.resume();
    this.ensureContext();
    if (!this.ambientStarted && !this.paused) {
      this.ambientStarted = true;
      this.hostAudio.setAmbient('wind', 0.032);
    }
  };

  private ensureContext(): AudioContext | null {
    if (!this.unlocked || this.disposed) return null;
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      try {
        this.ctx = new Ctor();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.hostAudio.muted ? 0 : 0.62;
        this.masterGain.connect(this.ctx.destination);
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx.state === 'running' ? this.ctx : null;
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer) return this.noiseBuffer;
    const len = Math.floor(ctx.sampleRate * 1.2);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
    return buf;
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) {
      if (this.unlocked) this.hostAudio.stopMotor();
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.03);
      }
    } else if (this.masterGain && this.ctx && !this.hostAudio.muted) {
      this.masterGain.gain.setTargetAtTime(0.62, this.ctx.currentTime, 0.05);
    }
  }

  update(dt: number, speedNorm: number, boost: boolean, inWater: boolean): void {
    if (!this.unlocked || this.disposed) return;

    if (this.hostAudio.muted !== this.lastMuted) {
      this.lastMuted = this.hostAudio.muted;
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(
          this.lastMuted || this.paused ? 0 : 0.62,
          this.ctx.currentTime,
          0.03,
        );
      }
    }

    if (!this.ambientStarted && !this.paused) {
      this.ambientStarted = true;
      this.hostAudio.setAmbient('wind', 0.032);
    }

    if (!this.paused) {
      this.hostAudio.setMotor(speedNorm, {
        boost,
        surface: inWater ? 'water' : 'gravel',
      });

      // Gentle C418-inspired ambient piano notes drifting through the sunlit Overworld
      this.pianoTimer -= dt;
      if (this.pianoTimer <= 0) {
        this.pianoTimer = 3.8 + Math.random() * 4.2;
        this.playAmbientPianoNote();
      }
    }
  }

  private playAmbientPianoNote(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || this.hostAudio.muted) return;
    const now = ctx.currentTime;

    // Gentle melodic step from previous note
    const step = Math.floor(Math.random() * 5) - 2;
    this.lastNoteIdx = Math.max(0, Math.min(AMBIENT_PIANO_NOTES.length - 1, this.lastNoteIdx + step));
    const freq = AMBIENT_PIANO_NOTES[this.lastNoteIdx];

    const playTone = (f: number, delay: number, vol: number, dur: number) => {
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      osc1.type = 'triangle';
      osc2.type = 'sine';
      osc1.frequency.setValueAtTime(f, now + delay);
      osc2.frequency.setValueAtTime(f * 2, now + delay);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1150, now + delay);
      filter.frequency.exponentialRampToValueAtTime(340, now + delay + dur);

      gain.gain.setValueAtTime(0.0001, now + delay);
      gain.gain.linearRampToValueAtTime(vol, now + delay + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);

      const g2 = ctx.createGain();
      g2.gain.value = 0.16;

      osc1.connect(filter);
      osc2.connect(g2);
      g2.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain!);

      osc1.start(now + delay);
      osc2.start(now + delay);
      osc1.stop(now + delay + dur + 0.05);
      osc2.stop(now + delay + dur + 0.05);
    };

    playTone(freq, 0, 0.085, 2.9);
    // Occasional soft harmonic fifth or octave companion note
    if (Math.random() > 0.45) {
      playTone(freq * (Math.random() > 0.5 ? 1.5 : 0.5), 0.36, 0.05, 3.2);
    }
  }

  playMineHit(material: BlockMaterialSound): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    const baseFreq =
      material === 'stone' || material === 'ore'
        ? 1180
        : material === 'wood'
          ? 640
          : material === 'leaves'
            ? 1850
            : material === 'slime'
              ? 460
              : 780;
    filter.frequency.setValueAtTime(baseFreq * (0.88 + Math.random() * 0.24), now);
    filter.Q.value = material === 'ore' ? 2.4 : 1.3;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now, Math.random() * 0.5, 0.085);

    // Subtle tonal knock
    const osc = ctx.createOscillator();
    const og = ctx.createGain();
    osc.type = material === 'ore' ? 'triangle' : 'sine';
    const pitch = material === 'ore' ? 520 : material === 'stone' ? 240 : material === 'wood' ? 185 : 140;
    osc.frequency.setValueAtTime(pitch * (0.9 + Math.random() * 0.2), now);
    osc.frequency.exponentialRampToValueAtTime(pitch * 0.45, now + 0.065);
    og.gain.setValueAtTime(0.11, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(og);
    og.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.075);
  }

  playBlockBreak(material: BlockMaterialSound): void {
    this.playMineHit(material);
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    const f = material === 'ore' ? 680 : material === 'stone' ? 320 : material === 'wood' ? 250 : 200;
    osc.frequency.setValueAtTime(f, now);
    osc.frequency.exponentialRampToValueAtTime(f * 0.38, now + 0.12);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  playBlockPlace(material: BlockMaterialSound): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = material === 'slime' ? 'sine' : 'triangle';
    const startF = material === 'slime' ? 280 : material === 'stone' ? 360 : 260;
    osc.frequency.setValueAtTime(startF * (0.92 + Math.random() * 0.16), now);
    osc.frequency.exponentialRampToValueAtTime(startF * 0.52, now + 0.085);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  playPickup(isRare: boolean): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;

    // Classic Minecraft hollow bloop-pop!
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    const base = 420 + Math.random() * 140;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 2.15, now + 0.075);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.095);

    if (isRare) {
      // Sparkling XP / Diamond crystal arpeggio!
      [784, 1046.5, 1318.5].forEach((freq, idx) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'sine';
        o.frequency.setValueAtTime(freq, now + idx * 0.055);
        g.gain.setValueAtTime(0.001, now + idx * 0.055);
        g.gain.linearRampToValueAtTime(0.14, now + idx * 0.055 + 0.012);
        g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.055 + 0.28);
        o.connect(g);
        g.connect(this.masterGain!);
        o.start(now + idx * 0.055);
        o.stop(now + idx * 0.055 + 0.3);
      });
    }
  }

  playSlimeBounce(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(490, now + 0.14);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.24);
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.28);
  }

  playCreeperHiss(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(2400, now);
    filter.frequency.exponentialRampToValueAtTime(5200, now + 0.95);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.24, now + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.05);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now, 0, 1.1);
  }

  playExplosion(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;

    // Deep cinematic sub-bass thump
    const osc = ctx.createOscillator();
    const og = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.48);
    og.gain.setValueAtTime(0.42, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.54);
    osc.connect(og);
    og.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.56);

    // Filtered rock-debris explosion roar
    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1300, now);
    filter.frequency.exponentialRampToValueAtTime(140, now + 0.72);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.36, now);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.78);
    src.connect(filter);
    filter.connect(ng);
    ng.connect(this.masterGain);
    src.start(now, 0, 0.82);
  }

  playCraft(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;
    [440, 554.37, 659.25, 880].forEach((freq, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(freq, now + i * 0.05);
      g.gain.setValueAtTime(0.16, now + i * 0.05);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.05 + 0.34);
      o.connect(g);
      g.connect(this.masterGain!);
      o.start(now + i * 0.05);
      o.stop(now + i * 0.05 + 0.36);
    });
  }

  playPortalIgnite(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;
    const chord = [261.63, 329.63, 392.0, 523.25, 659.25, 783.99];
    chord.forEach((f, idx) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = idx % 2 === 0 ? 'triangle' : 'sine';
      o.frequency.setValueAtTime(f * 0.96, now + idx * 0.07);
      o.frequency.exponentialRampToValueAtTime(f, now + idx * 0.07 + 0.35);
      g.gain.setValueAtTime(0.001, now + idx * 0.07);
      g.gain.linearRampToValueAtTime(0.15, now + idx * 0.07 + 0.1);
      g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.07 + 1.6);
      o.connect(g);
      g.connect(this.masterGain!);
      o.start(now + idx * 0.07);
      o.stop(now + idx * 0.07 + 1.65);
    });
  }

  playMobHurt(): void {
    if (this.unlocked) this.hostAudio.playBump(0.75);
  }

  playJump(): void {
    if (this.unlocked) this.hostAudio.playJump(0.2);
  }

  playBoost(): void {
    if (this.unlocked) this.hostAudio.playBoost(0.2);
  }

  playSplash(): void {
    if (this.unlocked) this.hostAudio.playSplash(0.55);
  }

  playVictory(): void {
    if (this.unlocked) this.hostAudio.playVictory();
  }

  playGameOver(): void {
    if (this.unlocked) this.hostAudio.playGameOver();
  }

  playAnimalChirp(kind: 'sheep' | 'pig' | 'chicken'): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = kind === 'sheep' ? 'sawtooth' : 'triangle';
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = kind === 'chicken' ? 1600 : 720;

    if (kind === 'sheep') {
      osc.frequency.setValueAtTime(240, now);
      osc.frequency.linearRampToValueAtTime(205, now + 0.24);
      g.gain.setValueAtTime(0.06, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    } else if (kind === 'pig') {
      osc.frequency.setValueAtTime(165, now);
      osc.frequency.exponentialRampToValueAtTime(115, now + 0.14);
      g.gain.setValueAtTime(0.07, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    } else {
      osc.frequency.setValueAtTime(640, now);
      osc.frequency.exponentialRampToValueAtTime(420, now + 0.08);
      g.gain.setValueAtTime(0.055, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    }
    osc.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.3);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    window.removeEventListener('keydown', this.onUserGesture, true);
    window.removeEventListener('pointerdown', this.onUserGesture, true);
    if (this.unlocked) {
      this.hostAudio.stopMotor();
      this.hostAudio.setAmbient('none');
    }
    this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.masterGain = null;
  }
}
