import * as THREE from 'three';
import { PALETTE } from './palette';
import { paintFloorPanel } from './textures';

/**
 * Toon craft bar.
 *
 * Two ideas hold the style together:
 *  - every solid body carries an ink contour (a back-side shell scaled up),
 *    and that contour never sits still — it breathes a couple of percent,
 *    the way a drawn line boils;
 *  - the surface is banded, not smooth. A three-step gradient map turns a
 *    lamp into three flat tones, so shapes read as drawn rather than lit.
 *
 * Neon is not a decoration here. It marks the part that does the job:
 * a gauntlet, an eye, a core.
 */
export class Materials {
  readonly blob: THREE.CanvasTexture;
  readonly list: THREE.Material[] = [];

  /** Ink shell used for outlines. BackSide, so it reads as a drawn border. */
  readonly outline: THREE.MeshBasicMaterial;
  /** Bumped contour used on the small emissive bits. */
  readonly outlineDeep: THREE.MeshBasicMaterial;

  /** Toon gradient: three hard steps. */
  readonly gradient: THREE.DataTexture;

  /* Table and set dressing. */
  readonly chassis: THREE.MeshToonMaterial;
  readonly chassisHi: THREE.MeshToonMaterial;
  readonly chassisLo: THREE.MeshToonMaterial;
  readonly well: THREE.MeshToonMaterial;
  readonly panel: THREE.MeshToonMaterial;
  readonly slab: THREE.MeshToonMaterial;
  readonly trim: THREE.MeshToonMaterial;
  readonly rail: THREE.MeshToonMaterial;

  /* Metals. */
  readonly iron: THREE.MeshToonMaterial;
  readonly ironHi: THREE.MeshToonMaterial;
  readonly steel: THREE.MeshToonMaterial;
  readonly steelDk: THREE.MeshToonMaterial;

  /* Rust. */
  readonly rust: THREE.MeshToonMaterial;
  readonly rustHi: THREE.MeshToonMaterial;
  readonly rustDk: THREE.MeshToonMaterial;

  /* Warm bone. */
  readonly cream: THREE.MeshToonMaterial;
  readonly creamDim: THREE.MeshToonMaterial;
  readonly ash: THREE.MeshToonMaterial;

  /* Glass shells of the scavengers. */
  readonly glass: THREE.MeshToonMaterial;
  readonly glassDeep: THREE.MeshToonMaterial;
  readonly sole: THREE.MeshToonMaterial;

  /* Carrier hulls. */
  readonly hull: THREE.MeshToonMaterial;
  readonly hullAccent: THREE.MeshToonMaterial;
  readonly armor: THREE.MeshToonMaterial;
  readonly recess: THREE.MeshToonMaterial;
  readonly coat: THREE.MeshToonMaterial;

  /**
   * Player shells. The two carriers are the same family of machines, so
   * they share a build — but each wears its own colour, and that colour
   * is how a player finds themselves at a glance.
   */
  readonly p1Shell: THREE.MeshToonMaterial;
  readonly p1Dark: THREE.MeshToonMaterial;
  readonly p2Shell: THREE.MeshToonMaterial;
  readonly p2Dark: THREE.MeshToonMaterial;

  /* Scavenger shells: each archetype owns a hue. */
  readonly gruntShell: THREE.MeshToonMaterial;
  readonly bulwarkShell: THREE.MeshToonMaterial;
  readonly bomberShell: THREE.MeshToonMaterial;
  readonly rammerShell: THREE.MeshToonMaterial;

  /* Neon. */
  readonly coreCyan: THREE.MeshToonMaterial;
  readonly coreMagenta: THREE.MeshToonMaterial;
  readonly coreAmber: THREE.MeshToonMaterial;
  readonly coreRed: THREE.MeshToonMaterial;
  readonly coreAcid: THREE.MeshToonMaterial;
  readonly emitterSlit: THREE.MeshToonMaterial;

  /* Flat overlays. */
  readonly shadow: THREE.MeshBasicMaterial;
  readonly sectorA: THREE.MeshBasicMaterial;
  readonly sectorB: THREE.MeshBasicMaterial;
  readonly aimA: THREE.MeshBasicMaterial;
  readonly aimB: THREE.MeshBasicMaterial;
  readonly sparkCyan: THREE.MeshBasicMaterial;
  readonly sparkRed: THREE.MeshBasicMaterial;
  readonly sparkAmber: THREE.MeshBasicMaterial;
  readonly sparkDust: THREE.MeshBasicMaterial;

  constructor() {
    this.blob = new THREE.CanvasTexture(paintBlob());
    this.blob.colorSpace = THREE.SRGBColorSpace;

    this.gradient = makeGradient();

    this.outline = new THREE.MeshBasicMaterial({
      color: PALETTE.ink,
      side: THREE.BackSide,
      toneMapped: false,
    });
    this.outlineDeep = new THREE.MeshBasicMaterial({
      color: 0x0d0907,
      side: THREE.BackSide,
      toneMapped: false,
    });
    this.list.push(this.outline, this.outlineDeep);

    this.chassis = this.toon(PALETTE.chassis);
    this.chassisHi = this.toon(PALETTE.chassisHi);
    this.chassisLo = this.toon(PALETTE.chassisLo);
    this.well = this.toon(PALETTE.well);
    // The floor slabs carry a painted wear texture. Extruded geometry maps
    // UVs in metres, so a small repeat keeps the drawn grid readable.
    const slabTex = paintFloorPanel(7, '#4a4239', 'rgba(30,22,14,.45)');
    const panelTex = paintFloorPanel(23, '#413931', 'rgba(30,22,14,.5)');
    for (const texture of [slabTex, panelTex]) {
      texture.wrapS = THREE.RepeatWrapping;
      texture.wrapT = THREE.RepeatWrapping;
      texture.repeat.set(0.55, 0.55);
    }
    // A map already carries the colour, so the base colour must stay white.
    this.panel = this.toon(0xffffff, { map: panelTex });
    this.slab = this.toon(0xffffff, { map: slabTex });
    this.trim = this.toon(PALETTE.trim);
    this.rail = this.toon(PALETTE.rail);

    this.iron = this.toon(PALETTE.iron);
    this.ironHi = this.toon(PALETTE.ironHi);
    this.steel = this.toon(PALETTE.steel);
    this.steelDk = this.toon(PALETTE.steelDk);

    this.rust = this.toon(PALETTE.rust);
    this.rustHi = this.toon(PALETTE.rustHi);
    this.rustDk = this.toon(PALETTE.rustDk);

    this.cream = this.toon(PALETTE.cream);
    this.creamDim = this.toon(PALETTE.creamDim);
    this.ash = this.toon(PALETTE.ash);

    this.glass = this.toon(PALETTE.steelDk, { opacity: 0.72, transparent: true });
    this.glassDeep = this.toon(0x241f24, { opacity: 0.86, transparent: true });
    this.sole = this.toon(0x171310);

    this.hull = this.toon(0x6b5a49);
    this.hullAccent = this.toon(0x8d7359);
    this.armor = this.toon(0x544639);
    this.recess = this.toon(0x1d1712);
    this.coat = this.toon(0x4a3b2f);

    this.p1Shell = this.toon(PALETTE.amber);
    this.p1Dark = this.toon(PALETTE.amberDk);
    this.p2Shell = this.toon(PALETTE.cyan);
    this.p2Dark = this.toon(PALETTE.cyanDk);

    this.gruntShell = this.toon(PALETTE.rust);
    this.bulwarkShell = this.toon(PALETTE.steel);
    this.bomberShell = this.toon(PALETTE.magenta);
    this.rammerShell = this.toon(PALETTE.acid);

    this.coreCyan = this.neon(PALETTE.cyan, PALETTE.cyanDk);
    this.coreMagenta = this.neon(PALETTE.magenta, PALETTE.magentaDk);
    this.coreAmber = this.neon(PALETTE.amber, PALETTE.amberDk);
    this.coreRed = this.neon(PALETTE.danger, 0x7a2418);
    this.coreAcid = this.neon(PALETTE.acid, PALETTE.acidDk);
    this.emitterSlit = this.neon(PALETTE.acid, PALETTE.acidDk, 0.8);

    this.shadow = this.basic(0x0a0705, 0.42);
    this.shadow.map = this.blob;
    this.shadow.depthWrite = false;
    this.sectorA = this.basic(PALETTE.amber, 0.16);
    this.sectorB = this.basic(PALETTE.cyan, 0.16);
    this.sectorA.depthWrite = false;
    this.sectorB.depthWrite = false;
    this.aimA = this.basic(PALETTE.amber, 0.35, true);
    this.aimB = this.basic(PALETTE.cyan, 0.32, true);
    this.aimA.depthWrite = false;
    this.aimB.depthWrite = false;
    this.sparkCyan = this.basic(PALETTE.cyan, 0.9);
    this.sparkRed = this.basic(PALETTE.danger, 0.9);
    this.sparkAmber = this.basic(PALETTE.amber, 0.9);
    this.sparkDust = this.basic(PALETTE.ash, 0.75);
  }

  dispose(): void {
    this.blob.dispose();
    this.gradient.dispose();
    for (const material of this.list) material.dispose();
  }

  /** Banded surface. Flat by design: the gradient does the shading. */
  private toon(color: number, extra: Partial<THREE.MeshToonMaterialParameters> = {}): THREE.MeshToonMaterial {
    const material = new THREE.MeshToonMaterial({
      color,
      gradientMap: this.gradient,
      ...extra,
    });
    this.list.push(material);
    return material;
  }

  /** Neon: the body stays dark, the light comes out of it. */
  private neon(color: number, dark: number, intensity = 1): THREE.MeshToonMaterial {
    const material = new THREE.MeshToonMaterial({
      color: dark,
      gradientMap: this.gradient,
      emissive: color,
      emissiveIntensity: intensity,
    });
    this.list.push(material);
    return material;
  }

  private basic(hex: number, opacity: number, toneMapped = false): THREE.MeshBasicMaterial {
    const material = new THREE.MeshBasicMaterial({
      color: hex,
      transparent: opacity < 1,
      opacity,
      toneMapped,
    });
    this.list.push(material);
    return material;
  }
}

/**
 * Three flat steps: shadow, mid, light. Nearest filtering keeps the bands
 * hard — a smooth ramp would just be a lambert material again.
 */
function makeGradient(): THREE.DataTexture {
  const data = new Uint8Array([70, 150, 255]);
  const texture = new THREE.DataTexture(data, 3, 1, THREE.RedFormat);
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

function paintBlob(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 64);
  g.addColorStop(0, 'rgba(10,7,5,0.8)');
  g.addColorStop(1, 'rgba(10,7,5,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return canvas;
}
