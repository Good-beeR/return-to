import { FIXED_DT, MAX_CATCHUP_STEPS, MAX_FRAME_DELTA } from '../game/config/balance';

/**
 * Fixed 1/60 simulation, render as often as the display allows.
 * A long stall is clamped. Catch-up is capped so a hidden tab cannot fast-forward the fight.
 */
export class GameLoop {
  private raf = 0;
  private acc = 0;
  private last = 0;
  private running = false;
  paused = false;

  constructor(
    private readonly before: () => void,
    private readonly step: () => void,
    private readonly draw: (alpha: number, frameSeconds: number) => void,
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.tick);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  resetClock(): void {
    this.acc = 0;
    this.last = performance.now();
  }

  private tick = (now: number): void => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.tick);
    let delta = (now - this.last) / 1000;
    this.last = now;
    if (!Number.isFinite(delta) || delta < 0) delta = 0;
    this.before();
    if (this.paused) {
      this.acc = 0;
      this.draw(0, delta);
      return;
    }
    if (delta > MAX_FRAME_DELTA) delta = MAX_FRAME_DELTA;
    this.acc += delta;
    let steps = 0;
    while (this.acc >= FIXED_DT && steps < MAX_CATCHUP_STEPS) {
      this.step();
      this.acc -= FIXED_DT;
      steps += 1;
    }
    if (steps === MAX_CATCHUP_STEPS) this.acc = 0;
    this.draw(this.acc / FIXED_DT, delta);
  };
}
