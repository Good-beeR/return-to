import { expect, test, type Page } from '@playwright/test';

interface Snap {
  mode: string;
  title: boolean;
  paused: boolean;
  room: number;
  time: number;
  coreHp: number;
  players: Array<{ x: number; z: number; facingX: number; facingZ: number; slot: string | null }>;
  projectiles: Array<{ faction: string; x: number; z: number; vx: number; vz: number }>;
  enemies: Array<{ hp: number; archetype: string }>;
  fps: number;
}

async function snap(page: Page): Promise<Snap> {
  return page.evaluate(() => (window as unknown as { __RTS__: { snapshot: () => Snap } }).__RTS__.snapshot());
}

test('boots in WebGL, takes input from both players, pauses and restarts', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });

  await page.goto('/?debug=1');
  await page.waitForFunction(() => {
    const canvas = document.querySelector('canvas');
    return !!canvas && canvas.width > 0 && !!(window as unknown as { __RTS__?: { gl?: boolean } }).__RTS__?.gl;
  });

  await page.getByRole('button', { name: 'Начать' }).click();
  await page.waitForFunction(() => (window as unknown as { __RTS__: { snapshot: () => Snap } }).__RTS__.snapshot().title === false);

  const before = await snap(page);
  await page.keyboard.down('KeyW');
  await page.keyboard.down('ArrowRight');
  await page.waitForTimeout(400);
  await page.keyboard.up('KeyW');
  await page.keyboard.up('ArrowRight');
  const moved = await snap(page);
  expect(moved.players[0].z).toBeGreaterThan(before.players[0].z + 0.4);
  expect(moved.players[1].x).toBeLessThan(before.players[1].x - 0.4);

  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: 'Пауза' })).toBeVisible();
  const paused = await snap(page);
  expect(paused.paused).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { name: 'Пауза' })).toBeHidden();

  await page.setViewportSize({ width: 900, height: 600 });
  const canvas = page.locator('canvas');
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  expect(box && box.width).toBeGreaterThan(800);

  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(page.getByRole('heading', { name: 'Пауза' })).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));

  await page.keyboard.down('KeyR');
  await page.waitForTimeout(900);
  await page.keyboard.up('KeyR');
  await page.waitForFunction(() => {
    const state = (window as unknown as { __RTS__: { snapshot: () => Snap } }).__RTS__.snapshot();
    return state.room === 0 && state.coreHp === 100 && state.time < 2;
  });

  const stats = await page.evaluate(() => (window as unknown as { __RTS__: { stats: () => { calls: number } } }).__RTS__.stats());
  expect(stats.calls).toBeGreaterThan(0);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('returns a caught shot through the partner', async ({ page }) => {
  await page.goto('/?debug=1');
  await page.getByRole('button', { name: 'Начать' }).click();

  const caught = await page.evaluate(async () => {
    const api = (window as unknown as { __RTS__: { snapshot: () => Snap } }).__RTS__;
    const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    const key = (code: string, down: boolean) => {
      window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, bubbles: true }));
    };
    const releaseMove = () => {
      key('KeyW', false);
      key('KeyA', false);
      key('KeyS', false);
      key('KeyD', false);
    };
    for (let i = 0; i < 1400; i++) {
      const state = api.snapshot();
      if (state.mode !== 'playing') return { ok: false, reason: state.mode };
      if (state.players[0].slot || state.players[1].slot) {
        releaseMove();
        key('KeyF', false);
        return { ok: true, slot: state.players[1].slot ?? state.players[0].slot, room: state.room };
      }
      const orb = state.projectiles.find((projectile) => projectile.faction !== 'friendly');
      const catcher = state.players[0];
      if (!orb) {
        key('KeyW', true);
        key('KeyF', false);
        await sleep(16);
        continue;
      }
      const speed = Math.hypot(orb.vx, orb.vz) || 1;
      const faceX = -orb.vx / speed;
      const faceZ = -orb.vz / speed;
      const standX = orb.x - faceX * 1.15;
      const standZ = orb.z - faceZ * 1.15;
      const dx = standX - catcher.x;
      const dz = standZ - catcher.z;
      const distance = Math.hypot(dx, dz);
      const aligned = catcher.facingX * faceX + catcher.facingZ * faceZ > 0.75;
      releaseMove();
      if (distance > 0.4) {
        key('KeyA', dx > 0.15);
        key('KeyD', dx < -0.15);
        key('KeyW', dz > 0.15);
        key('KeyS', dz < -0.15);
        key('KeyF', false);
      } else if (!aligned) {
        key('KeyA', faceX > 0.4);
        key('KeyD', faceX < -0.4);
        key('KeyW', faceZ > 0.4);
        key('KeyS', faceZ < -0.4);
        key('KeyF', false);
      } else {
        key('KeyF', true);
      }
      await sleep(16);
    }
    return { ok: false, reason: 'timeout', time: api.snapshot().time };
  });

  expect(caught.ok, JSON.stringify(caught)).toBe(true);
});
