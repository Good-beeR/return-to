import type { SimEvent } from '../game/simulation/types';

/** Small synthesized kit. No remote samples. Browsers start it after a gesture. */
export class Sfx {
  private ctx: AudioContext | null = null;
  private drone: { a: OscillatorNode; b: OscillatorNode; gain: GainNode } | null = null;
  muted = false;

  unlock(): void {
    const ctx = this.context();
    if (ctx.state === 'suspended') void ctx.resume();
    this.ensureDrone();
  }

  play(events: SimEvent[]): void {
    if (this.muted || !this.ctx) return;
    for (const event of events) this.one(event);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.drone) this.drone.gain.gain.value = muted ? 0 : 0.012;
  }

  stop(): void {
    this.drone?.a.stop();
    this.drone?.b.stop();
    this.drone = null;
  }

  private one(event: SimEvent): void {
    switch (event.type) {
      case 'catch':
        this.blip(620, 880, 0.09, 'square', 0.05);
        break;
      case 'release':
        this.blip(event.combo > 1 ? 340 : 240, 140, 0.12, 'triangle', 0.07);
        break;
      case 'catch-failed':
        this.blip(140, 90, 0.08, 'square', 0.03);
        break;
      case 'impact':
        this.blip(event.blocked ? 220 : 160, 70, 0.07, 'square', 0.04);
        break;
      case 'explosion':
        this.noise(0.22, 0.08);
        break;
      case 'core-hit':
        this.blip(220, 70, 0.2, 'sine', 0.07);
        break;
      case 'stun':
        this.blip(180, 80, 0.06, 'sawtooth', 0.03);
        break;
      case 'enemy-killed':
        this.blip(520, 260, 0.1, 'triangle', 0.04);
        break;
      case 'wall-break':
        this.noise(0.16, 0.06);
        break;
      case 'victory':
        this.blip(523, 784, 0.22, 'triangle', 0.05);
        break;
      case 'defeat':
        this.blip(196, 80, 0.35, 'sine', 0.06);
        break;
      default:
        break;
    }
  }

  private context(): AudioContext {
    if (!this.ctx) this.ctx = new AudioContext();
    return this.ctx;
  }

  private ensureDrone(): void {
    if (this.drone || !this.ctx || this.muted) return;
    const gain = this.ctx.createGain();
    gain.gain.value = 0.012;
    gain.connect(this.ctx.destination);
    const a = this.tone(110, 'sine', gain);
    const b = this.tone(164.8, 'sine', gain);
    this.drone = { a, b, gain };
  }

  private tone(freq: number, type: OscillatorType, destination: AudioNode): OscillatorNode {
    const ctx = this.context();
    const oscillator = ctx.createOscillator();
    oscillator.type = type;
    oscillator.frequency.value = freq;
    oscillator.connect(destination);
    oscillator.start();
    return oscillator;
  }

  private blip(from: number, to: number, duration: number, type: OscillatorType, volume: number): void {
    const ctx = this.context();
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(from, ctx.currentTime);
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(40, to), ctx.currentTime + duration);
    gain.gain.setValueAtTime(volume, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);
    oscillator.connect(gain);
    gain.connect(ctx.destination);
    oscillator.start();
    oscillator.stop(ctx.currentTime + duration + 0.02);
  }

  private noise(duration: number, volume: number): void {
    const ctx = this.context();
    const length = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    const gain = ctx.createGain();
    gain.gain.value = volume;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    source.start();
  }
}
