import { roomDef } from '../game/simulation/world';
import type { SimEvent, WorldState } from '../game/simulation/types';

export interface HudView {
  world: WorldState;
  title: boolean;
  paused: boolean;
  muted: boolean;
  hold: number;
  toasts: Array<{ text: string; x: number; y: number }>;
}

export class Hud {
  private readonly roomName: HTMLElement;
  private readonly roomBrief: HTMLElement;
  private readonly meter: HTMLElement;
  private readonly hint: HTMLElement;
  private readonly hold: HTMLElement;
  private readonly mute: HTMLButtonElement;
  private readonly cover: HTMLElement;
  private readonly toasts: HTMLElement;
  private coverKey = '';

  constructor(root: HTMLElement, actions: { start: () => void; restart: () => void; mute: () => void }) {
    root.innerHTML = `
      <section class="plate room">
        <div class="kicker">Return to Sender</div>
        <h1></h1>
        <p></p>
      </section>
      <section class="plate parcel">
        <div class="seal" aria-hidden="true"></div>
        <div>
          <small>Узел</small>
          <div class="meter"><span></span></div>
        </div>
      </section>
      <div class="help left"><div><b>Рук</b><br>WASD · перехват F</div></div>
      <div class="help right"><div><b>Весп</b><br>Стрелки · перехват Right Shift</div></div>
      <div class="hint"></div>
      <div class="toasts"></div>
      <div class="hold"></div>
      <button class="mute" type="button">Звук</button>
      <div class="cover"></div>
    `;
    this.roomName = root.querySelector('.room h1') as HTMLElement;
    this.roomBrief = root.querySelector('.room p') as HTMLElement;
    this.meter = root.querySelector('.meter span') as HTMLElement;
    this.hint = root.querySelector('.hint') as HTMLElement;
    this.hold = root.querySelector('.hold') as HTMLElement;
    this.mute = root.querySelector('.mute') as HTMLButtonElement;
    this.cover = root.querySelector('.cover') as HTMLElement;
    this.toasts = root.querySelector('.toasts') as HTMLElement;
    this.mute.addEventListener('click', () => actions.mute());
    this.cover.addEventListener('click', (event) => {
      const button = (event.target as HTMLElement).closest('button');
      if (!button) return;
      if (button.dataset.action === 'start') actions.start();
      if (button.dataset.action === 'restart') actions.restart();
    });
  }

  render(view: HudView): void {
    const room = roomDef(view.world.roomIndex);
    this.roomName.textContent = room.name;
    this.roomBrief.textContent = room.brief;
    const ratio = Math.max(0, view.world.core.hp / view.world.core.maxHp);
    this.meter.style.transform = `scaleX(${ratio})`;
    this.hint.textContent = hintFor(view.world.tutorial, view.title);
    this.hold.classList.toggle('show', view.hold > 0.05 && view.world.mode === 'playing');
    this.hold.style.setProperty('--p', String(Math.min(1, view.hold / 0.7) * 100));
    this.mute.textContent = view.muted ? 'Звук выкл' : 'Звук';
    this.toasts.innerHTML = view.toasts
      .map((toast) => `<div class="toast" style="left:${toast.x}px;top:${toast.y}px">${escapeHtml(toast.text)}</div>`)
      .join('');
    const coverKey = view.title ? 'title' : view.paused && view.world.mode === 'playing' ? 'pause' : view.world.mode;
    if (coverKey !== this.coverKey) {
      this.coverKey = coverKey;
      this.cover.innerHTML = coverFor(view);
      this.cover.style.display = this.cover.innerHTML ? 'flex' : 'none';
    }
  }
}

function hintFor(tutorial: number, title: boolean): string {
  if (title) return '';
  if (tutorial <= 0) return 'Встань на пути снаряда и удерживай перехват. Он вылетит из напарника.';
  if (tutorial === 1) return 'Двигайся, чтобы целиться. Отпусти перехват — и сможешь повернуться.';
  if (tutorial === 2) return 'Катушка на краю стола даёт слабые заряды, если враги уже молчат.';
  return '';
}

function coverFor(view: HudView): string {
  if (view.title) {
    return `<div class="card">
      <h2>Return to Sender</h2>
      <p>Двое на грязном столе. Связанные перчатки: пойманное одним вылетает из другого.</p>
      <p>Каждый из вас — оружие напарника. Держите узел.</p>
      <div class="keys">Рук: WASD и F · Весп: стрелки и правый Shift<br>Пауза Esc · заново удерживайте R</div>
      <button class="wax" type="button" data-action="start">Начать</button>
    </div>`;
  }
  if (view.paused && view.world.mode === 'playing') {
    return `<div class="card"><h2>Пауза</h2><p>Узел ещё держится.</p><div class="keys">Esc — продолжить</div></div>`;
  }
  if (view.world.mode === 'victory') {
    return `<div class="card"><h2>Узел удержан</h2><p>Чужие заряды вернулись назад.</p><button class="wax" type="button" data-action="restart">Ещё раз</button></div>`;
  }
  if (view.world.mode === 'defeat') {
    return `<div class="card"><h2>Узел погас</h2><p>Стол остался без сердца.</p><button class="wax" type="button" data-action="restart">Сначала</button></div>`;
  }
  return '';
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char);
}

export function toastText(event: SimEvent): string | null {
  if (event.type === 'catch-failed') {
    if (event.reason === 'charge') return 'Нет заряда';
    if (event.reason === 'slot') return 'Напарник занят';
    return 'Отпусти и поймай снова';
  }
  if (event.type === 'release' && event.combo > 1) return event.combo >= 5 ? '×2' : 'сильнее';
  if (event.type === 'impact' && event.blocked) return 'Щит';
  return null;
}
