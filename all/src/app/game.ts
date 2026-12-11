import { Sfx } from '../audio/sfx';
import { spawnProjectile } from '../game/simulation/world';
import { createWorld, loadRoom, restartSession, stepWorld } from '../game/simulation/index';
import type { InputFrame, SimEvent, WorldState } from '../game/simulation/types';
import { idleInput } from '../game/simulation/types';
import { Input } from '../input/input';
import { Stage } from '../rendering/stage';
import { Hud, toastText } from '../ui/hud';
import { GameLoop } from './loop';

interface Toast {
  text: string;
  x: number;
  y: number;
  life: number;
}

interface DebugApi {
  snapshot: () => Record<string, unknown>;
  fps: number;
  gl: boolean;
  stats: () => ReturnType<Stage['stats']>;
}

declare global {
  interface Window {
    __RTS__?: DebugApi;
  }
}

const RESTART_HOLD = 0.7;

export class Game {
  private world: WorldState;
  private readonly stage: Stage;
  private readonly input: Input;
  private readonly audio = new Sfx();
  private readonly hud: Hud;
  private readonly loop: GameLoop;
  private sampled: InputFrame = idleInput();
  private pending: SimEvent[] = [];
  private toasts: Toast[] = [];
  private title = true;
  /** Poster stills stay frozen without the pause card. */
  private still = false;
  private userPause = false;
  private blurPause = false;
  private clock = 0;
  private fps = 0;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private readonly debug: boolean;

  constructor(canvas: HTMLCanvasElement, ui: HTMLElement) {
    const params = new URLSearchParams(location.search);
    const seed = Number(params.get('seed') ?? 1) || 1;
    this.world = createWorld(seed);
    this.debug = params.has('debug');
    this.stage = new Stage(canvas);
    this.input = new Input(canvas);
    this.hud = new Hud(ui, {
      start: () => this.begin(),
      restart: () => this.restart(),
      mute: () => this.toggleMute(),
    });
    this.loop = new GameLoop(
      () => this.beforeFrame(),
      () => this.simulate(),
      (alpha, frameSeconds) => this.draw(alpha, frameSeconds),
    );
    this.applyPoster(params.get('poster'));
    if (this.debug) this.expose();
  }

  start(): void {
    this.input.attach();
    window.addEventListener('blur', this.onBlur);
    window.addEventListener('focus', this.onFocus);
    document.addEventListener('visibilitychange', this.onHide);
    window.addEventListener('resize', this.onResize);
    canvasContext(this.stage);
    this.loop.start();
    this.onResize();
  }

  private begin(): void {
    if (!this.title) return;
    this.title = false;
    this.audio.unlock();
    this.loop.resetClock();
  }

  private restart(): void {
    this.world = restartSession(this.world);
    this.pending = [];
    this.toasts = [];
    this.title = false;
    this.userPause = false;
    this.blurPause = false;
    this.input.clear();
    this.audio.unlock();
    this.loop.paused = false;
    this.loop.resetClock();
  }

  private toggleMute(): void {
    this.audio.setMuted(!this.audio.muted);
    if (!this.audio.muted) this.audio.unlock();
  }

  private simulate(): void {
    if (this.title) return;
    const events = stepWorld(this.world, this.sampled);
    if (events.length) this.pending.push(...events);
  }

  private beforeFrame(): void {
    this.sampled = this.input.frame();
    if (this.title && this.input.consumeAny()) this.begin();
    if (!this.title && this.input.consumePause() && (this.world.mode === 'playing' || this.world.mode === 'transition')) {
      this.userPause = !this.userPause;
      this.blurPause = false;
      if (!this.userPause) this.loop.resetClock();
    }
    if (this.input.consumeMute()) this.toggleMute();
    const ended = this.world.mode === 'victory' || this.world.mode === 'defeat';
    if (!this.title && ended && this.input.consumeRestartEdge()) this.restart();
    if (!this.title && !ended && this.input.restartHold() >= RESTART_HOLD) this.restart();
    const simulating =
      !this.title &&
      !this.userPause &&
      !this.blurPause &&
      (this.world.mode === 'playing' || this.world.mode === 'transition');
    this.loop.paused = !simulating;
  }

  private draw(alpha: number, frameSeconds: number): void {
    this.clock += frameSeconds;
    this.noteFps(frameSeconds);
    const events = this.pending.splice(0);
    this.audio.play(events);
    this.absorbToasts(events);
    this.stage.sync(this.world, this.loop.paused ? 1 : alpha, events, this.clock);
    this.stage.render();
    this.decayToasts(frameSeconds);
    this.hud.render({
      world: this.world,
      title: this.title,
      paused: (this.userPause || this.blurPause) && !this.still,
      muted: this.audio.muted,
      hold: this.world.mode === 'playing' && !this.title ? this.input.restartHold() : 0,
      toasts: this.toasts,
    });
  }

  private absorbToasts(events: SimEvent[]): void {
    for (const event of events) {
      const text = toastText(event);
      if (!text) continue;
      const at = this.toastAnchor(event);
      if (!at) continue;
      this.toasts.push({ text, x: at.x, y: at.y, life: 0.9 });
    }
  }

  private toastAnchor(event: SimEvent): { x: number; y: number } | null {
    if (event.type === 'catch-failed' || event.type === 'catch' || event.type === 'stun') {
      const id = event.type === 'stun' || event.type === 'catch' || event.type === 'catch-failed' ? event.playerId : 0;
      const player = this.world.players[id];
      return this.stage.project(player.x, 1.5, player.z);
    }
    if (event.type === 'release' || event.type === 'impact' || event.type === 'fizzle' || event.type === 'explosion') {
      return this.stage.project(event.x, 0.8, event.z);
    }
    return null;
  }

  private decayToasts(dt: number): void {
    for (const toast of this.toasts) toast.life -= dt;
    this.toasts = this.toasts.filter((toast) => toast.life > 0);
  }

  private noteFps(dt: number): void {
    this.fpsAccum += dt;
    this.fpsFrames += 1;
    if (this.fpsAccum >= 0.5) {
      this.fps = this.fpsFrames / this.fpsAccum;
      this.fpsAccum = 0;
      this.fpsFrames = 0;
      if (window.__RTS__) window.__RTS__.fps = this.fps;
    }
  }

  private onBlur = (): void => {
    this.input.clear();
    if (!this.title && !this.userPause && this.world.mode === 'playing') this.blurPause = true;
  };

  private onFocus = (): void => {
    if (this.blurPause && !this.userPause) {
      this.blurPause = false;
      this.loop.resetClock();
    }
  };

  private onHide = (): void => {
    if (document.hidden) this.onBlur();
  };

  private onResize = (): void => {
    this.stage.resize();
  };

  private expose(): void {
    window.__RTS__ = {
      gl: true,
      fps: 0,
      stats: () => this.stage.stats(),
      snapshot: () => ({
        mode: this.world.mode,
        title: this.title,
        paused: this.userPause || this.blurPause,
        room: this.world.roomIndex,
        time: this.world.time,
        coreHp: this.world.core.hp,
        tutorial: this.world.tutorial,
        players: this.world.players.map((player) => ({
          x: player.x,
          z: player.z,
          facingX: player.facingX,
          facingZ: player.facingZ,
          catch: player.catchHeld,
          charge: player.chargeCd,
          slot: player.slot?.kind ?? null,
          stun: player.stun,
        })),
        enemies: this.world.enemies.map((enemy) => ({
          id: enemy.id,
          archetype: enemy.archetype,
          x: enemy.x,
          z: enemy.z,
          hp: enemy.hp,
          facingX: enemy.facingX,
          facingZ: enemy.facingZ,
          guard: enemy.guard,
          state: enemy.state,
        })),
        projectiles: this.world.projectiles.map((projectile) => ({
          id: projectile.id,
          kind: projectile.kind,
          faction: projectile.faction,
          origin: projectile.origin,
          x: projectile.x,
          z: projectile.z,
          vx: projectile.vx,
          vz: projectile.vz,
        })),
        fps: this.fps,
      }),
    };
  }

  private applyPoster(name: string | null): void {
    if (!name || name === 'start') return;
    this.title = false;
    this.still = true;
    if (name === 'catch') {
      const player = this.world.players[0];
      player.catchHeld = true;
      player.facingX = 0;
      player.facingZ = 1;
      spawnProjectile(this.world, {
        kind: 'orb',
        faction: 'hostile',
        origin: 'enemy',
        x: player.x,
        z: player.z + 1.35,
        vx: 0,
        vz: -2,
        radius: 0.22,
        enemyDamage: 15,
        coreDamage: 7,
        lifetime: 8,
      });
      this.userPause = true;
    } else if (name === 'transfer') {
      const player = this.world.players[1];
      player.facingX = 0;
      player.facingZ = 1;
      player.slot = {
        projectileId: 80,
        kind: 'bomb',
        origin: 'enemy',
        enemyDamage: 28,
        multiplier: 1.25,
        combo: 2,
        timer: 0.12,
        pierce: 0,
      };
      this.userPause = true;
    } else if (name === 'battle') {
      loadRoom(this.world, 1, 72);
      spawnProjectile(this.world, {
        kind: 'orb',
        faction: 'hostile',
        origin: 'enemy',
        x: -3.2,
        z: 1.2,
        vx: 1.4,
        vz: -3.2,
        radius: 0.22,
        enemyDamage: 15,
        coreDamage: 7,
        lifetime: 8,
      });
      this.userPause = true;
    } else if (name === 'finale') {
      loadRoom(this.world, 2, 64);
      this.userPause = true;
    } else if (name === 'victory') {
      loadRoom(this.world, 2, 58);
      this.world.mode = 'victory';
    } else if (name === 'defeat') {
      this.world.core.hp = 0;
      this.world.mode = 'defeat';
    } else if (name === 'lookdev') {
      this.userPause = true;
    }
  }
}

function canvasContext(stage: Stage): void {
  const gl = stage.renderer.getContext();
  if (window.__RTS__) window.__RTS__.gl = !!gl;
}
