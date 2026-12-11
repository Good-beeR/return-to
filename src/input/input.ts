import type { InputFrame, PlayerInput } from '../game/simulation/types';
import { idlePlayerInput } from '../game/simulation/types';

const BLOCKED = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'KeyF',
  'KeyI',
  'KeyJ',
  'KeyK',
  'KeyL',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'ShiftRight',
  'ControlRight',
  'Numpad0',
  'Space',
  'Escape',
  'KeyP',
  'KeyR',
  'KeyM',
]);

interface MoveBind {
  up: string[];
  down: string[];
  left: string[];
  right: string[];
  catch: string[];
}

const BINDS: [MoveBind, MoveBind] = [
  {
    up: ['KeyW'],
    down: ['KeyS'],
    left: ['KeyA'],
    right: ['KeyD'],
    catch: ['KeyF'],
  },
  {
    up: ['ArrowUp', 'KeyI'],
    down: ['ArrowDown', 'KeyK'],
    left: ['ArrowLeft', 'KeyJ'],
    right: ['ArrowRight', 'KeyL'],
    catch: ['ShiftRight', 'ControlRight', 'Numpad0'],
  },
];

export class Input {
  private readonly down = new Set<string>();
  private pauseEdge = false;
  private muteEdge = false;
  private restartEdge = false;
  private anyEdge = false;
  private restartSince = 0;
  private attached = false;

  constructor(_target: HTMLElement) {}

  attach(): void {
    if (this.attached) return;
    this.attached = true;
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.clear);
    document.addEventListener('visibilitychange', this.onHide);
  }

  detach(): void {
    if (!this.attached) return;
    this.attached = false;
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.clear);
    document.removeEventListener('visibilitychange', this.onHide);
    this.clear();
  }

  /** Sample once per frame. Held actions stay true for every simulation step that frame. */
  frame(): InputFrame {
    const pads = readPads();
    return {
      players: [this.player(0, pads[0]), this.player(1, pads[1])],
    };
  }

  consumePause(): boolean {
    const value = this.pauseEdge;
    this.pauseEdge = false;
    return value;
  }

  consumeMute(): boolean {
    const value = this.muteEdge;
    this.muteEdge = false;
    return value;
  }

  consumeRestartEdge(): boolean {
    const value = this.restartEdge;
    this.restartEdge = false;
    return value;
  }

  consumeAny(): boolean {
    const value = this.anyEdge;
    this.anyEdge = false;
    return value;
  }

  restartHold(): number {
    if (!this.down.has('KeyR') || this.restartSince === 0) return 0;
    return (performance.now() - this.restartSince) / 1000;
  }

  clear = (): void => {
    this.down.clear();
    this.pauseEdge = false;
    this.restartEdge = false;
    this.restartSince = 0;
  };

  private onHide = (): void => {
    if (document.hidden) this.clear();
  };

  private onKeyDown = (event: KeyboardEvent): void => {
    if (event.repeat) return;
    if (BLOCKED.has(event.code)) event.preventDefault();
    if (isTypingTarget(event.target)) return;
    this.anyEdge = true;
    this.down.add(event.code);
    if (event.code === 'Escape' || event.code === 'KeyP') this.pauseEdge = true;
    if (event.code === 'KeyM') this.muteEdge = true;
    if (event.code === 'KeyR') {
      this.restartEdge = true;
      this.restartSince = performance.now();
    }
  };

  private onKeyUp = (event: KeyboardEvent): void => {
    this.down.delete(event.code);
    if (event.code === 'KeyR') this.restartSince = 0;
  };

  private player(index: 0 | 1, pad: Gamepad | null): PlayerInput {
    const stick = pad ? readStick(pad) : null;
    if (stick && stick.used) {
      return {
        moveX: stick.moveX,
        moveZ: stick.moveZ,
        catch: stick.catch,
        aimActive: stick.aimActive,
        aimX: stick.aimX,
        aimZ: stick.aimZ,
      };
    }
    return this.keyboard(index);
  }

  private keyboard(index: 0 | 1): PlayerInput {
    const bind = BINDS[index];
    let x = 0;
    let z = 0;
    if (this.held(bind.up)) z += 1;
    if (this.held(bind.down)) z -= 1;
    // Camera sits on the south and looks north, so screen-right is world −X.
    if (this.held(bind.left)) x += 1;
    if (this.held(bind.right)) x -= 1;
    const length = Math.hypot(x, z);
    if (length > 0) {
      x /= length;
      z /= length;
    }
    const input = idlePlayerInput();
    input.moveX = x;
    input.moveZ = z;
    input.catch = this.held(bind.catch);
    return input;
  }

  private held(codes: string[]): boolean {
    return codes.some((code) => this.down.has(code));
  }
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable;
}

interface StickRead {
  used: boolean;
  moveX: number;
  moveZ: number;
  catch: boolean;
  aimActive: boolean;
  aimX: number;
  aimZ: number;
}

function readPads(): [Gamepad | null, Gamepad | null] {
  const pads = navigator.getGamepads?.() ?? [];
  const connected = [...pads].filter((pad): pad is Gamepad => !!pad && pad.connected);
  return [connected[0] ?? null, connected[1] ?? null];
}

function readStick(pad: Gamepad): StickRead {
  const move = axis(pad.axes[0] ?? 0, pad.axes[1] ?? 0);
  const aim = axis(pad.axes[2] ?? 0, pad.axes[3] ?? 0);
  const buttons = pad.buttons ?? [];
  const catchHeld =
    (buttons[7]?.pressed ?? false) ||
    (buttons[7]?.value ?? 0) > 0.45 ||
    (buttons[5]?.pressed ?? false) ||
    (buttons[0]?.pressed ?? false);
  return {
    used: move.active || aim.active || catchHeld,
    moveX: -move.x,
    moveZ: -move.y,
    catch: catchHeld,
    aimActive: aim.active,
    aimX: -aim.x,
    aimZ: -aim.y,
  };
}

function axis(x: number, y: number): { x: number; y: number; active: boolean } {
  const magnitude = Math.hypot(x, y);
  if (magnitude < 0.18) return { x: 0, y: 0, active: false };
  const scaled = (magnitude - 0.18) / 0.82;
  return { x: (x / magnitude) * scaled, y: (y / magnitude) * scaled, active: true };
}
