import { districts } from '../config/districts.js';
import * as THREE from 'three';
import { scene } from '../engine/scene.js';
import { ISLANDS, landEdge, locations, pads, padDistance, terrainY } from './terrain.js';
import { random } from './random.js';
import { mat, mats } from '../graphics/materials.js';
import { newPiece, inPiece, instancePiece } from './pieces.js';
import { COLL_CELL, cellKey, addCircleCollider } from '../physics/colliders.js';
import { TAU } from '../core/math.js';
import { sharedVertices } from '../graphics/sharedVertices.js';
import { lookKind } from '../graphics/look/materials.js';

/* =====================================================================
   Vegetation & rocks (instanced, with collision circles)
   ===================================================================== */
const occluders = [];
const BROAD_CAP = 650, PINE_CAP = 700, BUSH_CAP = 930, ROCK_CAP = 470;
const BROAD_HEIGHT = 7, PINE_HEIGHT = 9;
// (instanced things have materials of their own: sharing one with a single object makes three.js work out its shader
// again at every switch, several times a frame)
const trunkBark = mat('#6b4c35');
const broadTrunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.42, 0.72, BROAD_HEIGHT, 7).translate(0, BROAD_HEIGHT / 2, 0), trunkBark, BROAD_CAP);
const broadCrowns = new THREE.InstancedMesh(sharedVertices(new THREE.IcosahedronGeometry(1, 1)), mats.leaf, BROAD_CAP * 3);
const pineTrunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.3, 0.55, PINE_HEIGHT, 6).translate(0, PINE_HEIGHT / 2, 0), trunkBark, PINE_CAP);
const pineCones = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 8).translate(0, 0.5, 0), mats.needles, PINE_CAP * 3);
const bushes = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), mats.bush, BUSH_CAP);
const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), mats.rock, ROCK_CAP);
for (const mesh of [broadTrunks, broadCrowns, pineTrunks, pineCones, bushes, rocks]) {
  mesh.count = 0;
  mesh.castShadow = mesh !== bushes;
  mesh.receiveShadow = true;
  scene.add(mesh);
}
occluders.push(broadTrunks, pineTrunks, rocks);
const solidSpots = [];
const node = new THREE.Object3D();
const color = new THREE.Color();
const placeInstance = (mesh, x, y, z, sx, sy, sz, yaw = 0, tilt = 0) => {
  node.position.set(x, y, z);
  node.rotation.set(tilt, yaw, tilt * 0.6);
  node.scale.set(sx, sy, sz);
  node.updateMatrix();
  mesh.setMatrixAt(mesh.count++, node.matrix);
};
const tintInstance = (mesh, hex, jitter = 0.25) => {
  mesh.setColorAt(mesh.count - 1, color.set(hex).multiplyScalar(1 - jitter / 2 + random() * jitter));
};
/** A random point on land (seeded, so the island is the same for everyone). */
function landSample(maxEdge = 0.8, isl = ISLANDS.main) {
  for (let i = 0; i < 40; i++) {
    const x = isl.x + (random() * 2 - 1) * isl.max, z = isl.z + (random() * 2 - 1) * isl.max;
    if (landEdge(x, z) < maxEdge) return { x, z };
  }
  return { x: isl.x, z: isl.z };
}
const spotFree = (x, z, gap) => {
  if (landEdge(x, z) > 0.84) return false;
  for (const pad of pads) if (padDistance(pad, x, z) < pad.inner + gap) return false;
  for (const spot of solidSpots) if (Math.hypot(x - spot.x, z - spot.z) < spot.r + gap) return false;
  return true;
};

function habitat(x, z) {
  let nearest, limit = 113 ** 2;
  for (const p of locations) {
    const d = (x - p.x) ** 2 + (z - p.z) ** 2;
    if (d < limit) { nearest = p; limit = d; }
  }
  return nearest;
}

function makeBroadTree(x, z, s) {
  if (broadTrunks.count >= BROAD_CAP) return;
  const base = terrainY(x, z) - 0.4, yaw = random() * TAU;
  const piece = newPiece('TREE');
  placeInstance(broadTrunks, x, base, z, s, s, s, yaw);
  instancePiece(piece, broadTrunks, broadTrunks.count - 1);
  const leaves = districts[habitat(x, z)?.name]?.leaves || ['#4b7a45', '#698f40'];
  const blobs = [[0, 7.6, 0, 3.4], [1.7, 6.6, 0.8, 2.5], [-1.4, 6.9, -1.2, 2.6]];
  for (const [ox, oy, oz, r] of blobs) {
    const c = Math.cos(yaw), sn = Math.sin(yaw);
    placeInstance(broadCrowns, x + (ox * c + oz * sn) * s, base + oy * s, z + (-ox * sn + oz * c) * s, r * s, r * s * 0.86, r * s, random() * TAU, (random() - 0.5) * 0.3);
    tintInstance(broadCrowns, leaves[random() < 0.5 ? 0 : 1]);
    instancePiece(piece, broadCrowns, broadCrowns.count - 1);
  }
  inPiece(piece, () => addCircleCollider(x, z, 0.62 * s + 0.1, base, base + BROAD_HEIGHT * s));
  solidSpots.push({ x, z, r: 1.4 * s });
}

function makePine(x, z, s) {
  if (pineTrunks.count >= PINE_CAP) return;
  const base = terrainY(x, z) - 0.4, yaw = random() * TAU;
  const piece = newPiece('TREE');
  placeInstance(pineTrunks, x, base, z, s, s, s, yaw);
  instancePiece(piece, pineTrunks, pineTrunks.count - 1);
  const lodge = habitat(x, z)?.layout === 'lodge';
  for (let tier = 0; tier < 3; tier++) {
    const r = (3.5 - tier * 0.95) * s, h = (5.4 - tier * 0.95) * s * (lodge ? 1.65 : 1);
    placeInstance(pineCones, x, base + (3.2 + tier * (lodge ? 4.7 : 2.9)) * s, z, r, h, r, yaw + tier);
    tintInstance(pineCones, lodge ? ['#143c40', '#185546', '#297862'][tier] : tier === 2 ? '#3f6e4a' : '#2f5b40', 0.2);
    instancePiece(piece, pineCones, pineCones.count - 1);
  }
  inPiece(piece, () => addCircleCollider(x, z, 0.5 * s + 0.1, base, base + PINE_HEIGHT * s));
  solidSpots.push({ x, z, r: 1.2 * s });
}

function makeBush(x, z, s) {
  if (bushes.count >= BUSH_CAP) return;
  placeInstance(bushes, x, terrainY(x, z) + 0.3 * s, z, 1.5 * s, 1.05 * s, 1.4 * s, random() * TAU);
  tintInstance(bushes, random() < 0.5 ? '#4f7a3f' : '#66894a', 0.3);
  // bushes break too (no collider: you walk through them; the pickaxe finds them in bushGrid)
  const piece = newPiece('BUSH', 50, { x, z, r: 1.3 * s, y: terrainY(x, z) });
  instancePiece(piece, bushes, bushes.count - 1);
  const reach = piece.r + 5; // (found from the cells around it too)
  for (let ix = Math.floor((x - reach) / COLL_CELL); ix <= Math.floor((x + reach) / COLL_CELL); ix++) {
    for (let iz = Math.floor((z - reach) / COLL_CELL); iz <= Math.floor((z + reach) / COLL_CELL); iz++) {
      const key = cellKey(ix, iz);
      if (!bushGrid.has(key)) bushGrid.set(key, []);
      bushGrid.get(key).push(piece);
    }
  }
}
const bushGrid = new Map();

function makeRock(x, z, s) {
  if (rocks.count >= ROCK_CAP) return;
  const sx = 1.35 * s, sy = (0.75 + random() * 0.45) * s, sz = 1.1 * s;
  placeInstance(rocks, x, terrainY(x, z) + sy * 0.35, z, sx, sy, sz, random() * TAU, (random() - 0.5) * 0.4);
  const stone = random() < 0.5 ? '#a9ab9f' : '#8e9488';
  tintInstance(rocks, districts[habitat(x, z)?.name]?.rock || stone, 0.26);
  const piece = newPiece('ROCK');
  instancePiece(piece, rocks, rocks.count - 1);
  inPiece(piece, () => addCircleCollider(x, z, Math.max(sx, sz) * 0.88, -1e9, terrainY(x, z) + sy * 1.2));
  solidSpots.push({ x, z, r: Math.max(sx, sz) + 0.6 });
}

const nearLocation = (x, z, theme, radius) => locations.some((p) => p.theme === theme && Math.hypot(x - p.x, z - p.z) < radius);
function scatterNature() {
  meadow(ISLANDS.main, 1300);
  meadow(ISLANDS.arena, 160);
  // mostly scattered trees with a few small groves; pines dominate around Pinewatch, open fields around Sunmeadow
  const groves = Array.from({ length: 44 }, () => {
    const p = landSample(0.7);
    return { x: p.x, z: p.z, spread: 8 + random() * 7 };
  });
  let attempts = 0;
  while (broadTrunks.count + pineTrunks.count < 1050 && attempts++ < 26000) {
    let x, z, gap = 6;
    if (random() < 0.22) {
      const c = groves[Math.floor(random() * groves.length)];
      const a = random() * TAU, r = Math.sqrt(random()) * c.spread;
      x = c.x + Math.cos(a) * r; z = c.z + Math.sin(a) * r; gap = 3;
    } else {
      ({ x, z } = landSample(0.8));
    }
    if (nearLocation(x, z, 'farm', 95) && random() < 0.8) continue;
    if (!spotFree(x, z, gap)) continue;
    const high = THREE.MathUtils.clamp((terrainY(x, z) - 4) / 12, 0, 1);
    const pineChance = nearLocation(x, z, 'pines', 120) ? 0.9 : nearLocation(x, z, 'springs', 90) ? 0.15 : 0.3 + high * 0.4;
    if (random() < pineChance) makePine(x, z, 0.9 + random() * 0.55);
    else makeBroadTree(x, z, 0.85 + random() * 0.55);
  }
  attempts = 0;
  const quarries = locations.filter((p) => p.theme === 'quarry');
  while (rocks.count < ROCK_CAP && attempts++ < 9000) {
    let x, z;
    const nearQuarry = rocks.count < 26 * quarries.length;
    if (nearQuarry) {
      const quarry = quarries[rocks.count % quarries.length];
      const a = random() * TAU, r = 48 + random() * 40;
      x = quarry.x + Math.cos(a) * r; z = quarry.z + Math.sin(a) * r;
    } else {
      ({ x, z } = landSample(0.8));
    }
    if (!spotFree(x, z, 4)) continue;
    const s = 1.3 + random() * 2.2 + (nearQuarry ? 1 : 0);
    makeRock(x, z, s);
    if (random() < 0.4) {
      const b = random() * TAU, ox = x + Math.cos(b) * s * 1.9, oz = z + Math.sin(b) * s * 1.9;
      if (spotFree(ox, oz, 0.5)) makeRock(ox, oz, s * (0.45 + random() * 0.3));
    }
  }
  attempts = 0;
  while (bushes.count < BUSH_CAP && attempts++ < 9000) {
    const { x, z } = landSample(0.8);
    if (!spotFree(x, z, -0.6)) continue;
    makeBush(x, z, 0.7 + random() * 0.7);
  }
  // the Versus arena: a lighter sprinkle of trees, rocks and bushes
  const A = ISLANDS.arena;
  for (let placed = 0, tries = 0; placed < 115 && tries < 4000; tries++) {
    const { x, z } = landSample(0.8, A);
    if (!spotFree(x, z, 6)) continue;
    if (random() < 0.45) makePine(x, z, 0.9 + random() * 0.5); else makeBroadTree(x, z, 0.85 + random() * 0.5);
    placed++;
  }
  for (let placed = 0, tries = 0; placed < 40 && tries < 2000; tries++) {
    const { x, z } = landSample(0.8, A);
    if (!spotFree(x, z, 4)) continue;
    makeRock(x, z, 1.3 + random() * 2);
    placed++;
  }
  for (let placed = 0, tries = 0; placed < 90 && tries < 2000; tries++) {
    const { x, z } = landSample(0.8, A);
    if (!spotFree(x, z, -0.6)) continue;
    makeBush(x, z, 0.7 + random() * 0.7);
    placed++;
  }
  for (const mesh of [broadTrunks, broadCrowns, pineTrunks, pineCones, bushes, rocks]) {
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }
}

// A small, non-blocking fringe around the villages and in the meadows.
// Each tuft uses five triangles. Its independent seed never affects loot.
function meadow(isl, samples) {
  let seed = 1936;
  const next = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const vertices = [];
  for (let n = 0; n < 5; n++) {
    const a = n * 2.4, c = Math.cos(a), s = Math.sin(a);
    vertices.push(0.35 * c - 0.21 * s, -0.2, 0.35 * s + 0.21 * c,
      0.35 * c + 0.21 * s, -0.2, 0.35 * s - 0.21 * c,
      0.68 * c, 0.58 + n * 0.12, 0.68 * s);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geo.computeVertexNormals();
  const grass = new THREE.InstancedMesh(geo,
    lookKind(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 1 }), 'tuft'), samples * 3);
  grass.count = 0;
  grass.receiveShadow = true;
  for (let n = 0; n < samples; n++) {
    const a = TAU * next(), r = Math.sqrt(next()) * isl.coast(a);
    const x = isl.x + r * Math.cos(a), z = isl.z + r * Math.sin(a);
    if (landEdge(x, z) > 0.88 || pads.some(p => padDistance(p, x, z) < p.inner + 3)) continue;
    const place = habitat(x, z);
    const tint = place ? districts[place.name].leaves[1] : '#87a940';
    for (let j = 0; j < 3; j++) {
      const px = x + next() * 4 - 2, pz = z + next() * 4 - 2, s = 0.4 + next() * 0.53;
      placeInstance(grass, px, terrainY(px, pz), pz, s, s, s, TAU * next());
      grass.setColorAt(grass.count - 1, color.set(tint).multiplyScalar(0.48 + next() * 0.54));
    }
  }
  scene.add(grass);
}

export { occluders, broadTrunks, broadCrowns, pineTrunks, pineCones, rocks, solidSpots, landSample, spotFree, bushGrid, scatterNature };
