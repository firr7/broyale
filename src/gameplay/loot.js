import { cleanItem } from './lootRules.js';
import { isClient, isOnlineHost, net } from '../network/session.js';
import { broadcast, sendHost } from '../network/transport.js';
import { slotStats } from '../config/arsenal.js';
import { findChest } from '../world/chestSearch.js';
import * as THREE from 'three';
import { keyName } from '../input/bindings.js';
import { scene, camera } from '../engine/scene.js';
import { islandAt } from '../world/terrain.js';
import { groundAt } from '../world/ground.js';
import { houses, STOREY } from '../world/buildings.js';
import { chestGrid, updateChestInstances } from '../world/chests.js';
import { TAU, rand } from '../core/math.js';
import { WEAPONS, AMMO_AMOUNT, RARITY_COLORS, AMMO_NAMES } from '../config/items.js';
import { gunMatteMaterial, getWeaponModel } from '../graphics/weapons.js';
import { bakeParts } from '../character/body.js';
import { skipWhenHidden } from '../graphics/visibility.js';
import { playTone } from '../engine/audio.js';
import { matchIsland } from '../match/storm.js';
import { player } from '../match/player.js';
import { match } from '../match/session.js';
import { showToast, syncHud } from '../ui/hud.js';
import { rollConsumable, rollWeapon, rollChest } from '../config/loot.js';
import { houseLocal } from '../world/floors.js';

/* ---- loot lying on the ground: chest loot, floor loot, swapped and dropped items, ammo boxes ---- */
const drops = [];
const dropById = new Map();
let nextDropId = 1;
let initialLoot = false;
const describeDrop = ({ id, item, x, y, z, vx, vy, vz, flying }) =>
  flying ? [id, item, x, y, z, vx, vy, vz] : [id, item, x, y, z];

// Spawn the floor once on the host. Keep each batch below PeerJS's JSON limit.
function sendFloorLoot() {
  for (let i = 0; i < drops.length; i += 32) {
    broadcast({ t: 'loot', rows: drops.slice(i, i + 32).map(describeDrop) });
  }
}
function receiveDrops(rows) {
  if (!Array.isArray(rows) || rows.length > 32) return;
  for (const row of rows) {
    if (!Array.isArray(row) || (row.length !== 5 && row.length !== 8)) continue;
    const [id, item, x, y, z] = row;
    if (!Number.isSafeInteger(id) || id < 1 || dropById.has(id) || !row.slice(2).every(Number.isFinite)) continue;
    dropItem(item, { x, y, z }, 0, false, null, row);
  }
}
const dropRingGeometry = new THREE.RingGeometry(0.5, 0.78, 28).rotateX(-Math.PI / 2);
const dropBeamGeometry = new THREE.CylinderGeometry(0.06, 0.32, 3.2, 10, 1, true).translate(0, 1.6, 0);
const dropMaterials = {};
function dropMaterial(rarity, opacity) {
  const key = `${rarity}|${opacity}`;
  if (!dropMaterials[key]) {
    // (forceSinglePass, here and on the other see-through things with two sides: three.js would draw them twice, back and
    // front, and work out their shader again both times. With the same colour on both sides, one pass looks the same)
    dropMaterials[key] = new THREE.MeshBasicMaterial({ color: RARITY_COLORS[rarity] || '#ffffff', transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, blending: THREE.AdditiveBlending });
  }
  return dropMaterials[key];
}
const AMMO_BOX = { light: ['#c9cfc0', 0.34, 0.22, 0.26], medium: ['#7f9a5a', 0.44, 0.28, 0.3], shells: ['#c4453a', 0.4, 0.26, 0.3] };
const ammoProtos = {};
function ammoModel(type) {
  if (!ammoProtos[type]) {
    const [color, w, h, d] = AMMO_BOX[type];
    ammoProtos[type] = new THREE.Mesh(bakeParts([
      [new THREE.BoxGeometry(w, h, d), color],
      [new THREE.BoxGeometry(w + 0.02, 0.05, d + 0.02), '#2b302d', 0, h * 0.25, 0],
      [new THREE.BoxGeometry(w * 0.5, 0.03, d * 0.4), '#e8b857', 0, h / 2 + 0.01, 0],
    ]), gunMatteMaterial);
  }
  return ammoProtos[type].clone();
}
/** One of everything that can lie on the ground, for the loading screen to get ready. */
function lootSamples() {
  const group = new THREE.Group();
  for (const { model } of Object.values(WEAPONS)) group.add(getWeaponModel(model));
  for (const type in AMMO_BOX) group.add(ammoModel(type));
  for (const rarity in RARITY_COLORS) group.add(new THREE.Mesh(dropRingGeometry, dropMaterial(rarity, 0.5)), new THREE.Mesh(dropBeamGeometry, dropMaterial(rarity, 0.3)));
  return group;
}
/**
 * Put an item on the ground near `at`. item = { name, ammo } (weapon), { name, count } (heal/shield)
 * or { ammoType, amount } (ammo box). With `fling` it pops out in an arc (chest loot) towards `toward`.
 */
function dropItem(raw, at, spread = 1.4, fling = false, toward = null, replica = null) {
  const item = cleanItem(raw);
  if (!item) return null;
  if (isClient() && !replica) {
    // Only the leader assigns IDs, including swaps and items discarded from Tab.
    sendHost({ t: 'discard', item, x: at.x, y: at.y, z: at.z });
    return null;
  }
  const info = item.ammoType ? null : slotStats(item);
  const kind = item.ammoType ? 'ammo' : info.consumable ? 'item' : 'weapon';
  let angle = Math.random() * TAU;
  if (toward) angle = Math.atan2(toward.z - at.z, toward.x - at.x) + rand(-0.9, 0.9);
  const tx = at.x + Math.cos(angle) * spread, tz = at.z + Math.sin(angle) * spread;
  const group = skipWhenHidden(new THREE.Group()); // (loot far away is hidden: no matrix updates for it)
  const model = kind === 'ammo' ? ammoModel(item.ammoType) : getWeaponModel(info.model);
  model.position.y = kind === 'ammo' ? 0.2 : 0.6;
  if (kind === 'weapon') model.rotation.z = Math.PI / 2;
  group.add(model);
  if (kind !== 'ammo') {
    const ring = new THREE.Mesh(dropRingGeometry, dropMaterial(info.rarity, 0.5));
    ring.position.y = 0.06;
    group.add(ring);
    group.add(new THREE.Mesh(dropBeamGeometry, dropMaterial(info.rarity, 0.3)));
  }
  scene.add(group);
  const drop = { id: replica ? replica[0] : nextDropId++, item, kind, group, model, x: tx, y: 0, z: tz, vx: 0, vy: 0, vz: 0, flying: false, spin: Math.random() * TAU };
  if (replica) {
    drop.y = at.y;
    if (replica.length === 8) {
      [drop.vx, drop.vy, drop.vz] = replica.slice(5);
      drop.flying = true;
    }
  } else if (fling) {
    // pop out of the chest and land ~spread metres away
    const T = 0.65;
    drop.x = at.x; drop.z = at.z; drop.y = at.y + 1.3;
    drop.vx = (tx - at.x) / T; drop.vz = (tz - at.z) / T; drop.vy = 6.5;
    drop.flying = true;
  } else drop.y = groundAt(tx, tz, at.y + 1);
  group.position.set(drop.x, drop.y, drop.z);
  drop.landed = !drop.flying;
  drops.push(drop);
  dropById.set(drop.id, drop);
  if (!replica && !initialLoot && isOnlineHost()) broadcast({ t: 'loot', rows: [describeDrop(drop)] });
  if (!replica && drops.length > 220) removeDrop(drops.find((d) => d.kind === 'ammo') || drops[0]);
  return drop;
}
function removeDrop(drop, winner = '') {
  if (!drop || dropById.get(drop.id) !== drop) return;
  dropById.delete(drop.id);
  scene.remove(drop.group);
  drops.splice(drops.indexOf(drop), 1);
  if (!initialLoot && isOnlineHost()) broadcast({ t: 'taken', id: drop.id, winner });
}
function clearDrops() {
  for (const drop of drops) scene.remove(drop.group);
  drops.length = 0;
  dropById.clear();
  nextDropId = 1;
}
function requestDrop(drop) {
  if (drop.pending || !net.hostConn?.open) return;
  drop.pending = true;
  sendHost({ t: 'take', id: drop.id });
}
function collectAmmo(drop) {
  if (dropById.get(drop.id) !== drop) return;
  player.pools[drop.item.ammoType] += drop.item.amount;
  showToast(`+${drop.item.amount} ${AMMO_NAMES[drop.item.ammoType]} AMMO`);
  playTone(480, 0.05, 0.05, 'triangle');
  removeDrop(drop);
  syncHud();
}
function landDrop(drop, x, y, z) {
  Object.assign(drop, { flying: false, landed: true, x, y, z });
  drop.group.position.set(x, y, z);
}
/**
 * What was under a thing on the ground can be shot away (a build, a floor, a whole house): then it falls. A few of
 * them are looked at every frame; online the host does it and says where they end up ('land').
 */
let supportCheck = 0;
function dropUnsupported() {
  for (let k = Math.min(4, drops.length); k > 0; k--) {
    const drop = drops[supportCheck = (supportCheck + 1) % drops.length];
    if (drop.flying || !drop.landed || groundAt(drop.x, drop.z, drop.y + 0.6) > drop.y - 0.3) continue;
    Object.assign(drop, { flying: true, landed: false, vx: 0, vy: 0, vz: 0 });
  }
}
function updateDrops(dt) {
  if (!isClient()) dropUnsupported();
  const cx = camera.position.x, cz = camera.position.z;
  for (let i = drops.length - 1; i >= 0; i--) {
    const drop = drops[i];
    if (drop.flying) {
      drop.vy -= 24 * dt;
      drop.x += drop.vx * dt;
      drop.z += drop.vz * dt;
      drop.y += drop.vy * dt;
      const ground = groundAt(drop.x, drop.z, drop.y + 0.6);
      if (drop.vy < 0 && drop.y <= ground) {
        drop.y = ground;
        drop.flying = false;
        // Variable frame times change the endpoint of the arc. Replicate it once.
        if (!isClient()) drop.landed = true;
        if (isOnlineHost()) broadcast({ t: 'land', id: drop.id, x: drop.x, y: drop.y, z: drop.z });
      }
      drop.group.position.set(drop.x, drop.y, drop.z);
    }
    const visible = Math.abs(drop.x - cx) < 95 && Math.abs(drop.z - cz) < 95;
    drop.group.visible = visible;
    if (visible) {
      drop.spin += dt * 1.6;
      drop.model.rotation.y = drop.spin;
      if (drop.kind !== 'ammo') drop.model.position.y = 0.6 + Math.sin(match.time * 2.4 + drop.x) * 0.08;
    }
    // ammo is picked up just by walking over it
    if (drop.kind === 'ammo' && !drop.flying && drop.landed && match.state === 'ground' && player.alive
      && Math.abs(drop.x - player.pos.x) < 1.9 && Math.abs(drop.z - player.pos.z) < 1.9 && Math.abs(drop.y - player.pos.y) < 2.5) {
      if (isClient()) requestDrop(drop);
      else collectAmmo(drop);
    }
  }
}
/**
 * The item you'd pick up with E: within reach, and the one closest to the spot on the ground under your crosshair
 * (so in a pile of loot you get what you're looking at, not whatever lies under your feet).
 */
const lookSpot = new THREE.Vector3();
const lookRay = new THREE.Raycaster();
const LOOK_CENTER = new THREE.Vector2(0, 0);
function crosshairGroundSpot() {
  const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
  lookRay.setFromCamera(LOOK_CENTER, camera);
  const { origin, direction } = lookRay.ray;
  const floor = player.pos.y + 0.15;
  const t = direction.y < -0.02 ? (floor - origin.y) / direction.y : -1;
  if (t > 0) {
    lookSpot.copy(origin).addScaledVector(direction, t);
    const dx = lookSpot.x - player.pos.x, dz = lookSpot.z - player.pos.z, d = Math.hypot(dx, dz);
    // looking down at the floor within reach: the item there is the one you mean
    if (dx * fx + dz * fz > -0.2 && d <= 3.2) return lookSpot;
  }
  // looking ahead (or the spot is out of reach): just the closest thing in front of you
  return lookSpot.set(player.pos.x + fx * 0.9, floor, player.pos.z + fz * 0.9);
}
function nearestDrop() {
  let best = null, bestScore = Infinity;
  const spot = crosshairGroundSpot();
  for (const drop of drops) {
    if (drop.kind === 'ammo' || drop.flying || drop.pending || !drop.landed
      || Math.abs(drop.y - player.pos.y) > 2.5 || Math.abs(drop.x - player.pos.x) > 2.8
      || Math.abs(drop.z - player.pos.z) > 2.8) continue;
    const d = Math.hypot(drop.x - player.pos.x, drop.z - player.pos.z);
    if (d > 2.8) continue;
    // things behind you only win if there's nothing in front (or you look right at them)
    const behind = d > 0.5 && (drop.x - player.pos.x) * -Math.sin(player.yaw) + (drop.z - player.pos.z) * -Math.cos(player.yaw) < -0.2 * d;
    const score = Math.hypot(drop.x - spot.x, drop.z - spot.z) + d * 0.25 + (behind ? 1.5 : 0);
    if (score < bestScore) { bestScore = score; best = drop; }
  }
  return best;
}
const dropSpot = new THREE.Vector3();
/** Where things you throw away land: just in front of you. */
function frontOfPlayer() {
  return dropSpot.set(player.pos.x - Math.sin(player.yaw) * 1.6, player.pos.y, player.pos.z - Math.cos(player.yaw) * 1.6);
}

/** Floor loot inside buildings, like in Fortnite (spawned fresh for every match). */
function spawnFloorLoot() {
  initialLoot = true;
  try { populateFloor(); } finally { initialLoot = false; }
}
function populateFloor() {
  for (const house of houses) {
    if (islandAt(house.x, house.z) !== matchIsland || Math.random() > 0.6) continue;
    // in tall buildings: on any floor, in the room (not on the stairs)
    const S = house.storeys;
    const level = S ? Math.floor(Math.random() * S.n) : 0;
    const local = S ? houseLocal(house, rand(-house.w / 2 + 2.5, house.w / 2 - 4), S.roomZ + rand(-0.6, 0.6))
      : houseLocal(house, rand(-house.w / 4, house.w / 4), rand(-house.d / 5, house.d / 5));
    const at = { x: local.x, y: house.floorY + level * STOREY + 0.5, z: local.z };
    const item = Math.random() < 0.6 ? rollWeapon(true) : rollConsumable();
    dropItem(item, at, 0);
    const { ammo } = slotStats(item);
    if (ammo) dropItem({ ammoType: ammo, amount: AMMO_AMOUNT[ammo] }, at, 1.2);
  }
}

function markChestOpened(chest) {
  chest.pending = false;
  chest.opened = true;
  updateChestInstances(chest);
}

function notifyChest() {
  playTone(660, 0.12, 0.1, 'triangle');
  showToast(`CHEST OPENED · PRESS ${keyName('interact')} TO PICK UP`);
  syncHud();
}
function openChest(chest, opener = null) {
  if (chest.opened || isClient()) return;
  markChestOpened(chest);
  const toward = opener?.pos || player.pos;
  // like Fortnite: the loot pops out onto the floor in front of you; pick it up with E (ammo by walking over it)
  for (const item of rollChest()) {
    dropItem(item, chest.position, rand(1.7, 2.5), true, toward);
    const info = slotStats(item);
    if (!info.consumable) dropItem({ ammoType: info.ammo, amount: AMMO_AMOUNT[info.ammo] }, chest.position, rand(1.4, 2.1), true, toward);
  }
  const extra = ['light', 'medium', 'shells'][Math.floor(Math.random() * 3)];
  dropItem({ ammoType: extra, amount: Math.round(AMMO_AMOUNT[extra] * 0.6) }, chest.position, rand(1.4, 2.1), true, toward);
  if (!opener) notifyChest();
  if (isOnlineHost()) broadcast({ t: 'chestOpen', i: chest.index, by: opener?.id || net.myId });
}

function nearestChest() {
  return findChest(chestGrid, player.pos, 4, (chest) => Math.abs(player.pos.y - chest.position.y) <= 2.6);
}

export { lootSamples, dropById, requestDrop, collectAmmo, landDrop, notifyChest, receiveDrops, sendFloorLoot };
export { drops, dropItem, removeDrop, clearDrops, updateDrops, nearestDrop, frontOfPlayer, spawnFloorLoot, markChestOpened, openChest, nearestChest };
