import * as THREE from 'three';

/** Chamfered rectangle in Shape XY (before extrude → Y-up). */
export function chamferRectShape(hw: number, hd: number, bevel: number): THREE.Shape {
  const b = Math.min(bevel, hw * 0.45, hd * 0.45);
  const shape = new THREE.Shape();
  shape.moveTo(-hw + b, -hd);
  shape.lineTo(hw - b, -hd);
  shape.lineTo(hw, -hd + b);
  shape.lineTo(hw, hd - b);
  shape.lineTo(hw - b, hd);
  shape.lineTo(-hw + b, hd);
  shape.lineTo(-hw, hd - b);
  shape.lineTo(-hw, -hd + b);
  shape.closePath();
  return shape;
}

function chamferRectHole(hw: number, hd: number, bevel: number): THREE.Path {
  const b = Math.min(bevel, hw * 0.45, hd * 0.45);
  const hole = new THREE.Path();
  hole.moveTo(-hw + b, -hd);
  hole.lineTo(-hw, -hd + b);
  hole.lineTo(-hw, hd - b);
  hole.lineTo(-hw + b, hd);
  hole.lineTo(hw - b, hd);
  hole.lineTo(hw, hd - b);
  hole.lineTo(hw, -hd + b);
  hole.lineTo(hw - b, -hd);
  hole.closePath();
  return hole;
}

/** Extrude Shape along Y. Geometry sits on y = yBase, height = h. */
export function extrudeShapeY(shape: THREE.Shape, h: number, yBase = 0): THREE.BufferGeometry {
  const geo = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false, curveSegments: 1 });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, yBase, 0);
  geo.computeVertexNormals();
  seal(geo);
  return geo;
}

/** Chamfered plate — w = X, d = Z, h = Y, bottom on y = 0. */
export function beveledPlate(w: number, d: number, h: number, bevel = 0.03): THREE.BufferGeometry {
  return extrudeShapeY(chamferRectShape(w * 0.5, d * 0.5, bevel), h, 0);
}

/** Chamfered-rect annulus. */
export function rectRingGeo(
  innerW: number,
  innerD: number,
  outerW: number,
  outerD: number,
  h: number,
  yBase: number,
  bevelOut: number,
  bevelIn: number,
): THREE.BufferGeometry {
  const shape = chamferRectShape(outerW * 0.5, outerD * 0.5, bevelOut);
  shape.holes.push(chamferRectHole(innerW * 0.5, innerD * 0.5, bevelIn));
  return extrudeShapeY(shape, h, yBase);
}

export function hexPoints(rx: number, rz: number): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i < 6; i++) {
    const a = Math.PI / 2 + (i * Math.PI) / 3;
    pts.push([rx * Math.cos(a), rz * Math.sin(a)]);
  }
  return pts;
}

export function hexShape(rx: number, rz: number): THREE.Shape {
  const pts = hexPoints(rx, rz);
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]);
  shape.closePath();
  return shape;
}

export function extrudeHex(rx: number, rz: number, h: number): THREE.BufferGeometry {
  const geo = extrudeShapeY(hexShape(rx, rz), h, 0);
  geo.rotateY(Math.PI);
  geo.computeVertexNormals();
  return geo;
}

export function hexRingGeo(oRx: number, oRz: number, iRx: number, iRz: number, h: number): THREE.BufferGeometry {
  const shape = hexShape(oRx, oRz);
  const holePts = hexPoints(iRx, iRz);
  const hole = new THREE.Path();
  hole.moveTo(holePts[0][0], holePts[0][1]);
  for (let i = holePts.length - 1; i >= 1; i--) hole.lineTo(holePts[i][0], holePts[i][1]);
  hole.closePath();
  shape.holes.push(hole);
  const geo = extrudeShapeY(shape, h, 0);
  geo.rotateY(Math.PI);
  geo.computeVertexNormals();
  return geo;
}

/** Vertical hex ring. Shape in XY, thickness along Z, centered. */
export function hexFrameGeo(outerR: number, innerR: number, thickness: number): THREE.BufferGeometry {
  const shape = hexShape(outerR, outerR);
  const holePts = hexPoints(innerR, innerR);
  const hole = new THREE.Path();
  hole.moveTo(holePts[0][0], holePts[0][1]);
  for (let i = holePts.length - 1; i >= 1; i--) hole.lineTo(holePts[i][0], holePts[i][1]);
  hole.closePath();
  shape.holes.push(hole);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, curveSegments: 1 });
  geo.translate(0, 0, -thickness * 0.5);
  geo.computeVertexNormals();
  seal(geo);
  return geo;
}

function seal(geo: THREE.BufferGeometry): void {
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
}

export function pillPoints(halfW: number, halfL: number, segments = 7): [number, number][] {
  const pts: [number, number][] = [];
  const straight = Math.max(halfL - halfW, halfW * 0.15);
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI;
    pts.push([halfW * Math.cos(a), straight + halfW * Math.sin(a)]);
  }
  for (let i = 0; i <= segments; i++) {
    const a = Math.PI + (i / segments) * Math.PI;
    pts.push([halfW * Math.cos(a), -straight + halfW * Math.sin(a)]);
  }
  return pts;
}

export function pillShape(halfW: number, halfL: number): THREE.Shape {
  const pts = pillPoints(halfW, halfL);
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]);
  shape.closePath();
  return shape;
}

export function extrudePill(halfW: number, halfL: number, h: number): THREE.BufferGeometry {
  const geo = extrudeShapeY(pillShape(halfW, halfL), h, 0);
  geo.rotateY(Math.PI);
  geo.computeVertexNormals();
  return geo;
}

export function pillRingGeo(oHW: number, oHL: number, iHW: number, iHL: number, h: number): THREE.BufferGeometry {
  const shape = pillShape(oHW, oHL);
  const holePts = pillPoints(iHW, iHL);
  const hole = new THREE.Path();
  hole.moveTo(holePts[0][0], holePts[0][1]);
  for (let i = holePts.length - 1; i >= 1; i--) hole.lineTo(holePts[i][0], holePts[i][1]);
  hole.closePath();
  shape.holes.push(hole);
  const geo = extrudeShapeY(shape, h, 0);
  geo.rotateY(Math.PI);
  geo.computeVertexNormals();
  return geo;
}

/** Bulwark plan: flat nose, pointed flanks. Shape Y becomes +Z after extrude + yaw π. */
export function diamondPoints(hx: number, hz: number): [number, number][] {
  const tip = hx * 0.28;
  return [
    [-tip, hz],
    [tip, hz],
    [hx, 0],
    [tip * 0.85, -hz],
    [-tip * 0.85, -hz],
    [-hx, 0],
  ];
}

export function diamondShape(hx: number, hz: number): THREE.Shape {
  const pts = diamondPoints(hx, hz);
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]);
  shape.closePath();
  return shape;
}

function diamondHole(hx: number, hz: number): THREE.Path {
  const pts = diamondPoints(hx, hz);
  const hole = new THREE.Path();
  const last = pts[pts.length - 1];
  hole.moveTo(last[0], last[1]);
  for (let i = pts.length - 2; i >= 0; i--) hole.lineTo(pts[i][0], pts[i][1]);
  hole.closePath();
  return hole;
}

export function diamondPlate(hx: number, hz: number, h: number): THREE.BufferGeometry {
  const geo = extrudeShapeY(diamondShape(hx, hz), h, 0);
  geo.rotateY(Math.PI);
  geo.computeVertexNormals();
  return geo;
}

export function diamondRing(innerX: number, innerZ: number, outerX: number, outerZ: number, h: number): THREE.BufferGeometry {
  const shape = diamondShape(outerX, outerZ);
  shape.holes.push(diamondHole(innerX, innerZ));
  const geo = extrudeShapeY(shape, h, 0);
  geo.rotateY(Math.PI);
  geo.computeVertexNormals();
  return geo;
}

export function octagonShape(r: number): THREE.Shape {
  const shape = new THREE.Shape();
  for (let i = 0; i < 8; i++) {
    const a = Math.PI / 8 + (i * Math.PI) / 4;
    const x = r * Math.cos(a);
    const y = r * Math.sin(a);
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return shape;
}

export function extrudeOctagon(r: number, h: number): THREE.BufferGeometry {
  const geo = extrudeShapeY(octagonShape(r), h, 0);
  geo.computeVertexNormals();
  return geo;
}

export function octagonRing(inner: number, outer: number, h: number): THREE.BufferGeometry {
  const shape = octagonShape(outer);
  const hole = new THREE.Path();
  for (let i = 0; i < 8; i++) {
    const a = Math.PI / 8 - (i * Math.PI) / 4;
    const x = inner * Math.cos(a);
    const y = inner * Math.sin(a);
    if (i === 0) hole.moveTo(x, y);
    else hole.lineTo(x, y);
  }
  hole.closePath();
  shape.holes.push(hole);
  const geo = extrudeShapeY(shape, h, 0);
  geo.computeVertexNormals();
  return geo;
}
