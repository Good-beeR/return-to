import { BOMB, PLAYER, SHIELD } from '../config/balance';
import { circleHitsCircle, norm } from './math';
import type { Enemy, Player, SimEvent, WorldState } from './types';

export function damageCore(world: WorldState, amount: number, events: SimEvent[]): void {
  if (amount <= 0 || world.core.hp <= 0) return;
  world.core.hp = Math.max(0, world.core.hp - amount);
  events.push({ type: 'core-hit' });
  if (world.core.hp <= 0) {
    world.mode = 'defeat';
    events.push({ type: 'defeat' });
  }
}

export function stunPlayer(player: Player, knockX: number, knockZ: number, events: SimEvent[]): void {
  if (player.stunImmune > 0) return;
  player.stun = PLAYER.stunDuration;
  player.stunImmune = PLAYER.stunImmunity;
  player.knockX = knockX;
  player.knockZ = knockZ;
  player.catchHeld = false;
  events.push({ type: 'stun', playerId: player.id });
}

export function hurtEnemy(world: WorldState, enemy: Enemy, damage: number, events: SimEvent[]): void {
  if (enemy.hp <= 0 || damage <= 0) return;
  enemy.hp = Math.max(0, enemy.hp - damage);
  events.push({ type: 'enemy-hit', id: enemy.id, blocked: false });
  if (enemy.hp <= 0) {
    enemy.dying = 0.45;
    events.push({ type: 'enemy-killed', id: enemy.id, archetype: enemy.archetype });
    if (world.tutorial < 2) world.tutorial = 2;
  }
}

/** Front arc blocks. Open guard does not. Side and back are always open. */
export function shieldBlocks(enemy: Enemy, hitX: number, hitZ: number): boolean {
  if (enemy.archetype !== 'shield' || enemy.guard === 'open' || enemy.hp <= 0) return false;
  const incoming = norm(hitX - enemy.x, hitZ - enemy.z);
  if (!incoming) return true;
  const facing = incoming.x * enemy.facingX + incoming.z * enemy.facingZ;
  return facing >= Math.cos(SHIELD.halfAngle);
}

/**
 * One explosion, one application.
 * Friendly blasts hurt enemies only. Hostile blasts hurt the core and stun heroes.
 */
export function explode(
  world: WorldState,
  x: number,
  z: number,
  friendly: boolean,
  damage: number,
  events: SimEvent[],
): void {
  events.push({ type: 'explosion', x, z, friendly, radius: BOMB.blastRadius });
  if (friendly) {
    for (const enemy of world.enemies) {
      if (enemy.hp <= 0) continue;
      if (!circleHitsCircle(x, z, BOMB.blastRadius, enemy.x, enemy.z, enemy.radius)) continue;
      hurtEnemy(world, enemy, damage, events);
    }
    return;
  }
  if (circleHitsCircle(x, z, BOMB.blastRadius, world.core.x, world.core.z, world.core.radius)) {
    damageCore(world, damage, events);
  }
  for (const player of world.players) {
    if (!circleHitsCircle(x, z, BOMB.blastRadius, player.x, player.z, player.radius)) continue;
    const away = norm(player.x - x, player.z - z) ?? { x: 0, z: 1 };
    stunPlayer(player, away.x * PLAYER.knockSpeed, away.z * PLAYER.knockSpeed, events);
  }
}
