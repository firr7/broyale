import { SpatialGrid } from '../core/spatialGrid.js';
import { facade, skyline, ridgeHeight } from './architecture.js';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { scene } from '../engine/scene.js';
import { terrainY } from './terrain.js';
import { random } from './random.js';
import { mat, mats, glowMat, stdMat } from '../graphics/materials.js';
import { generation, newPiece, inPiece, tagGeometry, bindPieces } from './pieces.js';
import { cellKey, addBoxCollider } from '../physics/colliders.js';
import { occluders } from './nature.js';

/* =====================================================================
   Buildings: walls with real openings, ceiling, gable roof, rooms
   Character is ~3.5 units tall → walls 7, doors 3.4 × 5.
   ===================================================================== */
const houses = [];
/** Houses on a coarse grid (by the circle they reach): ground, inside and storey checks only look at the few nearby. */
const HOUSE_CELL = 64, houseGrid = new Map(), NO_HOUSES = [];
function registerHouse(h) {
  const r = Math.sqrt(h.reach2);
  for (let ix = Math.floor((h.x - r) / HOUSE_CELL); ix <= Math.floor((h.x + r) / HOUSE_CELL); ix++) {
    for (let iz = Math.floor((h.z - r) / HOUSE_CELL); iz <= Math.floor((h.z + r) / HOUSE_CELL); iz++) {
      const key = cellKey(ix, iz);
      if (!houseGrid.has(key)) houseGrid.set(key, []);
      houseGrid.get(key).push(h);
    }
  }
}
const housesNear = (x, z) => houseGrid.get(cellKey(Math.floor(x / HOUSE_CELL), Math.floor(z / HOUSE_CELL))) || NO_HOUSES;
const houseOccluders = [];
const cameraGrid = new SpatialGrid(32);
const CAMERA_REACH = 16;
function registerCameraMesh(mesh) {
  mesh.geometry.computeBoundingBox();
  mesh.geometry.computeBoundingSphere();
  mesh.updateMatrixWorld(true);
  houseOccluders.push(mesh);
  const { center, radius } = mesh.geometry.boundingSphere;
  cameraGrid.add(mesh, center.x, center.z, radius + CAMERA_REACH);
}
// The grid is padded by the longest normal camera ray. Longer debug camera
// distances can still use the full list without losing a distant obstruction.
export function cameraCandidates(ray) {
  const { x, z } = ray.ray.origin;
  return ray.far <= CAMERA_REACH ? cameraGrid.at(x, z) : houseOccluders;
}
const buildingParts = new Map();
const WALL_T = 0.5, DOOR_W = 3.4, DOOR_H = 5, ROOF_OV = 1.3;
const wallMats = new Map();
export const wallMat = (hex) => {
  if (!wallMats.has(hex)) wallMats.set(hex, mat(hex, 0.88));
  return wallMats.get(hex);
};
const _m4 = new THREE.Matrix4();
const _eu = new THREE.Euler();

function makeBuilding(x, z, angle, { place, w, d, h = 7, wallHex, roofHex }) {
  const floorY = terrainY(x, z) + 0.25;
  const frame = new THREE.Object3D();
  frame.position.set(x, floorY, z);
  frame.rotation.y = angle;
  frame.updateMatrixWorld(true);
  const solid = [];
  const cameraOnly = [];
  const walls = wallMat(wallHex), roofM = wallMat(roofHex), trim = mats.darkWood;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const toWorldX = (lx, lz) => x + lx * cos + lz * sin;
  const toWorldZ = (lx, lz) => z - lx * sin + lz * cos;

  const put = (material, geometry, collide, camOnly = false) => {
    if (geometry.index) {
      const plain = geometry.toNonIndexed();
      geometry.dispose();
      geometry = plain;
    }
    if (!geometry.attributes.uv) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(geometry.attributes.position.count * 2), 2));
    geometry.applyMatrix4(frame.matrixWorld);
    tagGeometry(geometry);
    if (!buildingParts.has(material)) buildingParts.set(material, []);
    buildingParts.get(material).push(geometry);
    if (collide) solid.push(geometry);
    else if (camOnly) cameraOnly.push(geometry);
  };
  const block = (lx, lz, hx, hz, y0, y1, extra = 0) => addBoxCollider(toWorldX(lx, lz), toWorldZ(lx, lz), angle + extra, hx, hz, floorY + y0, floorY + y1);
  /** Axis-aligned (in building space) box. */
  const box = (material, sx, sy, sz, px, py, pz, { collide = true, solidBlock = false, rot = null } = {}) => {
    const g = new THREE.BoxGeometry(sx, sy, sz);
    if (rot) g.applyMatrix4(_m4.makeRotationFromEuler(_eu.set(rot[0], rot[1], rot[2], 'YXZ')));
    g.translate(px, py, pz);
    put(material, g, collide);
    if (solidBlock) block(px, pz, sx / 2, sz / 2, py - sy / 2, py + sy / 2, rot ? rot[1] : 0);
  };
  const cyl = (material, r, len, px, py, pz) => {
    const g = new THREE.CylinderGeometry(r, r, len, 8);
    g.translate(px, py, pz);
    put(material, g, false);
  };

  /** Wall along building-x (axis 'x', at z = pos) or building-z (axis 'z', at x = pos), with rectangular openings. */
  const wall = (axis, pos, len, openings, material = walls, wallH = h) => {
    const cuts = [-len / 2, len / 2];
    for (const o of openings) cuts.push(o.c - o.w / 2, o.c + o.w / 2);
    cuts.sort((a, b) => a - b);
    for (let i = 0; i < cuts.length - 1; i++) {
      const a = cuts[i], b = cuts[i + 1];
      if (b - a < 0.02) continue;
      const mid = (a + b) / 2;
      const opening = openings.find((o) => mid > o.c - o.w / 2 && mid < o.c + o.w / 2);
      const spans = opening ? [[0, opening.b], [opening.t, wallH]] : [[0, wallH]];
      for (const [v0, v1] of spans) {
        if (v1 - v0 < 0.02) continue;
        const blocks = v0 < 2.6;
        if (axis === 'x') box(material, b - a, v1 - v0, WALL_T, mid, (v0 + v1) / 2, pos, { solidBlock: blocks });
        else box(material, WALL_T, v1 - v0, b - a, pos, (v0 + v1) / 2, mid, { solidBlock: blocks });
      }
    }
  };
  /** Frame, glass and sill for a window opening in an exterior wall. */
  const windowDeco = (axis, pos, o, outward) => {
    const fw = 0.24, depth = WALL_T + 0.22, cy = (o.b + o.t) / 2, hgt = o.t - o.b;
    const along = (u, v, su, sv, sd, m = trim, off = 0) => {
      if (axis === 'x') box(m, su, sv, sd, u, v, pos + off);
      else box(m, sd, sv, su, pos + off, v, u);
    };
    along(o.c - o.w / 2 - fw / 2, cy, fw, hgt + fw * 2, depth);
    along(o.c + o.w / 2 + fw / 2, cy, fw, hgt + fw * 2, depth);
    along(o.c, o.t + fw / 2, o.w, fw, depth);
    along(o.c, o.b - fw / 2, o.w + 0.5, fw, depth + 0.35, trim, outward * 0.15);
    along(o.c, cy, 0.14, hgt, 0.18);
    along(o.c, cy, o.w, 0.14, 0.18);
    if (axis === 'x') { const g = new THREE.BoxGeometry(o.w, hgt, 0.06); g.translate(o.c, cy, pos); put(mats.glass, g, false, true); }
    else { const g = new THREE.BoxGeometry(0.06, hgt, o.w); g.translate(pos, cy, o.c); put(mats.glass, g, false, true); }
  };

  const big = w >= 19;
  const partitionX = big ? w * 0.14 : null;
  const win = (c, ww = 2.6) => ({ c, w: ww, b: 2.1, t: 4.7 });
  const frontWindows = [win(-(w / 2 - w * 0.2)), win(w / 2 - w * 0.2)].filter((o) => Math.abs(o.c) - o.w / 2 > DOOR_W / 2 + 0.9);
  const backWindows = big ? [win(-w * 0.08), win(w * 0.25)] : [win(w * 0.05)];
  const sideWindows = d >= 15 ? [win(-d * 0.2), win(d * 0.2)] : [win(0)];

  // floor, foundation & porch
  box(mats.floorboards, w, 0.3, d, 0, -0.15, 0);
  box(mats.stone, w + 1.0, 1.7, d + 1.0, 0, -1.0, 0);
  box(mats.stone, DOOR_W + 3.4, 0.3, 2.8, 0, -0.15, d / 2 + WALL_T / 2 + 1.4);
  box(mats.stone, DOOR_W + 2.4, 0.3, 1.2, 0, -0.45, d / 2 + WALL_T / 2 + 3.3);
  for (let i = 1; i < 9; i++) box(mats.interiorWood, w - 0.6, 0.02, 0.06, 0, 0.005, -d / 2 + (d / 9) * i, { collide: false });

  // exterior walls (each side breaks on its own, with its windows; the front one with the door); the roof stands
  // while one of them does
  const outerWalls = [];
  outerWalls.push(inPiece(newPiece('WALL'), () => {
    wall('x', d / 2, w + WALL_T, [{ c: 0, w: DOOR_W, b: 0, t: DOOR_H }, ...frontWindows]);
    frontWindows.forEach((o) => windowDeco('x', d / 2, o, 1));
    facade(place, box, wallMat, w, d, 0, h, frontWindows);
    // door frame + open door leaf resting against the inside wall
    box(trim, 0.32, DOOR_H + 0.3, WALL_T + 0.24, -DOOR_W / 2 - 0.16, (DOOR_H + 0.3) / 2, d / 2);
    box(trim, 0.32, DOOR_H + 0.3, WALL_T + 0.24, DOOR_W / 2 + 0.16, (DOOR_H + 0.3) / 2, d / 2);
    box(trim, DOOR_W + 0.64, 0.32, WALL_T + 0.24, 0, DOOR_H + 0.16, d / 2);
    box(mats.wood, DOOR_W - 0.2, DOOR_H - 0.15, 0.16, -DOOR_W + 0.05, DOOR_H / 2, d / 2 - WALL_T / 2 - 0.3, { rot: [0, -0.18, 0] });
    box(trim, w + 0.9, 0.35, 0.2, 0, h - 0.1, d / 2 + WALL_T / 2 + 0.05, { collide: false });
  }));
  outerWalls.push(inPiece(newPiece('WALL'), () => {
    wall('x', -d / 2, w + WALL_T, backWindows);
    backWindows.forEach((o) => windowDeco('x', -d / 2, o, -1));
    box(trim, w + 0.9, 0.35, 0.2, 0, h - 0.1, -d / 2 - WALL_T / 2 - 0.05, { collide: false });
  }));
  for (const sx of [-1, 1]) {
    outerWalls.push(inPiece(newPiece('WALL'), () => {
      wall('z', sx * w / 2, d - WALL_T, sideWindows);
      sideWindows.forEach((o) => windowDeco('z', sx * w / 2, o, sx));
    }));
  }
  // interior partition with a doorway
  if (big) inPiece(newPiece('WALL'), () => wall('z', partitionX, d - WALL_T, [{ c: d * 0.2, w: 3.2, b: 0, t: DOOR_H }], walls));

  // corner posts (these stay)
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(trim, 0.75, h + 0.2, 0.75, sx * w / 2, (h + 0.2) / 2, sz * d / 2);

  // ceiling and gable roof (always visible, also from inside): one piece, with the chimney and the lamps
  const roofPiece = newPiece('ROOF');
  generation.pieceNow = roofPiece;
  box(mats.ceiling, w + WALL_T, 0.35, d + WALL_T, 0, h + 0.175, 0);
  for (let i = -2; i <= 2; i++) box(trim, w - 0.4, 0.4, 0.4, 0, h - 0.2, i * d / 5.5, { collide: false });
  const rise = ridgeHeight(place?.theme, d), run = d / 2 + ROOF_OV, slope = Math.atan2(rise, d / 2);
  const slabLen = run / Math.cos(slope), roofBase = h + 0.35;
  for (const side of [-1, 1]) {
    box(roofM, w + ROOF_OV * 2, 0.42, slabLen, 0, roofBase + rise - (run / 2) * Math.tan(slope) + 0.2, side * run / 2, { rot: [side * slope, 0, 0] });
  }
  const gable = new THREE.Shape([new THREE.Vector2(-d / 2 - WALL_T / 2, 0), new THREE.Vector2(d / 2 + WALL_T / 2, 0), new THREE.Vector2(0, rise)]);
  for (const side of [-1, 1]) {
    const g = new THREE.ExtrudeGeometry(gable, { depth: WALL_T, bevelEnabled: false });
    g.translate(0, 0, -WALL_T / 2);
    g.rotateY(Math.PI / 2);
    g.translate(side * w / 2, roofBase, 0);
    put(walls, g, true);
  }
  box(trim, w + ROOF_OV * 2 + 0.3, 0.4, 0.6, 0, roofBase + rise + 0.45, 0);
  box(mats.stone, 1.6, rise + 3.4, 1.6, -w * 0.28, roofBase + rise / 2 + 0.6, -d / 2 + 1.1);
  box(mats.soot, 1.0, 0.12, 1.0, -w * 0.28, roofBase + rise + 2.32, -d / 2 + 1.1, { collide: false });
  generation.pieceNow = null;

  // ---- interior ----
  const livingMaxX = big ? partitionX - WALL_T / 2 : w / 2;
  const livingCx = (-w / 2 + livingMaxX) / 2;
  // rug
  box(mats.rug, 6.4, 0.04, 4.6, livingCx, 0.02, 0.6, { collide: false });
  box(mats.rugTrim, 6.8, 0.03, 5.0, livingCx, 0.01, 0.6, { collide: false });
  // table + chairs (every bit of furniture breaks on its own)
  const tx = livingCx, tz = 0.6;
  inPiece(newPiece('FURNITURE'), () => {
    box(mats.interiorWood, 3.6, 0.24, 2.2, tx, 1.62, tz, { solidBlock: false });
    block(tx, tz, 1.8, 1.1, 0, 1.75);
    for (const lx of [-1.55, 1.55]) for (const lz of [-0.85, 0.85]) box(mats.interiorWood, 0.24, 1.5, 0.24, tx + lx, 0.75, tz + lz);
  });
  for (const side of [-1, 1]) {
    inPiece(newPiece('FURNITURE', 50), () => {
      const cz = tz + side * 1.75;
      box(mats.interiorWood, 1.2, 0.18, 1.1, tx, 1.0, cz);
      box(mats.interiorWood, 1.2, 1.5, 0.18, tx, 1.75, cz + side * 0.5);
      for (const lx of [-0.5, 0.5]) for (const lz of [-0.45, 0.45]) box(mats.interiorWood, 0.14, 0.95, 0.14, tx + lx, 0.47, cz + lz);
    });
  }
  // fireplace on the back wall (under the chimney)
  inPiece(newPiece('FURNITURE', 150), () => {
    box(mats.stone, 3.4, 3.6, 1.3, -w * 0.28, 1.8, -d / 2 + WALL_T / 2 + 0.65, { solidBlock: true });
    box(mats.soot, 1.9, 1.6, 0.2, -w * 0.28, 1.0, -d / 2 + WALL_T / 2 + 1.25, { collide: false });
    box(trim, 4.0, 0.3, 1.6, -w * 0.28, 3.65, -d / 2 + WALL_T / 2 + 0.8);
  });
  // couch along the side wall
  const couchX = -w / 2 + WALL_T / 2 + 0.9;
  inPiece(newPiece('FURNITURE'), () => {
    box(mats.cushion, 1.6, 1.0, 4.6, couchX, 0.5, d * 0.12, { solidBlock: true });
    box(mats.cushion, 0.45, 1.5, 4.6, couchX - 0.6, 1.25, d * 0.12);
    for (const side of [-1, 1]) box(mats.cushion, 1.6, 1.4, 0.4, couchX, 0.7, d * 0.12 + side * 2.3);
  });
  // bedroom area: bed, wardrobe
  const bedX = w / 2 - WALL_T / 2 - 1.7, bedZ = -d / 2 + WALL_T / 2 + 2.6;
  inPiece(newPiece('FURNITURE'), () => {
    box(mats.interiorWood, 3.2, 0.9, 4.8, bedX, 0.45, bedZ, { solidBlock: true });
    box(mats.linen, 3.0, 0.4, 4.5, bedX, 1.1, bedZ + 0.1);
    box(mats.pillow, 2.4, 0.35, 0.9, bedX, 1.45, bedZ - 1.7);
    box(mats.interiorWood, 3.2, 2.4, 0.25, bedX, 1.2, -d / 2 + WALL_T / 2 + 0.15);
  });
  const wardrobeZ = d / 2 - WALL_T / 2 - 1.6;
  inPiece(newPiece('FURNITURE'), () => {
    box(mats.interiorWood, 1.3, 4.6, 2.8, w / 2 - WALL_T / 2 - 0.65, 2.3, wardrobeZ, { solidBlock: true });
    box(trim, 0.08, 4.0, 0.08, w / 2 - WALL_T / 2 - 1.32, 2.3, wardrobeZ, { collide: false });
  });
  // hanging lamps (they go with the roof)
  generation.pieceNow = roofPiece;
  for (const [lx, lz] of big ? [[livingCx, 0.6], [(partitionX + w / 2) / 2, -d * 0.1]] : [[livingCx, 0.6]]) {
    cyl(trim, 0.05, 1.6, lx, h - 0.8, lz);
    const bulb = new THREE.SphereGeometry(0.42, 10, 8);
    bulb.translate(lx, h - 1.75, lz);
    put(mats.lamp, bulb, false);
    const cone = new THREE.ConeGeometry(0.9, 0.6, 10, 1, true);
    cone.translate(lx, h - 1.45, lz);
    put(trim, cone, false);
  }
  generation.pieceNow = null;

  // collision mesh for bullets and the camera (not rendered)
  const collisionGeometry = mergeGeometries(solid);
  const collisionMesh = new THREE.Mesh(collisionGeometry, new THREE.MeshBasicMaterial());
  collisionMesh.updateMatrixWorld(true);
  collisionGeometry.computeBoundingSphere();
  bindPieces(solid, collisionMesh);
  occluders.push(collisionMesh);
  const cameraMesh = new THREE.Mesh(mergeGeometries([...solid, ...cameraOnly]), collisionMesh.material);
  bindPieces([...solid, ...cameraOnly], cameraMesh);
  registerCameraMesh(cameraMesh);

  const lamp = frame.localToWorld(new THREE.Vector3(livingCx, h - 1.75, 0.6));
  const house = {
    district: place?.name, group: frame, width: w, depth: d, w, d, h, x, z, roofHex, floorY, cos, sin, angle, rise, run, partitionX, roofPiece,
    reach2: (Math.hypot(w, d) / 2 + ROOF_OV + 4) ** 2, porchHalf: (DOOR_W + 3.4) / 2, lamp,
    chestSpot: frame.localToWorld(new THREE.Vector3(w / 2 - WALL_T / 2 - 1.8, 0, big ? d / 2 - 4.9 : 0.6)),
    support: { walls: outerWalls },
  };
  for (const p of [...outerWalls, roofPiece]) p.house = house;
  houses.push(house);
  registerHouse(house);
  return house;
}

/* =====================================================================
   Buildings with several storeys: townhouses, shops, offices, warehouses, towers
   ===================================================================== */
const STOREY = 6, STAIR_RUN = 9, STAIR_BAND = 3.1, STAIR_STEPS = 15, BULKHEAD_H = 5.4;
/**
 * Same interface as makeBuilding's houses (door in the middle of the front, +z), plus `storeys`: the stairs go
 * back and forth along the back wall in two lanes, one flight per storey (and up to the roof when it's flat),
 * every floor has windows, a lamp and a bit of furniture.
 */
function makeBlock(x, z, angle, { place, w, d, floors = 2, roof = 'flat', wallHex, roofHex, style = 'house' }) {
  w = Math.max(w, 14);
  d = Math.max(d, 12);
  const F = floors, H = F * STOREY;
  const access = roof === 'flat';
  const flights = access ? F : F - 1;
  const floorY = terrainY(x, z) + 0.25;
  const frame = new THREE.Object3D();
  frame.position.set(x, floorY, z);
  frame.rotation.y = angle;
  frame.updateMatrixWorld(true);
  const solid = [];
  const cameraOnly = [];
  const walls = wallMat(wallHex), roofM = wallMat(roofHex);
  const modern = style === 'office' || style === 'tower' || style === 'shop' || style === 'works';
  const trim = modern ? stdMat('#3d434a', 0.6, 0.3) : mats.darkWood;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const toWorldX = (lx, lz) => x + lx * cos + lz * sin;
  const toWorldZ = (lx, lz) => z - lx * sin + lz * cos;
  const put = (material, geometry, collide, camOnly = false) => {
    if (geometry.index) {
      const plain = geometry.toNonIndexed();
      geometry.dispose();
      geometry = plain;
    }
    if (!geometry.attributes.uv) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(geometry.attributes.position.count * 2), 2));
    geometry.applyMatrix4(frame.matrixWorld);
    tagGeometry(geometry);
    if (!buildingParts.has(material)) buildingParts.set(material, []);
    buildingParts.get(material).push(geometry);
    if (collide) solid.push(geometry);
    else if (camOnly) cameraOnly.push(geometry);
  };
  const block = (lx, lz, hx, hz, y0, y1) => addBoxCollider(toWorldX(lx, lz), toWorldZ(lx, lz), angle, hx, hz, floorY + y0, floorY + y1);
  const box = (material, sx, sy, sz, px, py, pz, { collide = true, solidBlock = false, rot = null } = {}) => {
    const g = new THREE.BoxGeometry(sx, sy, sz);
    if (rot) g.applyMatrix4(_m4.makeRotationFromEuler(_eu.set(rot[0], rot[1], rot[2], 'YXZ')));
    g.translate(px, py, pz);
    put(material, g, collide);
    if (solidBlock) block(px, pz, sx / 2, sz / 2, py - sy / 2, py + sy / 2);
  };
  /** One storey of wall (from y0, wallH tall) with openings given in absolute heights. */
  const wall = (axis, pos, len, openings, y0, wallH, material = walls) => {
    const cuts = [-len / 2, len / 2];
    for (const o of openings) cuts.push(o.c - o.w / 2, o.c + o.w / 2);
    cuts.sort((a, b) => a - b);
    for (let i = 0; i < cuts.length - 1; i++) {
      const a = cuts[i], b = cuts[i + 1];
      if (b - a < 0.02) continue;
      const mid = (a + b) / 2;
      const o = openings.find((op) => mid > op.c - op.w / 2 && mid < op.c + op.w / 2);
      const spans = o ? [[y0, o.b], [o.t, y0 + wallH]] : [[y0, y0 + wallH]];
      for (const [v0, v1] of spans) {
        if (v1 - v0 < 0.02) continue;
        const blocks = v0 - y0 < 2.6;
        if (axis === 'x') box(material, b - a, v1 - v0, WALL_T, mid, (v0 + v1) / 2, pos, { solidBlock: blocks });
        else box(material, WALL_T, v1 - v0, b - a, pos, (v0 + v1) / 2, mid, { solidBlock: blocks });
      }
      // windows are glass: nobody walks or jumps through them (bullets still do)
      if (o && o.b > y0 + 0.01) {
        if (axis === 'x') block(mid, pos, (b - a) / 2, WALL_T / 2, y0, o.t);
        else block(pos, mid, WALL_T / 2, (b - a) / 2, y0, o.t);
      }
    }
  };
  const windowDeco = (axis, pos, o, outward) => {
    const fw = 0.22, depth = WALL_T + 0.2, cy = (o.b + o.t) / 2, hgt = o.t - o.b;
    const along = (u, v, su, sv, sd, m = trim, off = 0) => {
      if (axis === 'x') box(m, su, sv, sd, u, v, pos + off, { collide: false });
      else box(m, sd, sv, su, pos + off, v, u, { collide: false });
    };
    along(o.c - o.w / 2 - fw / 2, cy, fw, hgt + fw * 2, depth);
    along(o.c + o.w / 2 + fw / 2, cy, fw, hgt + fw * 2, depth);
    along(o.c, o.t + fw / 2, o.w, fw, depth);
    along(o.c, o.b - fw / 2, o.w + 0.4, fw, depth + 0.3, trim, outward * 0.12);
    if (!modern) along(o.c, cy, 0.12, hgt, 0.16);
    if (axis === 'x') { const g = new THREE.BoxGeometry(o.w, hgt, 0.06); g.translate(o.c, cy, pos); put(mats.glass, g, false, true); }
    else { const g = new THREE.BoxGeometry(0.06, hgt, o.w); g.translate(pos, cy, o.c); put(mats.glass, g, false, true); }
  };
  const big = modern;
  const winRow = (len, y0) => {
    const ww = big ? 3.2 : 2.4, b = y0 + (big ? 1.5 : 2.1), t = y0 + (big ? 4.9 : 4.6);
    const n = Math.max(1, Math.floor((len - 1.5) / (big ? 4.4 : 5.4)));
    const out = [];
    for (let i = 0; i < n; i++) out.push({ c: -len / 2 + (len / n) * (i + 0.5), w: ww, b, t });
    return out;
  };

  // stairs: lane A against the back wall, lane B in front of it; even flights climb along +x in A, odd ones along -x in B
  const zA = -d / 2 + WALL_T / 2 + STAIR_BAND / 2, zB = zA + STAIR_BAND;
  const sx0 = -STAIR_RUN / 2, sx1 = STAIR_RUN / 2;
  const holeOf = (j) => { const bz = j % 2 ? zB : zA; return { x0: sx0, x1: sx1, z0: bz - STAIR_BAND / 2, z1: bz + STAIR_BAND / 2 }; };
  // the room in front of the stairs; furniture and chests keep a walkway clear along the stairs
  const roomZ0 = zB + STAIR_BAND / 2 + 0.6, roomZ1 = d / 2 - WALL_T / 2 - 0.5, roomZ = (roomZ0 + 1.5 + roomZ1) / 2;

  // ground floor, foundation & porch (like the houses)
  box(mats.floorboards, w, 0.3, d, 0, -0.15, 0);
  box(mats.stone, w + 1.0, 1.7, d + 1.0, 0, -1.0, 0);
  box(mats.stone, DOOR_W + 3.4, 0.3, 2.8, 0, -0.15, d / 2 + WALL_T / 2 + 1.4);
  box(mats.stone, DOOR_W + 2.4, 0.3, 1.2, 0, -0.45, d / 2 + WALL_T / 2 + 3.3);

  // walls, storey by storey
  const wallPieces = [], furniture = [];
  for (let s = 0; s < F; s++) {
    const y0 = s * STOREY;
    let front = winRow(w, y0);
    if (s === 0) {
      front = style === 'shop'
        ? [-1, 1].map((k) => ({ c: k * (DOOR_W / 2 + 3.3), w: 4.6, b: 1.0, t: 4.6 })).filter((o) => Math.abs(o.c) + o.w / 2 < w / 2 - 0.9)
        : front.filter((o) => Math.abs(o.c) - o.w / 2 > DOOR_W / 2 + 0.7);
      front.push({ c: 0, w: DOOR_W, b: 0, t: DOOR_H });
    }
    const back = winRow(w, y0), side = winRow(d, y0);
    // every side of every storey is a wall of its own (with its windows and the trim band at its foot)
    const four = [];
    wallPieces.push(four);
    four.push(inPiece(newPiece('WALL'), () => {
      wall('x', d / 2, w + WALL_T, front, y0, STOREY);
      facade(place, box, wallMat, w, d, y0, STOREY, front);
      front.forEach((o) => { if (o.b > y0 + 0.01) windowDeco('x', d / 2, o, 1); });
      if (s > 0) box(trim, w + 0.9, 0.4, 0.25, 0, y0, d / 2 + WALL_T / 2 + 0.1, { collide: false });
      if (s === 0) {
        // door frame
        box(trim, 0.32, DOOR_H + 0.3, WALL_T + 0.24, -DOOR_W / 2 - 0.16, (DOOR_H + 0.3) / 2, d / 2);
        box(trim, 0.32, DOOR_H + 0.3, WALL_T + 0.24, DOOR_W / 2 + 0.16, (DOOR_H + 0.3) / 2, d / 2);
        box(trim, DOOR_W + 0.64, 0.32, WALL_T + 0.24, 0, DOOR_H + 0.16, d / 2);
        if (style === 'shop') box(wallMat(roofHex), w * 0.7, 1.3, 0.3, 0, DOOR_H + 0.95, d / 2 + WALL_T / 2 + 0.2, { collide: false }); // sign board
        if (style === 'shop' || style === 'works') box(trim, DOOR_W + 3, 0.25, 2.2, 0, DOOR_H + 0.4, d / 2 + WALL_T / 2 + 1.1, { collide: false }); // canopy
      }
    }));
    four.push(inPiece(newPiece('WALL'), () => {
      wall('x', -d / 2, w + WALL_T, back, y0, STOREY);
      back.forEach((o) => windowDeco('x', -d / 2, o, -1));
      if (s > 0) box(trim, w + 0.9, 0.4, 0.25, 0, y0, -d / 2 - WALL_T / 2 - 0.1, { collide: false });
    }));
    for (const sx of [-1, 1]) {
      four.push(inPiece(newPiece('WALL'), () => {
        wall('z', sx * w / 2, d - WALL_T, side, y0, STOREY);
        side.forEach((o) => windowDeco('z', sx * w / 2, o, sx));
        if (s > 0) box(trim, 0.25, 0.4, d + 0.9, sx * (w / 2 + WALL_T / 2 + 0.1), y0, 0, { collide: false });
      }));
    }
  }
  // corner posts
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(trim, 0.7, H + 0.2, 0.7, sx * w / 2, (H + 0.2) / 2, sz * d / 2);

  // floors between storeys, with the opening where the stairs come up
  const slab = (material, top, thick, hole, over = 0) => {
    // (floors stop inside the walls, so their edges don't flicker against the wall faces; the roof overhangs)
    const e = over > 0 ? WALL_T / 2 + over : -0.05;
    const X0 = -w / 2 - e, X1 = w / 2 + e, Z0 = -d / 2 - e, Z1 = d / 2 + e;
    const cy = top - thick / 2;
    const rect = (a0, a1, b0, b1) => { if (a1 - a0 > 0.02 && b1 - b0 > 0.02) box(material, a1 - a0, thick, b1 - b0, (a0 + a1) / 2, cy, (b0 + b1) / 2); };
    if (!hole) { rect(X0, X1, Z0, Z1); return; }
    rect(X0, hole.x0, Z0, Z1);
    rect(hole.x1, X1, Z0, Z1);
    rect(hole.x0, hole.x1, Z0, hole.z0);
    rect(hole.x0, hole.x1, hole.z1, Z1);
  };
  /** Railing along a floor opening (also keeps people from walking into it). */
  const rail = (ax, az, bx, bz, top) => {
    const len = Math.hypot(bx - ax, bz - az), cx = (ax + bx) / 2, cz = (az + bz) / 2, alongX = Math.abs(bx - ax) > Math.abs(bz - az);
    box(trim, alongX ? len : 0.14, 0.14, alongX ? 0.14 : len, cx, top + 1.2, cz, { collide: false });
    const n = Math.max(2, Math.round(len / 1.5));
    for (let i = 0; i <= n; i++) box(trim, 0.12, 1.2, 0.12, ax + ((bx - ax) * i) / n, top + 0.6, az + ((bz - az) * i) / n, { collide: false });
    block(cx, cz, alongX ? len / 2 : 0.1, alongX ? 0.1 : len / 2, top - 0.3, top + 1.25);
  };
  // every floor breaks on its own (with its railings); the top one is the roof (a flat one comes with what's on
  // it, a gable roof with the ceiling under it)
  const slabPieces = [null], flightPieces = [];
  let roofPiece = null, bulkPiece = null;
  for (let k = 1; k <= F; k++) {
    const j = k - 1, hole = j < flights ? holeOf(j) : null, top = k * STOREY;
    const piece = newPiece(k === F ? 'ROOF' : 'FLOOR');
    slabPieces.push(piece);
    if (k === F) roofPiece = piece;
    generation.pieceNow = piece;
    if (k === F && !access) {
      box(mats.ceiling, w + WALL_T, 0.35, d + WALL_T, 0, H + 0.175, 0); // ceiling under the gable roof
      generation.pieceNow = null;
      continue;
    }
    if (k === F) slab(roofM, top, 0.6, hole, 0.3);
    else slab(mats.floorboards, top, 0.45, hole);
    generation.pieceNow = null;
    if (!hole) continue;
    if (k === F) {
      // stair housing on the roof, open on the side the stairs come out
      bulkPiece = generation.pieceNow = newPiece('WALL', 250);
      const closedX = j % 2 ? hole.x1 : hole.x0, openX = j % 2 ? hole.x0 : hole.x1;
      const len = hole.x1 - hole.x0 + WALL_T, cx = (hole.x0 + hole.x1) / 2, cz = (hole.z0 + hole.z1) / 2, wz = hole.z1 - hole.z0;
      for (const ez of [hole.z0, hole.z1]) {
        box(walls, len, BULKHEAD_H, WALL_T, cx, top + BULKHEAD_H / 2, ez);
        block(cx, ez, len / 2, WALL_T / 2, top - 0.3, top + BULKHEAD_H);
      }
      box(walls, WALL_T, BULKHEAD_H, wz + WALL_T, closedX, top + BULKHEAD_H / 2, cz);
      block(closedX, cz, WALL_T / 2, wz / 2, top - 0.3, top + BULKHEAD_H);
      box(roofM, len + 0.7, 0.4, wz + 0.9, cx, top + BULKHEAD_H + 0.2, cz);
      if (place?.theme === 'city' && F >= 5) {
        const y = top + BULKHEAD_H + 0.4;
        for (let step = 0; step < 3; step++) {
          const width = 3.6 - step;
          block(cx, cz, width / 2, width / 2, y + step * 2, y + step * 2 + 2);
          box(wallMat('#214263'), width, 1.6, width, cx, y + step * 2 + 0.8, cz);
          box(mats.gold, width + 0.2, 0.4, width + 0.2, cx, y + step * 2 + 1.8, cz);
        }
        block(cx, cz, 0.18, 0.18, y + 6, y + 14);
        box(trim, 0.36, 8, 0.36, cx, y + 10, cz, { collide: false });
        box(mats.lamp, 0.66, 0.85, 0.66, cx, y + 14, cz, { collide: false });
      }
      for (const ez of [hole.z0, hole.z1]) box(trim, 0.34, BULKHEAD_H, 0.34, openX, top + BULKHEAD_H / 2, ez, { collide: false });
      generation.pieceNow = null;
      continue;
    }
    generation.pieceNow = piece;
    rail(hole.x0, hole.z1, hole.x1, hole.z1, top);
    if (j % 2) rail(hole.x0, hole.z0, hole.x1, hole.z0, top);
    const startX = j % 2 ? hole.x1 : hole.x0;
    rail(startX, hole.z0, startX, hole.z1, top);
    generation.pieceNow = null;
  }
  // the steps
  const rise = STOREY / STAIR_STEPS, tread = STAIR_RUN / STAIR_STEPS;
  const stepMat = modern ? stdMat('#8d8f92', 0.85) : mats.interiorWood;
  for (let j = 0; j < flights; j++) {
    const bz = j % 2 ? zB : zA, dir = j % 2 ? -1 : 1, startX = dir > 0 ? sx0 : sx1;
    flightPieces.push(generation.pieceNow = newPiece('STAIRS'));
    for (let i = 0; i < STAIR_STEPS; i++) {
      const top = j * STOREY + (i + 1) * rise, hgt = Math.min((i + 1) * rise, 1.1);
      box(stepMat, tread + 0.03, hgt, STAIR_BAND - 0.2, startX + dir * (i + 0.5) * tread, top - hgt / 2, bz, { collide: false });
    }
    // nobody gets in under the flight. From the sides: invisible walls along the lane, as high as the steps
    // (whoever gets over them is on the stairs); the people on the stairs are inside the lane and never touch them.
    // From the landing at the top end: a block that only reaches 2.35 m up, so it stops people on this floor
    // (walking or jumping) but not the ones on that part of the stairs, who are always higher.
    const sides = j % 2 ? [zB - STAIR_BAND / 2, zB + STAIR_BAND / 2] : [zA + STAIR_BAND / 2]; // (lane A: the back wall)
    for (const sz of sides) {
      for (let k = 0; k < 6; k++) {
        const f0 = 0.1 + (0.9 * k) / 6, f1 = 0.1 + (0.9 * (k + 1)) / 6;
        const a = startX + dir * f0 * STAIR_RUN, b = startX + dir * f1 * STAIR_RUN;
        block((a + b) / 2, sz, Math.abs(b - a) / 2, 0.1, j * STOREY - 0.3, j * STOREY + 0.2 + f1 * STOREY);
      }
    }
    const a = startX + dir * 0.5 * STAIR_RUN, b = startX + dir * STAIR_RUN;
    block((a + b) / 2, bz, Math.abs(b - a) / 2, STAIR_BAND / 2 - 0.05, j * STOREY - 0.3, j * STOREY + 2.35);
    generation.pieceNow = null;
  }

  // roof
  let rise2 = 0, run2 = 0;
  generation.pieceNow = roofPiece;
  if (access) {
    skyline(place, box, wallMat, w, d, H, F);
    // parapet (low enough to step over) and a few rooftop things
    const py = H + 0.5;
    box(walls, w + WALL_T + 0.6, 1.0, 0.35, 0, py, d / 2 + WALL_T / 2 + 0.12, { collide: false });
    box(walls, w + WALL_T + 0.6, 1.0, 0.35, 0, py, -d / 2 - WALL_T / 2 - 0.12, { collide: false });
    box(walls, 0.35, 1.0, d + WALL_T + 0.6, -w / 2 - WALL_T / 2 - 0.12, py, 0, { collide: false });
    box(walls, 0.35, 1.0, d + WALL_T + 0.6, w / 2 + WALL_T / 2 + 0.12, py, 0, { collide: false });
    const metal = stdMat('#8c949a', 0.5, 0.4);
    box(metal, 2.4, 1.5, 1.8, w / 2 - 2.6, H + 0.75, d / 2 - 2.4, { solidBlock: true });
    if (style === 'tower' || F >= 5) {
      box(metal, 0.3, 9, 0.3, -w / 2 + 2, H + 4.5, d / 2 - 2, { collide: false });
      const tip = new THREE.SphereGeometry(0.35, 8, 6);
      tip.translate(-w / 2 + 2, H + 9.1, d / 2 - 2);
      put(glowMat('#ff6a5a', '#ff2a1a', 1.6), tip, false);
    }
  } else {
    // gable roof, like the houses'
    rise2 = ridgeHeight(place?.theme, d);
    run2 = d / 2 + ROOF_OV;
    const slope = Math.atan2(rise2, d / 2), slabLen = run2 / Math.cos(slope), roofBase = H + 0.35;
    for (const side of [-1, 1]) box(roofM, w + ROOF_OV * 2, 0.42, slabLen, 0, roofBase + rise2 - (run2 / 2) * Math.tan(slope) + 0.2, side * run2 / 2, { rot: [side * slope, 0, 0] });
    const gable = new THREE.Shape([new THREE.Vector2(-d / 2 - WALL_T / 2, 0), new THREE.Vector2(d / 2 + WALL_T / 2, 0), new THREE.Vector2(0, rise2)]);
    for (const side of [-1, 1]) {
      const g = new THREE.ExtrudeGeometry(gable, { depth: WALL_T, bevelEnabled: false });
      g.translate(0, 0, -WALL_T / 2);
      g.rotateY(Math.PI / 2);
      g.translate(side * w / 2, roofBase, 0);
      put(walls, g, true);
    }
    box(trim, w + ROOF_OV * 2 + 0.3, 0.4, 0.6, 0, roofBase + rise2 + 0.45, 0);
    box(mats.stone, 1.5, rise2 + 3, 1.5, w * 0.3, roofBase + rise2 / 2 + 0.6, -d / 4, { collide: false });
  }
  generation.pieceNow = null;

  // furniture: a little on every floor, kept off the door path, the stairs and the chest corner
  const wood = mats.interiorWood, side = -w / 2 + WALL_T / 2;
  const furnish = (s) => {
    const y0 = s * STOREY, kind = s === 0 ? style : ['bed', 'lounge', 'crates'][(s + Math.round(x)) % 3];
    const depth = Math.max(1.4, roomZ1 - roomZ0 - 1.7);
    const item = (fn, hp) => (furniture[s] ||= []).push(inPiece(newPiece('FURNITURE', hp), fn));
    if (kind === 'shop') {
      item(() => box(wood, 1.4, 1.6, depth, side + 1.2, y0 + 0.8, roomZ, { solidBlock: true }));
      item(() => box(trim, 0.6, 4.2, depth * 0.9, w / 2 - WALL_T / 2 - 4.2, y0 + 2.1, roomZ, { solidBlock: true }));
    } else if (kind === 'office' || kind === 'tower') {
      for (const dz of [-0.9, 0.9]) {
        if (Math.abs(dz) > depth / 2) continue;
        item(() => {
          box(wood, 3.0, 0.2, 1.4, side + 2.2, y0 + 1.6, roomZ + dz);
          block(side + 2.2, roomZ + dz, 1.5, 0.7, y0, y0 + 1.7);
          box(stdMat('#2c3036', 0.5), 1.2, 0.9, 0.12, side + 2.2, y0 + 2.2, roomZ + dz - 0.35, { collide: false });
        });
      }
    } else if (kind === 'works' || kind === 'crates') {
      const crate = stdMat('#9c7a4c', 0.9);
      item(() => {
        box(crate, 2.2, 2.2, 2.2, side + 1.6, y0 + 1.1, roomZ, { solidBlock: true });
        box(crate, 1.6, 1.6, 1.6, side + 1.7, y0 + 3.0, roomZ + 0.2, { collide: false });
      }, 150);
      if (w > 18) item(() => box(crate, 2.2, 2.2, 2.2, side + 4.2, y0 + 1.1, roomZ - 0.3, { solidBlock: true }));
    } else if (kind === 'bed') {
      item(() => {
        box(wood, 3.0, 0.9, Math.min(4.4, depth), side + 1.8, y0 + 0.45, roomZ, { solidBlock: true });
        box(mats.linen, 2.8, 0.4, Math.min(4.1, depth - 0.2), side + 1.8, y0 + 1.1, roomZ);
      });
    } else {
      // table + couch (houses' ground floor, lounges)
      item(() => {
        box(mats.cushion, 1.5, 1.0, Math.min(4.2, depth), side + 1.0, y0 + 0.5, roomZ, { solidBlock: true });
        box(mats.cushion, 0.45, 1.5, Math.min(4.2, depth), side + 0.45, y0 + 1.25, roomZ);
      });
      item(() => {
        box(wood, 2.4, 0.2, 1.4, side + 3.4, y0 + 1.2, roomZ);
        block(side + 3.4, roomZ, 1.2, 0.7, y0, y0 + 1.3);
      });
    }
    // lamp
    const bulb = new THREE.SphereGeometry(0.4, 10, 8);
    bulb.translate(0, y0 + STOREY - 1.5, roomZ);
    put(mats.lamp, bulb, false);
    box(trim, 0.08, 1.0, 0.08, 0, y0 + STOREY - 0.9, roomZ, { collide: false });
  };
  for (let s = 0; s < F; s++) furnish(s);

  // collision mesh for bullets and the camera (not rendered)
  const collisionGeometry = mergeGeometries(solid);
  const collisionMesh = new THREE.Mesh(collisionGeometry, new THREE.MeshBasicMaterial());
  collisionMesh.updateMatrixWorld(true);
  collisionGeometry.computeBoundingSphere();
  bindPieces(solid, collisionMesh);
  occluders.push(collisionMesh);
  const cameraMesh = new THREE.Mesh(mergeGeometries([...solid, ...cameraOnly]), collisionMesh.material);
  bindPieces([...solid, ...cameraOnly], cameraMesh);
  registerCameraMesh(cameraMesh);

  // chests: one on the ground floor (bots loot those), more upstairs and on tall roofs
  const chestX = w / 2 - WALL_T / 2 - 1.8;
  const extraChests = [];
  for (let s = 1; s < F; s++) {
    if (s === F - 1 || random() < 0.35) {
      const p = frame.localToWorld(new THREE.Vector3(chestX, 0, roomZ));
      extraChests.push({ x: p.x, z: p.z, y: floorY + s * STOREY, ry: angle - Math.PI / 2 });
    }
  }
  if (access && F >= 4) {
    const p = frame.localToWorld(new THREE.Vector3(-w / 2 + 3, 0, d / 2 - 3));
    extraChests.push({ x: p.x, z: p.z, y: floorY + H, ry: angle });
  }
  const house = {
    district: place?.name, group: frame, width: w, depth: d, w, d, h: H, x, z, roofHex, floorY, cos, sin, angle, rise: rise2, run: run2, partitionX: null,
    reach2: (Math.hypot(w, d) / 2 + ROOF_OV + 4) ** 2, porchHalf: (DOOR_W + 3.4) / 2,
    lamp: frame.localToWorld(new THREE.Vector3(0, STOREY - 1.5, roomZ)),
    chestSpot: frame.localToWorld(new THREE.Vector3(chestX, 0, roomZ)),
    extraChests,
    storeys: { n: F, flights, access, x0: sx0, x1: sx1, zA, zB, band: STAIR_BAND, roomZ, slabPieces, flightPieces, bulkPiece, wallPieces, furniture },
    roofPiece,
  };
  // (what stands on what: see settleHouse)
  for (const p of [...wallPieces.flat(), ...slabPieces.slice(1), ...flightPieces, ...furniture.flat().filter(Boolean), bulkPiece].filter(Boolean)) p.house = house;
  houses.push(house);
  registerHouse(house);
  return house;
}

// Bake opaque paint into the vertices after all collision meshes have been
// built. Extra district palettes then cost no extra draw calls. Keep the
// original geometry objects so bindPieces still sees their owner and ranges.
function batchPaint() {
  const regions = new Map();
  for (const paint of wallMats.values()) {
    const parts = buildingParts.get(paint);
    if (!parts) continue;
    buildingParts.delete(paint);
    for (const g of parts) {
      const pos = g.attributes.position;
      const key = Math.round(pos.getX(0) / 240) + ',' + Math.round(pos.getZ(0) / 240);
      if (!regions.has(key)) regions.set(key, []);
      const colors = new Float32Array(pos.count * 3);
      for (let j = 0; j < colors.length; j += 3) paint.color.toArray(colors, j);
      g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      regions.get(key).push(g);
    }
  }
  for (const parts of regions.values()) {
    buildingParts.set(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 }), parts);
  }
}

function finalizeBuildings() {
  batchPaint();
  for (const [material, geometries] of buildingParts) {
    const merged = mergeGeometries(geometries);
    // geometries that are also part of a collision mesh were merged there already; drop our references
    const mesh = new THREE.Mesh(merged, material);
    bindPieces(geometries, mesh);
    mesh.castShadow = material !== mats.glass && material !== mats.lamp;
    mesh.receiveShadow = material !== mats.glass;
    if (material === mats.glass) mesh.renderOrder = 3;
    scene.add(mesh);
  }
  buildingParts.clear();
}

export { houses, housesNear, houseOccluders, buildingParts, WALL_T, ROOF_OV, _m4, _eu, makeBuilding, STOREY, STAIR_RUN, BULKHEAD_H, makeBlock, finalizeBuildings };
