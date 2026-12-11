import { describe, expect, it } from 'vitest';
import { CORE, FIXED_DT, PLAYER, SHIELD } from '../../src/game/config/balance';
import {
  createArena,
  createWorld,
  idleInput,
  idlePlayerInput,
  loadRoom,
  restartSession,
  spawnEnemy,
  spawnProjectile,
  stepWorld,
  type InputFrame,
  type PlayerInput,
  type SimEvent,
  type WorldState,
} from '../../src/game/simulation/index';

function command(partial: Partial<PlayerInput> = {}): PlayerInput {
  return { ...idlePlayerInput(), ...partial };
}

function both(a: Partial<PlayerInput> = {}, b: Partial<PlayerInput> = {}): InputFrame {
  return { players: [command(a), command(b)] };
}

function frames(world: WorldState, count: number, input: InputFrame = idleInput()): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < count; i++) events.push(...stepWorld(world, input));
  return events;
}

function armCatch(world: WorldState): void {
  world.players[0].x = 0;
  world.players[0].z = 0;
  world.players[0].facingX = 0;
  world.players[0].facingZ = 1;
  world.players[0].chargeCd = 0;
  world.players[0].slot = null;
  world.players[1].x = 4;
  world.players[1].z = -4;
  world.players[1].slot = null;
}

describe('portal rules', () => {
  it('catches a projectile inside the sector and hands it to the partner', () => {
    const world = createArena();
    armCatch(world);
    spawnProjectile(world, {
      kind: 'orb',
      faction: 'hostile',
      origin: 'enemy',
      x: 0,
      z: 1.45,
      vx: 0,
      vz: -6,
      radius: 0.22,
      enemyDamage: 15,
      coreDamage: 7,
      lifetime: 5,
    });
    const events = stepWorld(world, both({ catch: true }));
    expect(events.some((event) => event.type === 'catch' && event.playerId === 0)).toBe(true);
    expect(world.projectiles).toHaveLength(0);
    expect(world.players[1].slot?.kind).toBe('orb');
    expect(world.players[1].slot?.combo).toBe(1);
    expect(world.players[1].slot?.multiplier).toBe(1);
    expect(world.players[0].chargeCd).toBeCloseTo(PLAYER.chargeCooldown, 5);
    expect(world.players[0].slot).toBeNull();
  });

  it('does not catch a projectile outside the sector', () => {
    const world = createArena();
    armCatch(world);
    spawnProjectile(world, {
      kind: 'orb',
      faction: 'hostile',
      origin: 'enemy',
      x: 3.2,
      z: 1.2,
      vx: 0,
      vz: -6,
      radius: 0.22,
      enemyDamage: 15,
      coreDamage: 7,
      lifetime: 5,
    });
    stepWorld(world, both({ catch: true }));
    expect(world.projectiles).toHaveLength(1);
    expect(world.players[1].slot).toBeNull();
    expect(world.players[0].chargeCd).toBe(0);
  });

  it('does not spend charge when the device is recharging', () => {
    const world = createArena();
    armCatch(world);
    world.players[0].chargeCd = 0.5;
    spawnProjectile(world, {
      kind: 'orb',
      faction: 'hostile',
      origin: 'enemy',
      x: 0,
      z: 1.45,
      vx: 0,
      vz: -6,
      radius: 0.22,
      enemyDamage: 15,
      coreDamage: 7,
      lifetime: 5,
    });
    const events = stepWorld(world, both({ catch: true }));
    expect(world.projectiles).toHaveLength(1);
    expect(world.players[0].chargeCd).toBeCloseTo(0.5 - FIXED_DT, 5);
    expect(events.some((event) => event.type === 'catch-failed' && event.reason === 'charge')).toBe(true);
  });

  it('does not catch or spend charge when the partner slot is full', () => {
    const world = createArena();
    armCatch(world);
    world.players[1].slot = {
      projectileId: 9,
      kind: 'orb',
      origin: 'enemy',
      enemyDamage: 15,
      multiplier: 1,
      combo: 1,
      timer: 2,
      pierce: 0,
    };
    spawnProjectile(world, {
      kind: 'bomb',
      faction: 'hostile',
      origin: 'enemy',
      x: 0,
      z: 1.45,
      vx: 0,
      vz: -4,
      radius: 0.32,
      enemyDamage: 28,
      coreDamage: 16,
      lifetime: 5,
    });
    const events = stepWorld(world, both({ catch: true }));
    expect(world.projectiles.some((projectile) => projectile.kind === 'bomb')).toBe(true);
    expect(world.players[0].chargeCd).toBe(0);
    expect(world.players[1].slot?.projectileId).toBe(9);
    expect(events.some((event) => event.type === 'catch-failed' && event.reason === 'slot')).toBe(true);
  });

  it('lets only one player catch when both portals claim the same projectile', () => {
    const world = createArena();
    world.players[0].x = -0.45;
    world.players[0].z = -1;
    world.players[0].facingX = 0;
    world.players[0].facingZ = 1;
    world.players[1].x = 0.45;
    world.players[1].z = -1;
    world.players[1].facingX = 0;
    world.players[1].facingZ = 1;
    spawnProjectile(world, {
      kind: 'orb',
      faction: 'hostile',
      origin: 'enemy',
      x: 0,
      z: 0.35,
      vx: 0,
      vz: -7,
      radius: 0.22,
      enemyDamage: 15,
      coreDamage: 7,
      lifetime: 5,
    });
    const events = stepWorld(world, both({ catch: true }, { catch: true }));
    const catches = events.filter((event) => event.type === 'catch');
    expect(catches).toHaveLength(1);
    expect(catches[0]).toMatchObject({ type: 'catch', playerId: 0 });
    expect(world.projectiles).toHaveLength(0);
    expect(world.players[1].slot).not.toBeNull();
    expect(world.players[0].slot).toBeNull();
    expect(world.players[0].chargeCd).toBeGreaterThan(0);
    expect(world.players[1].chargeCd).toBe(0);
  });

  it('exchanges two projectiles at once and keeps their kinds', () => {
    const world = createArena();
    world.players[0].x = -3;
    world.players[0].z = 0;
    world.players[0].facingX = 0;
    world.players[0].facingZ = 1;
    world.players[1].x = 3;
    world.players[1].z = 0;
    world.players[1].facingX = 0;
    world.players[1].facingZ = 1;
    spawnProjectile(world, {
      kind: 'orb',
      faction: 'hostile',
      origin: 'enemy',
      x: -3,
      z: 1.45,
      vx: 0,
      vz: -6,
      radius: 0.22,
      enemyDamage: 15,
      coreDamage: 7,
      lifetime: 5,
    });
    spawnProjectile(world, {
      kind: 'bomb',
      faction: 'hostile',
      origin: 'enemy',
      x: 3,
      z: 1.45,
      vx: 0,
      vz: -4,
      radius: 0.32,
      enemyDamage: 28,
      coreDamage: 16,
      lifetime: 5,
    });
    stepWorld(world, both({ catch: true }, { catch: true }));
    expect(world.projectiles).toHaveLength(0);
    expect(world.players[1].slot?.kind).toBe('orb');
    expect(world.players[0].slot?.kind).toBe('bomb');
    expect(world.players[0].slot?.enemyDamage).toBe(28);
    expect(world.players[1].slot?.enemyDamage).toBe(15);
  });

  it('releases along the facing chosen on the release step', () => {
    const world = createArena();
    const player = world.players[0];
    player.x = 0;
    player.z = 0;
    player.facingX = 1;
    player.facingZ = 0;
    player.slot = {
      projectileId: 40,
      kind: 'bomb',
      origin: 'enemy',
      enemyDamage: 28,
      multiplier: 1,
      combo: 1,
      timer: FIXED_DT,
      pierce: 0,
    };
    stepWorld(world, both({ moveX: 0, moveZ: 1 }));
    const shot = world.projectiles.find((projectile) => projectile.id === 40);
    expect(shot?.kind).toBe('bomb');
    expect(shot?.faction).toBe('friendly');
    expect(shot?.vz ?? 0).toBeGreaterThan(2);
    expect(Math.abs(shot?.vx ?? 1)).toBeLessThan(0.5);
    expect(player.slot).toBeNull();
  });

  it('does not release through a wall', () => {
    const world = createArena();
    const player = world.players[0];
    player.x = 0;
    player.z = 0;
    player.facingX = 1;
    player.facingZ = 0;
    player.slot = {
      projectileId: 41,
      kind: 'orb',
      origin: 'enemy',
      enemyDamage: 15,
      multiplier: 1,
      combo: 1,
      timer: FIXED_DT,
      pierce: 0,
    };
    world.obstacles.push({
      id: 900,
      minX: 0.48,
      maxX: 1.2,
      minZ: -2,
      maxZ: 2,
      height: 1.2,
      blocksMovement: true,
      blocksShots: true,
      destructible: false,
      style: 'block',
    });
    const events = stepWorld(world);
    expect(world.projectiles.some((projectile) => projectile.x > 0.7)).toBe(false);
    expect(events.some((event) => event.type === 'fizzle')).toBe(true);
  });

  it('does not let the releasing player instantly catch their own shot', () => {
    const world = createArena();
    world.players[0].x = 0;
    world.players[0].z = 0;
    world.players[0].facingX = 0;
    world.players[0].facingZ = 1;
    world.players[0].slot = {
      projectileId: 42,
      kind: 'orb',
      origin: 'enemy',
      enemyDamage: 15,
      multiplier: 1,
      combo: 1,
      timer: FIXED_DT,
      pierce: 0,
    };
    world.players[1].x = 0;
    world.players[1].z = 1.15;
    world.players[1].facingX = 0;
    world.players[1].facingZ = -1;
    frames(world, 20, both({ catch: true }, { catch: true }));
    expect(world.players[0].slot).toBeNull();
    expect(world.players[1].slot).toBeNull();
  });

  it('allows a re-catch only after the shot has traveled and the button is renewed', () => {
    const world = createArena();
    armCatch(world);
    const shot = spawnProjectile(world, {
      kind: 'orb',
      faction: 'friendly',
      origin: 'enemy',
      x: 0,
      z: 1.45,
      vx: 0,
      vz: -6,
      radius: 0.22,
      enemyDamage: 15,
      coreDamage: 0,
      multiplier: 1,
      combo: 1,
      armDistance: 0,
      lifetime: 5,
    });
    world.players[0].holdCaught.push(shot.id);
    stepWorld(world, both({ catch: true }));
    expect(world.players[1].slot).toBeNull();
    expect(world.projectiles).toHaveLength(1);

    stepWorld(world, both({ catch: false }));
    expect(world.players[0].holdCaught).toHaveLength(0);
    stepWorld(world, both({ catch: true }));
    expect(world.players[1].slot?.multiplier).toBeCloseTo(1.25, 5);
    expect(world.players[1].slot?.combo).toBe(2);
  });

  it('caps repeated amplification at x2', () => {
    const world = createArena();
    armCatch(world);
    spawnProjectile(world, {
      kind: 'orb',
      faction: 'friendly',
      origin: 'enemy',
      x: 0,
      z: 1.45,
      vx: 0,
      vz: -6,
      radius: 0.22,
      enemyDamage: 15,
      coreDamage: 0,
      multiplier: 1.8,
      combo: 4,
      armDistance: 0,
      lifetime: 5,
    });
    stepWorld(world, both({ catch: true }));
    expect(world.players[1].slot?.multiplier).toBe(2);
    expect(world.players[1].slot?.combo).toBe(5);
  });
});

describe('combat rules', () => {
  it('hits a thin wall with a fast projectile', () => {
    const world = createArena();
    world.obstacles.push({
      id: 901,
      minX: 0,
      maxX: 0.05,
      minZ: -4,
      maxZ: 4,
      height: 1,
      blocksMovement: true,
      blocksShots: true,
      destructible: false,
      style: 'block',
    });
    spawnProjectile(world, {
      kind: 'orb',
      faction: 'hostile',
      origin: 'enemy',
      x: -2,
      z: 0,
      vx: 480,
      vz: 0,
      radius: 0.2,
      enemyDamage: 15,
      coreDamage: 7,
      lifetime: 5,
    });
    const events = stepWorld(world);
    expect(world.projectiles.some((projectile) => projectile.x > 0.2)).toBe(false);
    expect(events.some((event) => event.type === 'impact')).toBe(true);
  });

  it('damages only the first enemy along a fast path', () => {
    const world = createArena();
    const first = spawnEnemy(world, { archetype: 'shooter', x: 2, z: 0, facingX: -1, facingZ: 0 });
    const second = spawnEnemy(world, { archetype: 'shooter', x: 5, z: 0, facingX: -1, facingZ: 0 });
    first.state = 'recover';
    first.timer = 30;
    second.state = 'recover';
    second.timer = 30;
    spawnProjectile(world, {
      kind: 'orb',
      faction: 'friendly',
      origin: 'enemy',
      x: -2,
      z: 0,
      vx: 700,
      vz: 0,
      radius: 0.22,
      enemyDamage: 10,
      coreDamage: 0,
      lifetime: 5,
    });
    stepWorld(world);
    expect(first.hp).toBe(first.maxHp - 10);
    expect(second.hp).toBe(second.maxHp);
  });

  it('blocks a shield from the front and takes damage from behind', () => {
    const world = createArena();
    world.players[0].x = 0;
    world.players[0].z = 6;
    world.players[1].x = 0;
    world.players[1].z = 7;
    const shield = spawnEnemy(world, { archetype: 'shield', x: 0, z: 0, facingX: 0, facingZ: 1 });
    spawnProjectile(world, {
      kind: 'orb',
      faction: 'friendly',
      origin: 'enemy',
      x: 0,
      z: 1.7,
      vx: 0,
      vz: -90,
      radius: 0.22,
      enemyDamage: 15,
      coreDamage: 0,
      lifetime: 5,
    });
    stepWorld(world);
    expect(shield.hp).toBe(shield.maxHp);

    spawnProjectile(world, {
      kind: 'orb',
      faction: 'friendly',
      origin: 'enemy',
      x: 0,
      z: -1.7,
      vx: 0,
      vz: 90,
      radius: 0.22,
      enemyDamage: 15,
      coreDamage: 0,
      lifetime: 5,
    });
    stepWorld(world);
    expect(shield.hp).toBe(shield.maxHp - 15);
  });

  it('lets an open shield take a frontal hit', () => {
    const world = createArena();
    world.players[0].x = 0;
    world.players[0].z = 6;
    const shield = spawnEnemy(world, { archetype: 'shield', x: 0, z: 0, facingX: 0, facingZ: 1 });
    shield.guardPhase = SHIELD.guardOpenAt + 0.1;
    spawnProjectile(world, {
      kind: 'orb',
      faction: 'friendly',
      origin: 'enemy',
      x: 0,
      z: 1.7,
      vx: 0,
      vz: -90,
      radius: 0.22,
      enemyDamage: 15,
      coreDamage: 0,
      lifetime: 5,
    });
    stepWorld(world);
    expect(shield.guard).toBe('open');
    expect(shield.hp).toBe(shield.maxHp - 15);
  });

  it('applies bomb damage once per enemy and can hit several', () => {
    const world = createArena();
    const left = spawnEnemy(world, { archetype: 'shooter', x: 0, z: 0, facingX: 0, facingZ: -1 });
    const right = spawnEnemy(world, { archetype: 'shooter', x: 1.3, z: 0, facingX: 0, facingZ: -1 });
    const far = spawnEnemy(world, { archetype: 'shooter', x: 6, z: 0, facingX: 0, facingZ: -1 });
    for (const enemy of [left, right, far]) {
      enemy.state = 'recover';
      enemy.timer = 30;
    }
    const coreHp = world.core.hp;
    spawnProjectile(world, {
      kind: 'bomb',
      faction: 'friendly',
      origin: 'enemy',
      x: 0,
      z: 0,
      vx: 0,
      vz: 0,
      radius: 0.32,
      enemyDamage: 10,
      coreDamage: 50,
      lifetime: 5,
    });
    const events = stepWorld(world);
    expect(left.hp).toBe(left.maxHp - 10);
    expect(right.hp).toBe(right.maxHp - 10);
    expect(far.hp).toBe(far.maxHp);
    expect(world.core.hp).toBe(coreHp);
    expect(world.players.every((player) => player.stun === 0)).toBe(true);
    expect(events.filter((event) => event.type === 'explosion')).toHaveLength(1);
  });

  it('does not let redirected projectiles hurt heroes or the core', () => {
    const world = createArena();
    world.core.x = 0;
    world.core.z = 0;
    world.players[0].x = 0;
    world.players[0].z = -0.2;
    const hp = world.core.hp;
    spawnProjectile(world, {
      kind: 'orb',
      faction: 'friendly',
      origin: 'enemy',
      x: 0,
      z: -3,
      vx: 0,
      vz: 12,
      radius: 0.22,
      enemyDamage: 15,
      coreDamage: 40,
      lifetime: 5,
    });
    frames(world, 40);
    expect(world.core.hp).toBe(hp);
    expect(world.players[0].stun).toBe(0);
  });

  it('does not let a hostile shot damage enemies it passes through', () => {
    const world = createArena();
    const enemy = spawnEnemy(world, { archetype: 'shooter', x: 0, z: 0, facingX: 0, facingZ: 1 });
    enemy.state = 'recover';
    enemy.timer = 30;
    spawnProjectile(world, {
      kind: 'orb',
      faction: 'hostile',
      origin: 'enemy',
      x: 0,
      z: -3,
      vx: 0,
      vz: 10,
      radius: 0.22,
      enemyDamage: 15,
      coreDamage: 0,
      lifetime: 5,
    });
    frames(world, 40);
    expect(enemy.hp).toBe(enemy.maxHp);
  });
});

describe('economy and session', () => {
  it('spawns reserve orbs that do not hurt anyone until redirected', () => {
    const world = createArena();
    world.emitter.enabled = true;
    world.emitter.x = 0;
    world.emitter.z = 0;
    world.emitter.dirX = 1;
    world.emitter.dirZ = 0;
    world.emitter.timer = 0.02;
    const enemy = spawnEnemy(world, { archetype: 'shooter', x: 2.4, z: 0, facingX: -1, facingZ: 0 });
    enemy.state = 'recover';
    enemy.timer = 30;
    const coreHp = world.core.hp;
    frames(world, 100);
    expect(world.projectiles.some((projectile) => projectile.origin === 'emitter' && projectile.faction === 'neutral')).toBe(
      true,
    );
    expect(enemy.hp).toBe(enemy.maxHp);
    expect(world.core.hp).toBe(coreHp);
  });

  it('can destroy a lone shield with reserve orbs', () => {
    const world = createArena();
    world.core.x = 8;
    world.core.z = -8;
    world.emitter.enabled = true;
    world.emitter.x = -4.2;
    world.emitter.z = -3;
    world.emitter.dirX = 1;
    world.emitter.dirZ = 0;
    world.emitter.timer = 0.15;
    const shield = spawnEnemy(world, { archetype: 'shield', x: 0, z: 0, facingX: 0, facingZ: -1 });
    const start = shield.hp;
    let guard = 0;
    while (world.time < 55 && shield.hp > 0 && world.core.hp > 0 && guard++ < 4000) {
      stepWorld(world, loneShieldInput(world));
    }
    expect(shield.hp).toBeLessThan(start);
    expect(shield.hp).toBe(0);
    expect(world.core.hp).toBeGreaterThan(0);
  });

  it('ends the campaign in victory when the last room is clear', () => {
    const world = createWorld();
    loadRoom(world, 2, 80);
    for (const enemy of [...world.enemies]) {
      spawnProjectile(world, {
        kind: 'bomb',
        faction: 'friendly',
        origin: 'enemy',
        x: enemy.x,
        z: enemy.z,
        vx: 0,
        vz: 0,
        radius: 0.32,
        enemyDamage: 30,
        coreDamage: 0,
        multiplier: 3,
        lifetime: 5,
      });
    }
    const events = stepWorld(world);
    expect(world.enemies.every((enemy) => enemy.hp <= 0)).toBe(true);
    expect(events.some((event) => event.type === 'victory')).toBe(true);
    expect(world.mode).toBe('victory');
    expect(stepWorld(world)).toHaveLength(0);
  });

  it('ends in defeat when the core is destroyed', () => {
    const world = createWorld();
    world.core.hp = 12;
    spawnProjectile(world, {
      kind: 'bomb',
      faction: 'hostile',
      origin: 'enemy',
      x: world.core.x,
      z: world.core.z,
      vx: 0,
      vz: 0,
      radius: 0.32,
      enemyDamage: 28,
      coreDamage: 16,
      lifetime: 5,
    });
    const events = stepWorld(world);
    expect(world.core.hp).toBe(0);
    expect(world.mode).toBe('defeat');
    expect(events.some((event) => event.type === 'defeat')).toBe(true);
  });

  it('resets a session without carrying projectiles, charges, or room progress', () => {
    const dirty = createWorld();
    dirty.core.hp = 4;
    dirty.players[0].x = 3;
    dirty.players[0].chargeCd = 1;
    dirty.players[0].holdCaught.push(3);
    dirty.tutorial = 2;
    spawnProjectile(dirty, {
      kind: 'orb',
      faction: 'hostile',
      origin: 'enemy',
      x: 1,
      z: 1,
      vx: 1,
      vz: 0,
      radius: 0.22,
      enemyDamage: 15,
      coreDamage: 7,
      lifetime: 5,
    });
    frames(dirty, 10);
    const restarted = restartSession(dirty);
    expect(JSON.stringify(restarted)).toBe(JSON.stringify(createWorld(dirty.seed)));
    expect(restarted.projectiles).toHaveLength(0);
    expect(restarted.core.hp).toBe(CORE.maxHp);
    expect(restarted.roomIndex).toBe(0);
    expect(restarted.players[0].chargeCd).toBe(0);
    expect(restarted.mode).toBe('playing');
  });

  it('normalizes diagonal movement and slows a player who is catching', () => {
    const moving = createArena();
    moving.players[0].x = 0;
    moving.players[0].z = 0;
    moving.players[1].x = 8;
    moving.players[1].z = -8;
    frames(moving, 60, both({ moveX: 1, moveZ: 1 }));
    const distance = Math.hypot(moving.players[0].x, moving.players[0].z);
    expect(distance).toBeGreaterThan(PLAYER.speed * 0.9);
    expect(distance).toBeLessThan(PLAYER.speed * 1.1);

    const catching = createArena();
    catching.players[0].x = 0;
    catching.players[0].z = 0;
    catching.players[1].x = 8;
    catching.players[1].z = -8;
    frames(catching, 60, both({ moveX: 1, catch: true }));
    expect(catching.players[0].x).toBeGreaterThan(PLAYER.speed * PLAYER.catchSpeedMul * 0.85);
    expect(catching.players[0].x).toBeLessThan(PLAYER.speed * PLAYER.catchSpeedMul * 1.15);
  });
});

function loneShieldInput(world: WorldState): InputFrame {
  const shield = world.enemies.find((enemy) => enemy.hp > 0);
  const catcher = world.players[0];
  const striker = world.players[1];

  // Stand in the eastbound reserve stream, looking west, and take every orb.
  const parkX = -1.35;
  const parkZ = -3;
  let catchMoveX = 0;
  let catchMoveZ = 0;
  let holding = false;
  const parkDx = parkX - catcher.x;
  const parkDz = parkZ - catcher.z;
  const parkDistance = Math.hypot(parkDx, parkDz);
  const facingWest = catcher.facingX * -1 + catcher.facingZ * 0;
  if (parkDistance > 0.18) {
    catchMoveX = parkDx / parkDistance;
    catchMoveZ = parkDz / parkDistance;
  } else if (facingWest < 0.96) {
    catchMoveX = -1;
  } else if (catcher.chargeCd <= 0 && !striker.slot) {
    holding = true;
  }

  let strikeX = 0;
  let strikeZ = 0;
  if (shield) {
    const backX = shield.x - shield.facingX * 2.25;
    const backZ = shield.z - shield.facingZ * 2.25;
    const toShieldX = shield.x - striker.x;
    const toShieldZ = shield.z - striker.z;
    const toShield = Math.hypot(toShieldX, toShieldZ) || 1;
    if (striker.slot) {
      const aligned = striker.facingX * (toShieldX / toShield) + striker.facingZ * (toShieldZ / toShield);
      if (aligned < 0.97) {
        strikeX = toShieldX / toShield;
        strikeZ = toShieldZ / toShield;
      }
    } else {
      const dx = backX - striker.x;
      const dz = backZ - striker.z;
      const distance = Math.hypot(dx, dz);
      if (distance > 0.22) {
        strikeX = dx / distance;
        strikeZ = dz / distance;
      }
    }
  }

  return {
    players: [
      command({ moveX: catchMoveX, moveZ: catchMoveZ, catch: holding }),
      command({ moveX: strikeX, moveZ: strikeZ }),
    ],
  };
}
