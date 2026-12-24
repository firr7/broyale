import { SpatialGrid } from '../core/spatialGrid.js';
import * as THREE from 'three';
import { scene } from '../engine/scene.js';
import { ISLANDS, locations } from './terrain.js';
import { random } from './random.js';
import { mats } from '../graphics/materials.js';
import { addBoxCollider } from '../physics/colliders.js';
import { groundAt } from './ground.js';
import { solidSpots, landSample, spotFree } from './nature.js';
import { houses } from './buildings.js';
import { TAU } from '../core/math.js';

/* =====================================================================
   Supply chests
   ===================================================================== */
const chestMaterial = new THREE.MeshStandardMaterial({ color: '#9e6938', roughness: 0.42 });
const chests = [];
const chestGrid = new SpatialGrid(48);
const chestCapacity = 380;
const chestBoxes = new THREE.InstancedMesh(new THREE.BoxGeometry(2.1, 1.15, 1.45), chestMaterial, chestCapacity);
const chestGold = mats.gold.clone(); // (not shared with single objects: see nature.js)
const chestLids = new THREE.InstancedMesh(new THREE.BoxGeometry(2.2, 0.52, 1.54), chestGold, chestCapacity);
const chestBands = new THREE.InstancedMesh(new THREE.BoxGeometry(0.18, 1.62, 1.58), chestGold, chestCapacity * 2);
const chestGlows = new THREE.InstancedMesh(
  new THREE.SphereGeometry(0.8, 8, 6),
  new THREE.MeshBasicMaterial({ color: '#ffd06c', transparent: true, opacity: 0.13, depthWrite: false }),
  chestCapacity,
);
for (const mesh of [chestBoxes, chestLids, chestBands, chestGlows]) mesh.count = 0;
const chestTransform = new THREE.Object3D();
chestTransform.rotation.order = 'YXZ';
scene.add(chestBoxes, chestLids, chestBands, chestGlows);

function updateChestInstances(chest) {
  const { x, y, z } = chest.position;
  const c = Math.cos(chest.ry), s = Math.sin(chest.ry);
  chestTransform.position.set(x, y + 0.65, z);
  chestTransform.rotation.set(0, chest.ry, 0);
  chestTransform.scale.setScalar(1);
  chestTransform.updateMatrix();
  chestBoxes.setMatrixAt(chest.index, chestTransform.matrix);

  chestTransform.position.set(x - s * (chest.opened ? 0.45 : 0), y + (chest.opened ? 1.6 : 1.4), z - c * (chest.opened ? 0.45 : 0));
  chestTransform.rotation.set(chest.opened ? -1.1 : 0, chest.ry, 0);
  chestTransform.updateMatrix();
  chestLids.setMatrixAt(chest.index, chestTransform.matrix);

  for (const [bandIndex, side] of [-1, 1].entries()) {
    chestTransform.position.set(x + side * 0.58 * c, y + 0.9, z - side * 0.58 * s);
    chestTransform.rotation.set(0, chest.ry, 0);
    chestTransform.scale.set(1, chest.opened ? 0.7 : 1, 1);
    chestTransform.updateMatrix();
    chestBands.setMatrixAt(chest.index * 2 + bandIndex, chestTransform.matrix);
  }

  chestTransform.position.set(x, y + 1.65, z);
  chestTransform.rotation.set(0, chest.ry, 0);
  chestTransform.scale.set(1.5, 0.55, 1.2);
  if (chest.opened) chestTransform.scale.setScalar(0);
  chestTransform.updateMatrix();
  chestGlows.setMatrixAt(chest.index, chestTransform.matrix);
  for (const mesh of [chestBoxes, chestLids, chestBands, chestGlows]) mesh.instanceMatrix.needsUpdate = true;
}

function makeChest(x, z, ry = random() * TAU, y = null) {
  if (chests.length >= chestCapacity) return;
  const chest = { index: chests.length, position: new THREE.Vector3(x, y ?? groundAt(x, z, -Infinity), z), opened: false, ry };
  chests.push(chest);
  chestGrid.add(chest, x, z);
  chestBoxes.count = chestLids.count = chestGlows.count = chests.length;
  chestBands.count = chests.length * 2;
  updateChestInstances(chest);
  // (upstairs chests only block their own floor)
  addBoxCollider(x, z, ry, 1.05, 0.75, y == null ? -1e9 : y - 0.5, chest.position.y + 1.6);
}

function addLoot() {
  for (const house of houses) {
    makeChest(house.chestSpot.x, house.chestSpot.z, house.angle - Math.PI / 2);
    for (const extra of house.extraChests || []) makeChest(extra.x, extra.z, extra.ry, extra.y);
  }
  for (const place of locations) makeChest(place.x + 9, place.z - 9, random() * TAU);
  let placed = 0;
  // chests out in the open too: under trees, by rocks, in the middle of nowhere
  for (let tries = 0; tries < 6000 && placed < 85; tries++) {
    const { x, z } = landSample(0.78);
    if (!spotFree(x, z, 14)) continue;
    if (chests.some((c) => Math.hypot(c.position.x - x, c.position.z - z) < 30)) continue;
    makeChest(x, z);
    solidSpots.push({ x, z, r: 2 });
    placed++;
  }
  // and on the arena
  for (let tries = 0, done = 0; tries < 2000 && done < 14; tries++) {
    const { x, z } = landSample(0.78, ISLANDS.arena);
    if (!spotFree(x, z, 10)) continue;
    if (chests.some((c) => Math.hypot(c.position.x - x, c.position.z - z) < 25)) continue;
    makeChest(x, z);
    solidSpots.push({ x, z, r: 2 });
    done++;
  }
}

export { chestGrid, chests, updateChestInstances, addLoot };
