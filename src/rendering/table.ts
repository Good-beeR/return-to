import * as THREE from 'three';
import type { Bounds, Obstacle } from '../game/simulation/types';
import { beveledPlate, diamondPlate, rectRingGeo } from './extrude';
import type { Geos } from './geos';
import type { Materials } from './materials';
import type { Contours } from './outline';
import { PLAY_Y } from './palette';

/**
 * The table.
 *
 * Not a plane with a drawn grid: a physical object. It has a thick chassis,
 * a chamfered lip around the edge, a recessed well where the play happens,
 * and inlaid slabs. Rust corner marks hold the corners together.
 *
 * The south wall stays low. The camera stands to the south, and a tall
 * wall there would hide the core.
 */

const WALL_T = 0.8;
const NORTH_H = 2.15;

export function buildCourt(geos: Geos, mats: Materials, ink: Contours, bounds: Bounds): THREE.Group {
  const root = new THREE.Group();
  root.name = 'court';

  const lip = 0.42;
  const outerW = bounds.maxX - bounds.minX + (WALL_T + lip) * 2;
  const outerD = bounds.maxZ - bounds.minZ + (WALL_T + lip) * 2;
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cz = (bounds.minZ + bounds.maxZ) / 2;

  // Chassis: the slab the whole table is cut from.
  const chassis = new THREE.Mesh(
    geos.extrude(`chassis_${outerW.toFixed(2)}_${outerD.toFixed(2)}`, () => beveledPlate(outerW, outerD, 0.52, 0.62)),
    mats.chassis,
  );
  chassis.position.set(cx, -0.52, cz);
  chassis.receiveShadow = true;
  chassis.castShadow = false;
  chassis.frustumCulled = false;
  root.add(chassis);

  // Lip: a raised chamfered border around the play area.
  const ringW = outerW - 0.08;
  const ringD = outerD - 0.08;
  const ring = new THREE.Mesh(
    geos.extrude(`lip_${ringW.toFixed(2)}_${ringD.toFixed(2)}`, () =>
      rectRingGeo(ringW - 0.5, ringD - 0.5, ringW, ringD, 0.05, 0, 0.5, 0.12),
    ),
    mats.trim,
  );
  ring.position.set(cx, 0.012, cz);
  ring.castShadow = false;
  ring.receiveShadow = true;
  ring.frustumCulled = false;
  root.add(ring);

  // Well: the recessed floor the actors stand in.
  const wellW = bounds.maxX - bounds.minX - 0.36;
  const wellD = bounds.maxZ - bounds.minZ - 0.36;
  const well = new THREE.Mesh(
    geos.extrude(`well_${wellW.toFixed(2)}_${wellD.toFixed(2)}`, () => beveledPlate(wellW, wellD, 0.02, 0.08)),
    mats.well,
  );
  well.position.set(cx, 0.004, cz);
  well.receiveShadow = true;
  well.castShadow = false;
  well.frustumCulled = false;
  root.add(well);

  addFloor(root, geos, mats, ink, bounds);
  addCorners(root, geos, mats, ink, bounds);
  return root;
}

export function buildObstacle(geos: Geos, mats: Materials, ink: Contours, obstacle: Obstacle): THREE.Group {
  const group = new THREE.Group();
  group.name = 'piece';
  const w = obstacle.maxX - obstacle.minX;
  const d = obstacle.maxZ - obstacle.minZ;
  const h = obstacle.height;
  const x = (obstacle.minX + obstacle.maxX) / 2;
  const z = (obstacle.minZ + obstacle.maxZ) / 2;

  if (obstacle.style === 'cracked') {
    addCracked(group, geos, mats, ink, w, d, h);
  } else if (obstacle.style === 'wall') {
    addWall(group, geos, mats, ink, w, d, h);
  } else {
    addStep(group, geos, mats, ink, w, d, h, obstacle.style === 'cover');
  }

  group.position.set(x, 0.012, z);
  return group;
}

/**
 * Inlaid floor slabs. Four panels with a narrow cross gap, so the floor
 * reads as assembled plates rather than one painted surface.
 */
function addFloor(root: THREE.Group, geos: Geos, mats: Materials, ink: Contours, bounds: Bounds): void {
  const inset = 0.95;
  const gap = 0.42;
  const minX = bounds.minX + inset;
  const maxX = bounds.maxX - inset;
  const minZ = bounds.minZ + inset;
  const maxZ = bounds.maxZ - inset;
  const midX = (minX + maxX) / 2;
  const midZ = (minZ + maxZ) / 2;
  const panels = [
    { x0: minX, x1: midX - gap / 2, z0: midZ + gap / 2, z1: maxZ },
    { x0: midX + gap / 2, x1: maxX, z0: midZ + gap / 2, z1: maxZ },
    { x0: minX, x1: midX - gap / 2, z0: minZ, z1: midZ - gap / 2 },
    { x0: midX + gap / 2, x1: maxX, z0: minZ, z1: midZ - gap / 2 },
  ];
  panels.forEach((panel, index) => {
    const w = panel.x1 - panel.x0;
    const d = panel.z1 - panel.z0;
    if (w < 0.8 || d < 0.8) return;
    const height = 0.05;
    const key = `panel_${w.toFixed(2)}_${d.toFixed(2)}`;
    // Two alternating floor materials, each with its own painted wear.
    const material = index % 2 === 0 ? mats.slab : mats.panel;
    const mesh = new THREE.Mesh(
      geos.extrude(key, () => beveledPlate(w, d, height, 0.08)),
      material,
    );
    mesh.position.set((panel.x0 + panel.x1) / 2, PLAY_Y - height, (panel.z0 + panel.z1) / 2);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.frustumCulled = false;
    // A thin border around each panel so the floor reads as assembled plates.
    ink.add(mesh, { width: 0.012, still: true });
    root.add(mesh);
  });
}

/** Rust corner marks, the way a real bench table is pinned together. */
function addCorners(root: THREE.Group, geos: Geos, mats: Materials, ink: Contours, bounds: Bounds): void {
  const geo = geos.extrude('corner_mark', () => diamondPlate(0.17, 0.14, 0.03));
  const spots = [
    { x: bounds.minX + 0.35, z: bounds.minZ - WALL_T * 0.5, y: 0.46 },
    { x: bounds.maxX - 0.35, z: bounds.minZ - WALL_T * 0.5, y: 0.46 },
    { x: bounds.minX + 0.35, z: bounds.maxZ + WALL_T * 0.5, y: NORTH_H + 0.02 },
    { x: bounds.maxX - 0.35, z: bounds.maxZ + WALL_T * 0.5, y: NORTH_H + 0.02 },
  ];
  for (const spot of spots) {
    const mark = new THREE.Mesh(geo, mats.rustHi);
    mark.position.set(spot.x, spot.y, spot.z);
    mark.rotation.y = Math.PI / 4;
    mark.castShadow = false;
    mark.receiveShadow = true;
    ink.add(mark, { width: 0.05, still: true });
    root.add(mark);
  }
}

/** A perimeter wall: a body with a cap rail on top. */
function addWall(group: THREE.Group, geos: Geos, mats: Materials, ink: Contours, w: number, d: number, h: number): void {
  const body = plate(geos, mats.hull, ink, `wall_${w.toFixed(2)}_${d.toFixed(2)}_${h.toFixed(2)}`, w, d, h, 0.1);
  group.add(body);
  const capH = 0.05;
  const cap = plate(geos, mats.steel, ink, `wallcap_${w.toFixed(2)}_${d.toFixed(2)}`, w + 0.05, d + 0.05, capH, 0.04);
  cap.position.y = h - capH;
  group.add(cap);
  // A rust band near the base grounds the wall in the dust.
  const band = plate(geos, mats.rustDk, ink, `wallband_${w.toFixed(2)}_${d.toFixed(2)}`, w + 0.03, d + 0.03, 0.09, 0.02);
  band.position.y = 0.03;
  group.add(band);
}

/** A block or cover: a plinth, a body, a cap. */
function addStep(
  group: THREE.Group,
  geos: Geos,
  mats: Materials,
  ink: Contours,
  w: number,
  d: number,
  h: number,
  low: boolean,
): void {
  const plinthH = Math.min(low ? 0.07 : 0.11, h * 0.22);
  const capH = Math.min(0.055, h * 0.12);
  const bodyH = Math.max(h - plinthH - capH, 0.08);
  const plinth = plate(geos, mats.iron, ink, `step_p_${w.toFixed(2)}_${d.toFixed(2)}_${plinthH.toFixed(2)}`, w, d, plinthH, 0.05);
  group.add(plinth);
  const body = plate(
    geos,
    mats.hull,
    ink,
    `step_b_${(w * 0.86).toFixed(2)}_${(d * 0.86).toFixed(2)}_${bodyH.toFixed(2)}`,
    w * 0.86,
    d * 0.86,
    bodyH,
    0.045,
  );
  body.position.y = plinthH;
  group.add(body);
  const cap = plate(geos, mats.steel, ink, `step_c_${(w * 0.62).toFixed(2)}_${(d * 0.55).toFixed(2)}`, w * 0.62, d * 0.55, capH, 0.03);
  cap.position.y = plinthH + bodyH;
  group.add(cap);
}

/** A cracked wall: two halves with a glowing seam between them. */
function addCracked(
  group: THREE.Group,
  geos: Geos,
  mats: Materials,
  ink: Contours,
  w: number,
  d: number,
  h: number,
): void {
  const alongX = w >= d;
  const gap = 0.12;
  const span = alongX ? w : d;
  const piece = (span - gap) / 2;
  const shift = piece / 2 + gap / 2;
  for (const sign of [-1, 1]) {
    const pw = alongX ? piece : w;
    const pd = alongX ? d : piece;
    const body = plate(geos, mats.hull, ink, `crack_${pw.toFixed(2)}_${pd.toFixed(2)}_${h.toFixed(2)}`, pw, pd, h, 0.05);
    body.position.set(alongX ? sign * shift : 0, 0, alongX ? 0 : sign * shift);
    group.add(body);
    const cap = plate(geos, mats.steel, ink, `crackcap_${pw.toFixed(2)}_${pd.toFixed(2)}`, pw * 0.92, pd * 0.72, 0.045, 0.02);
    cap.position.set(body.position.x, h - 0.045, body.position.z);
    group.add(cap);
  }
  const rw = alongX ? gap * 0.7 : w * 0.55;
  const rd = alongX ? d * 0.55 : gap * 0.7;
  const recess = plate(geos, mats.recess, ink, `crackgap_${rw.toFixed(2)}_${rd.toFixed(2)}_${h.toFixed(2)}`, rw, rd, h * 0.72, 0.01);
  recess.position.y = h * 0.1;
  group.add(recess);
  // The seam glows: this wall is about to fail.
  const seam = new THREE.Mesh(
    geos.extrude(`seam_${rw.toFixed(2)}_${rd.toFixed(2)}`, () => beveledPlate(rw * 0.5, rd * 0.5, h * 0.66, 0.01)),
    mats.coreAcid,
  );
  seam.position.y = h * 0.1;
  seam.castShadow = false;
  group.add(seam);
}

function plate(
  geos: Geos,
  material: THREE.Material,
  ink: Contours,
  key: string,
  w: number,
  d: number,
  h: number,
  bevel: number,
): THREE.Mesh {
  const mesh = new THREE.Mesh(geos.extrude(key, () => beveledPlate(w, d, h, bevel)), material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  ink.add(mesh, { still: true });
  return mesh;
}
