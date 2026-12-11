import * as THREE from 'three';
import { PLAYER } from '../game/config/balance';
import type { Enemy, SimEvent, WorldState } from '../game/simulation/types';
import {
  buildBarrel,
  buildBomb,
  buildBomber,
  buildCore,
  buildEmitter,
  buildLumen,
  buildOrb,
  buildPip,
  buildRammer,
  buildShield,
  buildShooter,
  type Rig,
  type RigFlags,
} from './actors';
import { beveledPlate } from './extrude';
import { Geos } from './geos';
import { Materials } from './materials';
import { Contours } from './outline';
import { CLEAR, PAD_Y, PALETTE, PLAY_Y } from './palette';
import { paintMote, paintPoof, paintStar } from './textures';
import { buildCourt, buildObstacle } from './table';

const IDLE: RigFlags = {
  moving: false,
  catching: false,
  windup: 0,
  stunned: false,
  telegraph: 0,
  guardOpen: 0,
  dying: 0,
};

interface Spark {
  mesh: THREE.Mesh;
  life: number;
  max: number;
  vx: number;
  vy: number;
  vz: number;
}

/** A drawn puff of dust, spawned when something lands. */
interface Puff {
  sprite: THREE.Sprite;
  life: number;
  max: number;
  spin: number;
}

/** A drawn impact star. */
interface Star {
  sprite: THREE.Sprite;
  life: number;
  max: number;
}

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.OrthographicCamera;
  private readonly materials: Materials;
  private readonly geos: Geos;
  private readonly contours: Contours;
  private readonly staticRoot = new THREE.Group();
  private readonly players: Rig[];
  private readonly sectors: THREE.Mesh[];
  private readonly aims: THREE.Mesh[];
  private readonly ghosts: THREE.Group[];
  private readonly enemies = new Map<number, Rig>();
  private readonly shots = new Map<number, THREE.Object3D>();
  private readonly core;
  private readonly emitter;
  private readonly key: THREE.DirectionalLight;
  private readonly sparks: Spark[] = [];
  private readonly puffs: Puff[] = [];
  private readonly stars: Star[] = [];
  private readonly sparkGeo: THREE.OctahedronGeometry;
  private readonly poofTex: THREE.CanvasTexture;
  private readonly starTex: THREE.CanvasTexture;
  private readonly moteTex: THREE.CanvasTexture;
  private readonly motes: THREE.Points;
  private readonly moteSeeds: Float32Array;
  private roomIndex = -1;
  private dressKey = '';
  private look = new THREE.Vector3();
  private shake = 0;
  private lastTime = 0;
  private readonly playerYaw = [0, 0];
  private readonly enemyYaw = new Map<number, number>();

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setClearColor(CLEAR, 1);

    this.scene.background = new THREE.Color(CLEAR);
    this.scene.fog = new THREE.Fog(PALETTE.fog, 26, 52);

    this.camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 80);
    this.materials = new Materials();
    this.geos = new Geos();
    this.contours = new Contours(this.materials);
    this.sparkGeo = new THREE.OctahedronGeometry(0.06, 0);
    this.poofTex = paintPoof();
    this.starTex = paintStar();
    this.moteTex = paintMote();
    this.motes = this.buildMotes();
    this.moteSeeds = (this.motes.geometry.getAttribute('position').array as Float32Array).slice();
    this.scene.add(this.motes);

    // Warm key from the north-west, cool bounce from the south, so the
    // banded toon shading has two hues to separate instead of one.
    const hemi = new THREE.HemisphereLight(0xffc98a, 0x1a120c, 0.75);
    const ambient = new THREE.AmbientLight(0x4a3a2a, 0.28);
    this.key = new THREE.DirectionalLight(0xffb878, 2.1);
    this.key.position.set(-9, 17, 7);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    this.key.shadow.bias = -0.0005;
    this.key.shadow.normalBias = 0.04;
    const fill = new THREE.DirectionalLight(0x6a7a9a, 0.5);
    fill.position.set(7, 8, -11);
    const rim = new THREE.DirectionalLight(0xffd76a, 0.34);
    rim.position.set(10, 5, 8);
    this.scene.add(hemi, ambient, this.key, fill, rim, this.key.target);
    this.scene.add(this.staticRoot);

    this.players = [buildPip(this.geos, this.materials, this.contours), buildLumen(this.geos, this.materials, this.contours)];
    this.sectors = [0, 1].map((index) => this.makeSector(index as 0 | 1));
    this.aims = [0, 1].map((index) => this.makeAim(index as 0 | 1));
    this.ghosts = [0, 1].map(() => this.makeGhost());
    for (let i = 0; i < 2; i++) {
      this.scene.add(this.players[i].root);
      this.players[i].root.add(this.sectors[i], this.aims[i], this.ghosts[i]);
    }

    this.core = buildCore(this.geos, this.materials, this.contours);
    this.emitter = buildEmitter(this.geos, this.materials, this.contours);
    this.scene.add(this.core.root, this.emitter.root);
    this.resize();
    if (new URLSearchParams(location.search).has('debug')) {
      (window as unknown as { __scene?: THREE.Scene }).__scene = this.scene;
    }
  }

  resize(): void {
    const canvas = this.renderer.domElement;
    const width = canvas.clientWidth || window.innerWidth;
    const height = canvas.clientHeight || window.innerHeight;
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height, false);
    this.frame(1);
  }

  sync(world: WorldState, alpha: number, events: SimEvent[], time: number): void {
    const dt = Math.min(0.05, Math.max(1 / 120, time - this.lastTime || 1 / 60));
    this.lastTime = time;
    if (this.roomIndex !== world.roomIndex) this.rebuild(world);
    else this.dress(world);
    for (const event of events) {
      if (event.type === 'catch') {
        const player = world.players[event.playerId];
        this.burst(player.x, PLAY_Y + 0.55, player.z, event.playerId === 0 ? this.materials.sparkCyan : this.materials.sparkRed, 4);
        this.poof(player.x, player.z, 1.1);
      } else {
        this.readEvent(event);
      }
    }

    for (let i = 0; i < 2; i++) {
      const player = world.players[i];
      const rig = this.players[i];
      const moved = Math.hypot(player.x - player.prevX, player.z - player.prevZ);
      const x = moved > 2.5 ? player.x : lerp(player.prevX, player.x, alpha);
      const z = moved > 2.5 ? player.z : lerp(player.prevZ, player.z, alpha);
      rig.root.position.set(x, PLAY_Y, z);
      if (moved > 2.5) this.playerYaw[i] = Math.atan2(player.facingX, player.facingZ);
      else this.playerYaw[i] = dampYaw(this.playerYaw[i], Math.atan2(player.facingX, player.facingZ), 12, dt);
      rig.root.rotation.y = this.playerYaw[i];
      const windup = player.slot ? 1 - clamp(player.slot.timer / PLAYER.releaseDelay, 0, 1) : 0;
      rig.tick(time, {
        ...IDLE,
        moving: moved > 0.004,
        catching: player.catchHeld,
        windup,
        stunned: player.stun > 0,
      });
      this.sectors[i].visible = player.catchHeld;
      const sectorMat = this.sectors[i].material as THREE.MeshBasicMaterial;
      sectorMat.opacity = player.chargeCd > 0 ? 0.16 : 0.42 + Math.sin(time * 7) * 0.1;
      const pulse = player.catchHeld ? 1 + Math.sin(time * 8) * 0.06 : 1;
      this.sectors[i].scale.setScalar(pulse);
      const aim = this.aims[i].material as THREE.MeshBasicMaterial;
      this.aims[i].visible = player.catchHeld || player.slot !== null;
      aim.opacity = player.slot ? 0.45 : 0.22;
      this.dressGhost(this.ghosts[i], player.slot?.kind ?? null, windup);
    }

    const alive = new Set<number>();
    for (const enemy of world.enemies) {
      alive.add(enemy.id);
      let rig = this.enemies.get(enemy.id);
      if (!rig) {
        rig = this.enemyRig(enemy);
        this.enemies.set(enemy.id, rig);
        this.scene.add(rig.root);
      }
      const moved = Math.hypot(enemy.x - enemy.prevX, enemy.z - enemy.prevZ);
      const x = moved > 2.5 ? enemy.x : lerp(enemy.prevX, enemy.x, alpha);
      const z = moved > 2.5 ? enemy.z : lerp(enemy.prevZ, enemy.z, alpha);
      rig.root.position.set(x, PLAY_Y, z);
      const targetYaw = Math.atan2(enemy.facingX, enemy.facingZ);
      const yaw = this.enemyYaw.get(enemy.id);
      const nextYaw = yaw === undefined || moved > 2.5 ? targetYaw : dampYaw(yaw, targetYaw, 8, dt);
      this.enemyYaw.set(enemy.id, nextYaw);
      rig.root.rotation.y = nextYaw;
      const telegraph =
        enemy.state === 'telegraph' && enemy.stateDuration > 0 ? 1 - clamp(enemy.timer / enemy.stateDuration, 0, 1) : 0;
      const guardOpen = enemy.guard === 'open' ? 1 : enemy.guard === 'telegraph' ? 0.4 : 0;
      rig.tick(time, {
        ...IDLE,
        moving: moved > 0.01 || enemy.state === 'dash' || enemy.state === 'seek',
        telegraph,
        guardOpen,
        dying: enemy.dying > 0 ? 1 - enemy.dying / 0.45 : 0,
      });
    }
    for (const [id, rig] of this.enemies) {
      if (alive.has(id)) continue;
      this.scene.remove(rig.root);
      this.enemies.delete(id);
      this.enemyYaw.delete(id);
    }

    const shotIds = new Set<number>();
    for (const projectile of world.projectiles) {
      shotIds.add(projectile.id);
      let view = this.shots.get(projectile.id);
      if (!view) {
        view = this.shotMesh(projectile.kind, projectile.faction);
        this.shots.set(projectile.id, view);
        this.scene.add(view);
      }
      const moved = Math.hypot(projectile.x - projectile.prevX, projectile.z - projectile.prevZ);
      const x = moved > 3 ? projectile.x : lerp(projectile.prevX, projectile.x, alpha);
      const z = moved > 3 ? projectile.z : lerp(projectile.prevZ, projectile.z, alpha);
      const y = projectile.kind === 'barrel' ? PLAY_Y + 0.26 : PLAY_Y + 0.34;
      view.position.set(x, y, z);
      view.rotation.set(0, Math.atan2(projectile.vx, projectile.vz), 0);
      const scale = projectile.kind === 'orb' ? 0.9 + (projectile.multiplier - 1) * 0.35 : 1;
      view.scale.setScalar(scale);
      if (projectile.kind === 'barrel') {
        const spin = view.getObjectByName('spin');
        if (spin) spin.rotation.x = projectile.travel * 2.2;
      }
    }
    for (const [id, view] of this.shots) {
      if (shotIds.has(id)) continue;
      this.scene.remove(view);
      this.shots.delete(id);
    }

    this.core.root.position.set(world.core.x, PAD_Y + Math.sin(time * 1.6) * 0.03, world.core.z);
    const pulse = 1 + Math.sin(time * (world.core.hp < 35 ? 8 : 2.2)) * 0.045;
    const health = clamp(world.core.hp / world.core.maxHp, 0, 1);
    this.core.glass.scale.setScalar((0.94 + health * 0.08) * pulse);
    this.core.light.intensity = 0.9 + health * 1.3;

    this.emitter.root.position.set(world.emitter.x, PLAY_Y, world.emitter.z);
    this.emitter.root.rotation.y = Math.atan2(world.emitter.dirX, world.emitter.dirZ);
    this.emitter.root.visible = world.emitter.enabled;
    this.emitter.slit.material = this.materials.emitterSlit;
    this.materials.emitterSlit.emissiveIntensity = 0.55 + Math.sin(time * 5) * 0.2;

    this.contours.tick(time);
    this.tickMotes(time);
    this.tickSparks(1 / 60);
    this.tickPuffs(1 / 60);
    this.tickStars(1 / 60);
    this.shake = Math.max(0, this.shake - 0.01);
    this.frame(1);
  }

  project(x: number, y: number, z: number): { x: number; y: number } | null {
    const vector = new THREE.Vector3(x, y, z).project(this.camera);
    if (vector.z > 1) return null;
    const width = this.renderer.domElement.clientWidth;
    const height = this.renderer.domElement.clientHeight;
    return {
      x: (vector.x * 0.5 + 0.5) * width,
      y: (-vector.y * 0.5 + 0.5) * height,
    };
  }

  stats(): { calls: number; triangles: number; geometries: number; textures: number } {
    const info = this.renderer.info;
    return {
      calls: info.render.calls,
      triangles: info.render.triangles,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
    };
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.sparkGeo.dispose();
    this.poofTex.dispose();
    this.starTex.dispose();
    this.materials.dispose();
    this.geos.dispose();
    this.renderer.dispose();
  }

  private frame(alphaLook: number): void {
    void alphaLook;
    const aspect = (this.renderer.domElement.clientWidth || 1) / (this.renderer.domElement.clientHeight || 1);
    const bounds = this.currentBounds();
    const pitch = (50 * Math.PI) / 180;
    const overhang = 1.45;
    const worldW = bounds.maxX - bounds.minX + overhang * 2;
    const worldD = bounds.maxZ - bounds.minZ + overhang * 2 + 0.6;
    const wallClear = 2.2 * Math.cos(pitch);
    const frustumH = Math.max(worldD * Math.sin(pitch) + wallClear, worldW / Math.max(aspect, 0.4));
    this.camera.top = frustumH / 2;
    this.camera.bottom = -frustumH / 2;
    this.camera.left = (-frustumH * aspect) / 2;
    this.camera.right = (frustumH * aspect) / 2;
    this.camera.updateProjectionMatrix();
    const cx = (bounds.minX + bounds.maxX) / 2 + (Math.random() - 0.5) * this.shake;
    const cz = (bounds.minZ + bounds.maxZ) / 2 + 0.15;
    const dist = 28;
    this.camera.position.set(cx, dist * Math.sin(pitch), cz - dist * Math.cos(pitch));
    this.look.set(cx, 0.35, cz);
    this.camera.lookAt(this.look);
    this.key.position.set(cx - 9, 17, cz + 7);
    this.key.target.position.set(cx, 0, cz);
    this.key.target.updateMatrixWorld();
    const span = Math.max(worldW, worldD);
    const shadow = this.key.shadow.camera;
    shadow.left = -span;
    shadow.right = span;
    shadow.top = span;
    shadow.bottom = -span;
    shadow.near = 2;
    shadow.far = 48;
    shadow.updateProjectionMatrix();
  }

  private bounds = { minX: -8, maxX: 8, minZ: -6, maxZ: 7 };

  private currentBounds(): { minX: number; maxX: number; minZ: number; maxZ: number } {
    return this.bounds;
  }

  private rebuild(world: WorldState): void {
    this.roomIndex = world.roomIndex;
    this.bounds = { ...world.bounds };
    this.dressKey = '';
    this.dress(world);
    for (const rig of this.enemies.values()) this.scene.remove(rig.root);
    this.enemies.clear();
    this.enemyYaw.clear();
    for (const view of this.shots.values()) this.scene.remove(view);
    this.shots.clear();
  }

  private dress(world: WorldState): void {
    const key = `${world.roomIndex}:${world.obstacles.map((obstacle) => obstacle.id).join(',')}`;
    if (key === this.dressKey) return;
    this.dressKey = key;
    for (const child of [...this.staticRoot.children]) this.staticRoot.remove(child);
    this.staticRoot.add(buildCourt(this.geos, this.materials, this.contours, world.bounds));
    for (const obstacle of world.obstacles) {
      this.staticRoot.add(buildObstacle(this.geos, this.materials, this.contours, obstacle));
    }
  }

  /**
   * Dust hanging in the air. Without it the room is a vacuum and the light
   * shafts have nothing to catch. The motes drift slowly and wrap around.
   */
  private buildMotes(): THREE.Points {
    const count = 260;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 22;
      positions[i * 3 + 1] = Math.random() * 5 + 0.2;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 18;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const material = new THREE.PointsMaterial({
      map: this.moteTex,
      size: 0.12,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    return points;
  }

  private tickMotes(time: number): void {
    const positions = this.motes.geometry.getAttribute('position') as THREE.BufferAttribute;
    const array = positions.array as Float32Array;
    for (let i = 0; i < array.length; i += 3) {
      // Slow sideways drift plus a lazy rise; the seeds keep every mote on
      // its own path so the field never pulses in unison.
      const seed = this.moteSeeds[i] * 0.37 + this.moteSeeds[i + 1] * 0.11;
      array[i] = this.moteSeeds[i] + Math.sin(time * 0.22 + seed) * 0.9;
      array[i + 1] = 0.2 + ((this.moteSeeds[i + 1] + time * 0.16) % 5);
      array[i + 2] = this.moteSeeds[i + 2] + Math.cos(time * 0.18 + seed) * 0.7;
    }
    positions.needsUpdate = true;
  }

  private makeSector(index: 0 | 1): THREE.Mesh {
    const mesh = new THREE.Mesh(
      this.geos.sector(PLAYER.catchRange, PLAYER.catchHalfAngle),
      index === 0 ? this.materials.sectorA : this.materials.sectorB,
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = Math.PI / 2;
    mesh.position.set(0, 0.03, PLAYER.deviceOffset);
    mesh.visible = false;
    return mesh;
  }

  private makeAim(index: 0 | 1): THREE.Mesh {
    const mesh = new THREE.Mesh(
      this.geos.extrude('aim', () => beveledPlate(0.028, 0.72, 0.008, 0.006)),
      index === 0 ? this.materials.aimA : this.materials.aimB,
    );
    mesh.position.set(0, 0.06, 0.62);
    mesh.frustumCulled = false;
    return mesh;
  }

  private makeGhost(): THREE.Group {
    const group = new THREE.Group();
    group.position.set(0.04, 0.62, 0.42);
    group.add(buildOrb(this.geos, this.materials, 'friendly'));
    group.add(buildBomb(this.geos, this.materials));
    group.add(buildBarrel(this.geos, this.materials));
    group.visible = false;
    return group;
  }

  private dressGhost(group: THREE.Group, kind: 'orb' | 'bomb' | 'barrel' | null, windup: number): void {
    group.visible = kind !== null;
    if (!kind) return;
    group.scale.setScalar(0.4 + windup * 0.12);
    const names = ['orb', 'bomb', 'barrel'] as const;
    group.children.forEach((child, index) => {
      child.visible = names[index] === kind;
    });
  }

  private enemyRig(enemy: Enemy): Rig {
    switch (enemy.archetype) {
      case 'shooter':
        return buildShooter(this.geos, this.materials, this.contours);
      case 'shield':
        return buildShield(this.geos, this.materials, this.contours);
      case 'bomber':
        return buildBomber(this.geos, this.materials, this.contours);
      case 'rammer':
        return buildRammer(this.geos, this.materials, this.contours);
    }
  }

  private shotMesh(kind: 'orb' | 'bomb' | 'barrel', faction: string): THREE.Object3D {
    if (kind === 'bomb') return buildBomb(this.geos, this.materials);
    if (kind === 'barrel') return buildBarrel(this.geos, this.materials);
    const tone = faction === 'friendly' ? 'friendly' : faction === 'neutral' ? 'neutral' : 'hostile';
    return buildOrb(this.geos, this.materials, tone);
  }

  private readEvent(event: SimEvent): void {
    if (event.type === 'release') {
      this.burst(event.x, PLAY_Y + 0.45, event.z, this.materials.sparkAmber, 4);
      this.star(event.x, event.z, PALETTE.amber, 1.1);
    }
    if (event.type === 'impact') {
      this.burst(event.x, PLAY_Y + 0.36, event.z, event.blocked ? this.materials.sparkDust : this.materials.sparkRed, 3);
      this.poof(event.x, event.z, event.blocked ? 0.9 : 0.7);
    }
    if (event.type === 'explosion') {
      this.burst(event.x, PLAY_Y + 0.4, event.z, this.materials.sparkRed, 8);
      this.poof(event.x, event.z, 2);
      this.star(event.x, event.z, PALETTE.danger, 1.7);
      this.shake = Math.max(this.shake, 0.08);
    }
    if (event.type === 'core-hit') this.shake = Math.max(this.shake, 0.16);
    if (event.type === 'fizzle') {
      this.burst(event.x, PLAY_Y + 0.4, event.z, this.materials.sparkDust, 4);
      this.poof(event.x, event.z, 0.8);
    }
  }

  private burst(x: number, y: number, z: number, material: THREE.Material, count: number): void {
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(this.sparkGeo, material);
      mesh.position.set(x, y, z);
      this.scene.add(mesh);
      this.sparks.push({
        mesh,
        life: 0.16 + Math.random() * 0.08,
        max: 0.24,
        vx: (Math.random() - 0.5) * 1.5,
        vy: 0.25 + Math.random() * 0.4,
        vz: (Math.random() - 0.5) * 1.5,
      });
    }
  }

  /** A drawn dust puff — the cartoon answer to a physics impact. */
  private poof(x: number, z: number, size: number): void {
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.poofTex, transparent: true, opacity: 0.9, depthWrite: false }),
    );
    sprite.position.set(x, PLAY_Y + 0.3, z);
    sprite.scale.setScalar(size);
    this.scene.add(sprite);
    this.puffs.push({ sprite, life: 0.42, max: 0.42, spin: (Math.random() - 0.5) * 1.6 });
  }

  /** A drawn impact star — sharp, and gone in a blink. */
  private star(x: number, z: number, color: number, size: number): void {
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.starTex, color, transparent: true, opacity: 1, depthWrite: false }),
    );
    sprite.position.set(x, PLAY_Y + 0.42, z);
    sprite.scale.setScalar(size);
    this.scene.add(sprite);
    this.stars.push({ sprite, life: 0.26, max: 0.26 });
  }

  private tickSparks(dt: number): void {
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const spark = this.sparks[i];
      spark.life -= dt;
      spark.mesh.position.x += spark.vx * dt;
      spark.mesh.position.y += spark.vy * dt;
      spark.mesh.position.z += spark.vz * dt;
      spark.vy -= 1.5 * dt;
      const left = Math.max(spark.life, 0) / spark.max;
      spark.mesh.scale.setScalar(left);
      if (spark.life <= 0) {
        this.scene.remove(spark.mesh);
        this.sparks.splice(i, 1);
      }
    }
  }

  private tickPuffs(dt: number): void {
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const puff = this.puffs[i];
      puff.life -= dt;
      const left = Math.max(puff.life, 0) / puff.max;
      puff.sprite.material.opacity = left * 0.9;
      puff.sprite.scale.multiplyScalar(1 + dt * 1.6);
      puff.sprite.material.rotation += puff.spin * dt;
      puff.sprite.position.y += dt * 0.5;
      if (puff.life <= 0) {
        this.scene.remove(puff.sprite);
        puff.sprite.material.dispose();
        this.puffs.splice(i, 1);
      }
    }
  }

  private tickStars(dt: number): void {
    for (let i = this.stars.length - 1; i >= 0; i--) {
      const star = this.stars[i];
      star.life -= dt;
      const left = Math.max(star.life, 0) / star.max;
      star.sprite.material.opacity = left;
      star.sprite.material.rotation += dt * 3;
      star.sprite.scale.multiplyScalar(1 + dt * 1.2);
      if (star.life <= 0) {
        this.scene.remove(star.sprite);
        star.sprite.material.dispose();
        this.stars.splice(i, 1);
      }
    }
  }
}

function dampYaw(current: number, target: number, speed: number, dt: number): number {
  let delta = target - current;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  return current + delta * Math.min(1, speed * dt);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

