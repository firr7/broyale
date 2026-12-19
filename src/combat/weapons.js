import * as THREE from 'three';
import { camera, raycaster } from '../engine/scene.js';
import { MATS_MAX, MATS_PER_DAMAGE, PICKAXE_PIECE_DAMAGE } from '../config/building.js';
import { TAU, clamp, rand } from '../core/math.js';
import { WEAPONS } from '../config/items.js';
import { fireFx, muzzleWorld } from '../character/avatar.js';
import { spawnTracer, spawnImpact } from '../graphics/effects.js';
import { sounds, playSample, playGunshot, playSwing, playTone } from '../engine/audio.js';
import { playerMesh, bots } from '../match/actors.js';
import { player } from '../match/player.js';
import { match } from '../match/session.js';
import { input } from '../input/state.js';
import { ui } from '../ui/dom.js';
import { showToast, syncHud } from '../ui/hud.js';
import { playerSpread, startUse, startReload } from './items.js';
import { screenCenter, eyeHeight } from './aim.js';
import { hitPiece, pickaxeTarget } from '../building/actions.js';
import { tryBuild, editClick } from '../building/controls.js';
import { edit } from '../building/editState.js';
import { occluderHit, hasLineOfSight } from '../physics/sight.js';
import { botNoise } from '../ai/targeting.js';
import { spawnDamageNumber } from '../ui/damage.js';
import { net } from '../network/session.js';
import { STATE_CODES } from '../network/protocol.js';
import { shareShot, hitHuman, hitBot } from '../network/sync.js';

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();

const muzzlePoint = new THREE.Vector3();

const shotOrigin = new THREE.Vector3();
const shotRight = new THREE.Vector3(), shotUp = new THREE.Vector3();
const shotDir = new THREE.Vector3();
const shotBase = new THREE.Vector3();
const shotEnd = new THREE.Vector3();

/** Bullets lose some punch at range; shotgun pellets a lot. */
const damageFalloff = (weapon, distance) => (weapon.pellets > 1
  ? 1 - 0.6 * clamp(distance / weapon.range, 0, 1)
  : 1 - 0.35 * clamp((distance - weapon.range * 0.35) / (weapon.range * 0.65), 0, 1));

const enemyHitBoxes = () => {
  const targets = [];
  // hidden characters (over 250 m away) are out of every weapon's reach, and their matrices aren't kept up to date
  for (const bot of bots) if (bot.status === 'alive' && !bot.mate && bot.mesh.visible) targets.push(...bot.mesh.userData.hitBoxes);
  // versus: your friends are fair game too
  if (match.mode === 'versus') for (const rec of pvpTargets()) if (rec.avatar.mesh.visible) targets.push(...rec.avatar.mesh.userData.hitBoxes);
  return targets;
};

/** Versus: the other humans you can hit right now. */
function pvpTargets() {
  if (match.mode !== 'versus' || !net.online) return [];
  return [...net.remote.values()].filter((rec) => rec.alive && !rec.left && rec.seen && rec.s === STATE_CODES.ground);
}

function swingPickaxe() {
  const weapon = WEAPONS.PICKAXE;
  if (match.time - player.lastShot < weapon.rate) return;
  player.lastShot = match.time;
  player.swingStart = match.time;
  playSwing(0.12);
  camera.updateMatrixWorld();
  raycaster.setFromCamera(screenCenter, camera);
  shotOrigin.copy(raycaster.ray.origin);
  shotBase.copy(raycaster.ray.direction);
  tmpA.set(player.pos.x, player.pos.y + eyeHeight(), player.pos.z).sub(shotOrigin);
  shotOrigin.addScaledVector(shotBase, Math.max(0, tmpA.dot(shotBase)));
  // melee uses a short cone in front of the character (an over-the-shoulder crosshair ray would miss
  // anyone standing right in front of you), with a wall check so you can't hit through walls
  const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
  let target = null, best = Infinity;
  for (const bot of bots) {
    if (bot.status !== 'alive' || bot.mate) continue;
    const dx = bot.pos.x - player.pos.x, dz = bot.pos.z - player.pos.z, d = Math.hypot(dx, dz);
    if (d > weapon.range || Math.abs(bot.pos.y - player.pos.y) > 2.6) continue;
    if (d > 0.4 && (dx * fx + dz * fz) / d < 0.8) continue;
    if (d < best && hasLineOfSight(player.pos, bot.pos)) { best = d; target = bot; }
  }
  for (const rec of pvpTargets()) {
    const dx = rec.view.x - player.pos.x, dz = rec.view.z - player.pos.z, d = Math.hypot(dx, dz);
    if (d > weapon.range || Math.abs(rec.view.y - player.pos.y) > 2.6) continue;
    if (d > 0.4 && (dx * fx + dz * fz) / d < 0.8) continue;
    if (d < best && hasLineOfSight(player.pos, rec.view)) { best = d; target = rec; }
  }
  if (target) {
    if (sounds.pickhit) playSample('pickhit', { volume: 0.7, rate: 0.95 + Math.random() * 0.1, when: 0.1 });
    const at = target.remoteId ? target.view : target.pos;
    tmpB.set(at.x - fx * 0.5, at.y + 2.2, at.z - fz * 0.5);
    spawnImpact(tmpB, '#ff6a5a');
    match.hitMarkerTimer = 0.14;
    const hadShield = (target.shield || 0) > 0;
    const killed = target.remoteId ? hitHuman(target, weapon.damage) : hitBot(target, weapon.damage);
    spawnDamageNumber(tmpB, weapon.damage, hadShield ? 'shield' : '');
    playTone(killed ? 1100 : 700, 0.05, 0.1, 'triangle');
    if (killed) showToast('PICKAXE ELIMINATION');
    return;
  }
  // walls, floors, stairs, furniture, trees, rocks, props and builds: 50 a hit, and materials for what isn't a build
  const thing = pickaxeTarget();
  if (thing) {
    spawnImpact(thing.point, '#e8e2c8');
    if (sounds.pickhit) playSample('pickhit', { volume: 0.5, rate: 0.7 + Math.random() * 0.1, when: 0.1 });
    else playTone(110, 0.08, 0.12, 'square');
    const res = hitPiece(thing.piece, PICKAXE_PIECE_DAMAGE, thing.point, true);
    if (res && !thing.piece.build) {
      const gain = Math.round(res.dealt * MATS_PER_DAMAGE);
      if (gain > 0 && player.mats < MATS_MAX) {
        player.mats = Math.min(MATS_MAX, player.mats + gain);
        bumpMats(gain);
      }
    }
    if (res && res.broke) playTone(80, 0.18, 0.14, 'sawtooth');
    syncHud();
    return;
  }
  raycaster.set(shotOrigin, shotBase);
  raycaster.far = weapon.range + 1;
  const wall = occluderHit(raycaster);
  if (wall) {
    spawnImpact(wall.point, '#e8e2c8');
    playTone(110, 0.08, 0.12, 'square');
  }
}

/** "+10" next to the materials counter. */
function bumpMats(gain) {
  const el = ui['mats-count'].parentElement;
  el.dataset.gain = `+${gain}`;
  el.classList.remove('gain');
  void el.offsetWidth;
  el.classList.add('gain');
}

function tryShoot(held = false) {
  if (!player.alive || match.state !== 'ground' || player.reloading || input.mapOpen) return;
  if (match.time - player.swapStart < 0.3) return;
  if (edit.b) { editClick(); return; }
  if (player.build) { tryBuild(held); return; }
  const weapon = WEAPONS[player.weapon];
  if (weapon.consumable) { startUse(); return; }
  if (weapon.melee) { swingPickaxe(); return; }
  if (match.time - player.lastShot < weapon.rate) return;
  if (player.ammo <= 0) {
    player.lastShot = match.time;
    if (sounds.dry) playSample('dry', { volume: 0.7 });
    startReload();
    return;
  }
  player.lastShot = match.time;
  player.ammo--;
  fireFx(playerMesh);
  botNoise(player.pos.x, player.pos.z, 0, 125);
  playGunshot(player.weapon, 0.3);
  camera.updateMatrixWorld();
  raycaster.setFromCamera(screenCenter, camera);
  shotOrigin.copy(raycaster.ray.origin);
  shotBase.copy(raycaster.ray.direction);
  tmpA.set(player.pos.x, player.pos.y + eyeHeight(), player.pos.z).sub(shotOrigin);
  shotOrigin.addScaledVector(shotBase, Math.max(0, tmpA.dot(shotBase)));
  muzzleWorld(playerMesh, player.weapon, muzzlePoint);
  const spread = playerSpread(weapon);
  if (weapon.pellets === 1) player.bloom = Math.min(1, player.bloom + (weapon.auto ? 0.16 : 0.3)); // every bullet opens the spread a little
  // the spread is a circle around the crosshair (camera right / up), so the crosshair shows exactly where shots can land
  shotRight.crossVectors(shotBase, camera.up).normalize();
  shotUp.crossVectors(shotRight, shotBase).normalize();
  const patternTurn = Math.random() * TAU;
  const targets = enemyHitBoxes();
  const reach = weapon.range + 8;
  let hitAny = false, killed = false, headshot = false;
  const hitsByBot = new Map(), hitsByBuild = new Map();
  for (let pellet = 0; pellet < weapon.pellets; pellet++) {
    shotDir.copy(shotBase);
    if (spread > 0) {
      let r, a;
      if (weapon.pellets > 1) {
        // shotgun: a fixed-ish pattern, one pellet dead centre and the rest on a ring, so a centred shot always lands
        r = pellet === 0 ? spread * 0.08 * Math.random() : spread * (0.4 + 0.6 * Math.random());
        a = patternTurn + (pellet / (weapon.pellets - 1)) * TAU + rand(-0.3, 0.3);
      } else {
        r = spread * Math.sqrt(Math.random());
        a = Math.random() * TAU;
      }
      shotDir.addScaledVector(shotRight, Math.cos(a) * r).addScaledVector(shotUp, Math.sin(a) * r).normalize();
    }
    raycaster.set(shotOrigin, shotDir);
    raycaster.far = reach;
    const hit = targets.length ? raycaster.intersectObjects(targets, false)[0] : undefined;
    const wall = occluderHit(raycaster);
    shotEnd.copy(shotOrigin).addScaledVector(shotDir, reach);
    if (wall && (!hit || wall.distance < hit.distance)) {
      shotEnd.copy(wall.point);
      spawnImpact(wall.point, '#d8d1b0');
      if (wall.piece && wall.piece.build) {
        const entry = hitsByBuild.get(wall.piece) || { damage: 0, point: wall.point };
        entry.damage += weapon.damage * damageFalloff(weapon, wall.distance);
        hitsByBuild.set(wall.piece, entry);
      }
    } else if (hit) {
      shotEnd.copy(hit.point);
      const bot = hit.object.userData.bot || hit.object.userData.rec;
      const isHead = hit.object.userData.zone === 'head';
      const damage = weapon.damage * (isHead ? 1.5 : 1) * damageFalloff(weapon, hit.distance);
      spawnImpact(hit.point, isHead ? '#ffe36a' : '#ff6a5a');
      hitAny = true;
      if (isHead) headshot = true;
      if (bot && (bot.remoteId ? bot.alive : bot.status === 'alive')) {
        const entry = hitsByBot.get(bot) || { damage: 0, head: false, point: new THREE.Vector3() };
        entry.damage += damage;
        entry.head = entry.head || isHead;
        entry.point.copy(hit.point);
        hitsByBot.set(bot, entry);
      }
    }
    spawnTracer(muzzlePoint, shotEnd);
    if (pellet === 0) shareShot(shotEnd);
  }
  for (const [build, entry] of hitsByBuild) hitPiece(build, entry.damage, entry.point, true);
  for (const [bot, entry] of hitsByBot) {
    const hadShield = (bot.shield || 0) > 0;
    if (bot.remoteId ? hitHuman(bot, entry.damage) : hitBot(bot, entry.damage)) killed = true;
    spawnDamageNumber(entry.point, entry.damage, entry.head ? 'head' : hadShield ? 'shield' : '');
  }
  if (hitAny) {
    match.hitMarkerTimer = 0.14;
    playTone(killed ? 1100 : 820, 0.05, 0.1, 'triangle');
  }
  if (killed) showToast(headshot ? 'HEADSHOT ELIMINATION' : 'ELIMINATION CONFIRMED');
  syncHud();
}

export { swingPickaxe, tryShoot };
