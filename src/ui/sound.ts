import type { Grade } from '../game/round';

// A minor pentatonic scale. Each combo step plays the next note up.
const SCALE = [0, 3, 5, 7, 10];
const BASE_HZ = 220;

const noteHz = (step: number) => BASE_HZ * Math.pow(2, (SCALE[step % 5] + 12 * Math.floor(step / 5)) / 12);

/** All sound is synthesised with Web Audio, so there are no audio files to load. */
export class Sound {
  muted = false;
  /** 0 to 1. Raises the tempo and adds layers to the beat. */
  intensity = 0;
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private beatTimer: number | null = null;
  private step = 0;

  /** Browsers only allow audio after a key press or click, so call this from one. */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    try {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.5;
      this.master.connect(this.ctx.destination);
    } catch {
      this.ctx = null;
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master) this.master.gain.value = muted ? 0 : 0.5;
  }

  hit(combo: number, strong: boolean): void {
    const step = Math.min(combo, 14);
    this.tone(noteHz(step), 0.16, 'triangle', 0.5);
    if (strong) this.tone(noteHz(step + 2), 0.22, 'sine', 0.3, 0.05);
  }

  soft(): void {
    this.tone(330, 0.1, 'sine', 0.3);
  }

  bad(): void {
    this.tone(110, 0.3, 'sawtooth', 0.4, 0, 55);
  }

  blip(): void {
    this.tone(660, 0.05, 'square', 0.12);
  }

  phase(): void {
    [0, 2, 4].forEach((step, i) => this.tone(noteHz(step + 5), 0.18, 'triangle', 0.35, i * 0.07));
  }

  milestone(): void {
    [5, 7, 9, 12].forEach((step, i) => this.tone(noteHz(step), 0.25, 'square', 0.18, i * 0.06));
  }

  grade(grade: Grade): void {
    const good = grade === 'S' || grade === 'A' || grade === 'B';
    const steps = good ? [5, 7, 9, 10, 14] : [4, 2, 0];
    const count = grade === 'S' ? 5 : good ? 3 : 3;
    steps.slice(0, count).forEach((step, i) => this.tone(noteHz(step), 0.3, 'triangle', 0.4, i * 0.11));
  }

  startBeat(): void {
    if (this.beatTimer !== null) return;
    this.step = 0;
    const tick = () => {
      this.beatStep();
      const bpm = 92 + this.intensity * 56;
      this.beatTimer = window.setTimeout(tick, 60000 / bpm / 2);
    };
    tick();
  }

  stopBeat(): void {
    if (this.beatTimer !== null) window.clearTimeout(this.beatTimer);
    this.beatTimer = null;
    this.intensity = 0;
  }

  private beatStep(): void {
    const step = this.step++ % 8;
    if (step % 4 === 0) this.tone(120, 0.14, 'sine', 0.55, 0, 40);
    if (this.intensity > 0.2 && step % 2 === 1) this.tone(6000, 0.03, 'square', 0.04);
    if (this.intensity > 0.4 && (step === 2 || step === 5)) this.tone(noteHz(0) / 2, 0.12, 'sawtooth', 0.12);
    if (this.intensity > 0.7 && step === 6) this.tone(noteHz(7) / 2, 0.1, 'sawtooth', 0.12);
  }

  private tone(hz: number, seconds: number, type: OscillatorType, gain: number, delay = 0, slideTo?: number): void {
    if (!this.ctx || !this.master || this.muted) return;
    const at = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const amp = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(hz, at);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, at + seconds);
    amp.gain.setValueAtTime(gain, at);
    amp.gain.exponentialRampToValueAtTime(0.001, at + seconds);
    osc.connect(amp).connect(this.master);
    osc.start(at);
    osc.stop(at + seconds + 0.02);
  }
}
