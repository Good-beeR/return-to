import * as THREE from 'three';

/**
 * Painted textures.
 *
 * The table is a physical object, but a bare flat surface reads as a hole
 * in the screen. These canvases give the slabs their wear: a drawn grid,
 * cracks, oil stains and faded paint. Everything is warm and low-contrast,
 * so the actors stay the brightest thing on the table.
 */

/** Warm floor panel: grid, cracks, stains, faded marks. */
export function paintFloorPanel(seed: number, base: string, grid: string): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const rnd = mulberry32(seed);

    ctx.fillStyle = base;
    ctx.fillRect(0, 0, size, size);

    // Broad tonal blotches so the panel is not one flat colour. Kept faint:
    // the actors have to stay the brightest thing on the table.
    for (let i = 0; i < 14; i++) {
      const x = rnd() * size;
      const y = rnd() * size;
      const r = 40 + rnd() * 110;
      ctx.fillStyle = `rgba(${rnd() > 0.5 ? '255,230,190' : '40,30,22'},${0.02 + rnd() * 0.03})`;
      ctx.beginPath();
      ctx.ellipse(x, y, r, r * (0.5 + rnd() * 0.5), rnd() * 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // The grid: drawn in short dashes, like a worn painted guide.
    ctx.strokeStyle = grid;
    ctx.lineWidth = 3;
    const step = size / 4;
    for (let x = step; x < size; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, size);
      ctx.stroke();
    }
    for (let y = step; y < size; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size, y);
      ctx.stroke();
    }

    // Cracks: short jagged runs, drawn over the grid.
    ctx.strokeStyle = 'rgba(20,15,10,.5)';
    ctx.lineWidth = 2.5;
    for (let i = 0; i < 9; i++) {
      let x = rnd() * size;
      let y = rnd() * size;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let k = 0; k < 5; k++) {
        x += (rnd() - 0.5) * 70;
        y += (rnd() - 0.5) * 55;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // Oil stains with a faint neon sheen. Few and subtle.
    for (let i = 0; i < 5; i++) {
      const x = rnd() * size;
      const y = rnd() * size;
      ctx.fillStyle = 'rgba(24,16,10,.2)';
      ctx.beginPath();
      ctx.ellipse(x, y, 14 + rnd() * 34, 7 + rnd() * 20, rnd() * 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = ['rgba(168,232,42,.07)', 'rgba(255,61,138,.06)', 'rgba(57,216,232,.06)'][i % 3];
      ctx.beginPath();
      ctx.ellipse(x + 5, y + 3, 8 + rnd() * 15, 3 + rnd() * 7, rnd() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/** A soft round blob, used as a contact shadow under every actor. */
export function paintBlob(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 64);
    g.addColorStop(0, 'rgba(10,7,5,0.8)');
    g.addColorStop(1, 'rgba(10,7,5,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** A soft dot of dust, drifting through the light shafts. */
export function paintMote(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 32;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    g.addColorStop(0, 'rgba(255,236,200,.95)');
    g.addColorStop(0.4, 'rgba(255,220,170,.4)');
    g.addColorStop(1, 'rgba(255,200,140,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 32, 32);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** A lumpy cartoon cloud with an ink edge, for dust puffs. */
export function paintPoof(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.translate(80, 80);
    ctx.fillStyle = '#8a8378';
    ctx.strokeStyle = '#140f0b';
    ctx.lineWidth = 7;
    ctx.beginPath();
    const n = 9;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      const r = 46 + (i % 2 ? 14 : 0);
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else {
        const pa = ((i - 0.5) / n) * Math.PI * 2;
        ctx.quadraticCurveTo(Math.cos(pa) * (r + 22), Math.sin(pa) * (r + 22), x, y);
      }
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(20,16,12,.18)';
    ctx.beginPath();
    ctx.arc(-14, 10, 16, 0, Math.PI * 2);
    ctx.arc(18, -6, 11, 0, Math.PI * 2);
    ctx.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** An eight-pointed impact star with an ink edge. */
export function paintStar(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.translate(64, 64);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#140f0b';
    ctx.lineWidth = 6;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
      const r = i % 2 ? 14 : 54;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
