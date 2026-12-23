import { pickPhase } from '../config/pickaxe.js';
import { slotStats } from '../config/arsenal.js';
import * as THREE from 'three';
import { input, isDown } from '../input/state.js';
import { keyName } from '../input/bindings.js';
import { clampToIsland } from '../world/terrain.js';
import { resolveCollisions } from '../physics/movement.js';
import { groundAt } from '../world/ground.js';
import { clamp, approach, lerp } from '../core/math.js';
import { WEAPONS } from '../config/items.js';
import { GLIDER_Y, GLIDER_AUTO_HEIGHT, GLIDER_CLOSE_HEIGHT, GLIDER_FALL_SPEED } from '../character/body.js';
import { placeBlob, animateCharacter } from '../character/avatar.js';
import { playSample, playTone } from '../engine/audio.js';
import { bus, playerMesh, playerGlider } from '../match/actors.js';
import { player } from '../match/player.js';
import { match, pitchMin, pitchMax } from '../match/session.js';
import { ui, setText, setStyle } from '../ui/dom.js';
import { showToast, updatePhase } from '../ui/hud.js';
import { nearestDrop, nearestChest } from './loot.js';
import { cancelUse } from './cancelUse.js';
import { updateUse, finishReload } from '../combat/items.js';
import { edit } from '../building/editState.js';
import { tryShoot } from '../combat/weapons.js';
import { fallDamage, damagePlayer } from '../combat/damage.js';

const forward = new THREE.Vector3();
const right = new THREE.Vector3();
const move = new THREE.Vector3();

const moveSpeed = 11;

const upAxis = new THREE.Vector3(0, 1, 0);

/* =====================================================================
   Player
   ===================================================================== */
function toggleCrouch(force) {
  if (match.state !== 'ground') return;
  player.crouching = force ?? !player.crouching;
  ui['crouch-tag'].classList.toggle('hidden', !player.crouching);
}

const heightAboveGround = () => player.pos.y - groundAt(player.pos.x, player.pos.z, player.pos.y);
/** Gliding: high enough to fold the glider and skydive again? */
const canCloseGlider = () => match.state === 'gliding' && !player.skydive && heightAboveGround() > GLIDER_CLOSE_HEIGHT;

const skydiveBanner = () => `SKYDIVING · STEER WITH ${keyName('move')} · LOOK DOWN TO DIVE · ${keyName('jump')} OPENS THE GLIDER`;
const glideBanner = () => `STEER WITH ${keyName('move')} · ${canCloseGlider() ? `${keyName('jump')}: BACK TO SKYDIVING` : 'YOU CAN LAND ON ROOFS TOO'}`;

/** Skydiving: open the glider (Space, or by itself close to the ground). */
function deployGlider(auto) {
  if (match.state !== 'gliding' || !player.skydive) return;
  player.skydive = false;
  player.gliderTime = 0;
  playerGlider.visible = true;
  playerGlider.rotation.z = 0;
  setText(ui['landed-banner'], glideBanner());
  updatePhase('GLIDE TO THE ISLAND', 'Steer toward a landing spot');
  showToast(auto ? 'GLIDER DEPLOYED AUTOMATICALLY' : 'GLIDER DEPLOYED');
  if (!playSample('glider', { volume: 0.65 })) playTone(520, 0.08, 0.08, 'triangle');
}

/** Gliding while still high up: fold the glider and go back to skydiving (Space). */
function closeGlider() {
  if (!canCloseGlider()) return;
  player.skydive = true;
  player.skydiveTime = 0; // (the same half second as after the bus before Space can open it again)
  playerGlider.visible = false;
  playerGlider.rotation.z = 0;
  setText(ui['landed-banner'], skydiveBanner());
  updatePhase('SKYDIVE TO THE ISLAND', 'The glider opens by itself near the ground');
  showToast('SKYDIVING');
  playTone(380, 0.08, 0.08, 'triangle');
}

function jump() {
  if (match.state === 'gliding') {
    if (player.skydive) { if (player.skydiveTime > 0.4) deployGlider(false); } else if ((player.gliderTime ?? 1) > 0.4) closeGlider();
    return;
  }
  if (match.state !== 'ground' || !player.grounded) return;
  if (player.crouching) toggleCrouch(false);
  player.grounded = false;
  player.jumpVelocity = 9.5 * player.jumpScale;
}

function updatePlayer(dt) {
  if (match.state === 'bus') {
    player.pos.copy(bus.position);
    return;
  }
  move.set(0, 0, 0);
  if (isDown('forward')) move.z -= 1;
  if (isDown('back')) move.z += 1;
  if (isDown('left')) move.x -= 1;
  if (isDown('right')) move.x += 1;
  const facing = player.yaw + Math.PI;

  if (match.state === 'gliding') {
    // no keys: drift straight down; any direction key: glide that way
    const steering = move.lengthSq() > 0;
    const lateral = move.x;
    const diving = !!player.skydive;
    if (steering) {
      move.normalize().applyAxisAngle(upAxis, player.yaw);
      // (skydiving you cover ground faster; looking down you fall faster)
      player.pos.x += move.x * (diving ? 17 : 10.5) * dt;
      player.pos.z += move.z * (diving ? 17 : 10.5) * dt;
    }
    if (diving) {
      player.skydiveTime += dt;
      player.pos.y -= dt * lerp(24, 36, clamp(-player.pitch / 0.9, 0, 1));
      if (heightAboveGround() < GLIDER_AUTO_HEIGHT) deployGlider(true);
    } else {
      player.gliderTime = (player.gliderTime ?? 0) + dt;
      player.pos.y -= dt * GLIDER_FALL_SPEED;
      // the banner says whether Space can still fold the glider (setText skips unchanged text)
      setText(ui['landed-banner'], glideBanner());
    }
    resolveCollisions(player.pos, 0.75);
    clampToIsland(player.pos);
    playerMesh.position.copy(player.pos);
    playerGlider.position.set(player.pos.x, player.pos.y + GLIDER_Y, player.pos.z);
    playerGlider.rotation.y = player.yaw;
    playerGlider.rotation.z = approach(playerGlider.rotation.z, -lateral * 0.2, 5, dt);
    animateCharacter(playerMesh, dt, { facing, pitch: clamp(player.pitch, -0.5, 0.5), gliding: true, skydive: !!player.skydive, weapon: player.weapon, reload: -1 });
    placeBlob(playerMesh, player.pos.x, player.pos.z, player.pos.y);
    if (player.pos.y <= groundAt(player.pos.x, player.pos.z, player.pos.y) + 0.15) {
      match.state = 'ground';
      player.pos.y = groundAt(player.pos.x, player.pos.z, player.pos.y);
      player.fallPeak = player.pos.y;
      player.jumpVelocity = 0;
      player.grounded = true;
      player.crouching = false;
      ui['crouch-tag'].classList.add('hidden');
      player.pitch = clamp(player.pitch, pitchMin(), pitchMax());
      playerMesh.position.copy(player.pos);
      playerGlider.visible = false;
      playerGlider.rotation.z = 0;
      player.skydive = false;
      ui['landed-banner'].classList.add('hidden');
      updatePhase('ON THE GROUND', 'Find a chest. Gear up. Stay in the zone.');
      showToast('LANDED · FIND A CHEST');
    }
    return;
  }

  // ---- on the ground ----
  forward.set(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
  right.set(Math.cos(player.yaw), 0, -Math.sin(player.yaw));
  const direction = forward.multiplyScalar(-move.z).add(right.multiplyScalar(move.x));
  const wantsMove = direction.lengthSq() > 0;
  const sprint = wantsMove && isDown('sprint');
  if (sprint && player.crouching) toggleCrouch(false); // sprinting stands you up
  if (sprint && player.using) cancelUse(); // so does breaking into a run while healing
  player.sprinting = sprint;
  player.aiming = input.aimHeld && !sprint && !player.build;
  if (wantsMove) {
    direction.normalize();
    const speed = moveSpeed * player.speedScale * (player.aiming ? 0.62 : 1) * (sprint ? 1.45 : 1) * (player.crouching ? 0.5 : 1) * (player.using ? 0.45 : 1);
    // in short steps when the frame rate is low, so a big step can't carry you through a thin wall
    const dist = speed * dt, steps = Math.max(1, Math.ceil(dist / 0.45));
    for (let i = 0; i < steps; i++) {
      player.pos.x += (direction.x * dist) / steps;
      player.pos.z += (direction.z * dist) / steps;
      if (steps > 1) {
        resolveCollisions(player.pos, 0.75);
        if (player.grounded) { const g = groundAt(player.pos.x, player.pos.z, player.pos.y); if (g >= player.pos.y - 0.7) player.pos.y = g; }
      }
    }
  }
  resolveCollisions(player.pos, 0.75);
  clampToIsland(player.pos);
  const groundHeight = groundAt(player.pos.x, player.pos.z, player.pos.y);
  if (player.grounded && groundHeight < player.pos.y - 0.7) {
    // walked off a roof edge or a ledge
    player.grounded = false;
    player.jumpVelocity = 0;
  }
  if (player.grounded) {
    player.pos.y = groundHeight;
    player.fallPeak = player.pos.y;
  } else {
    player.jumpVelocity -= 24 * dt;
    player.pos.y += player.jumpVelocity * dt;
    player.fallPeak = Math.max(player.fallPeak ?? player.pos.y, player.pos.y);
    if (player.pos.y <= groundHeight) {
      player.pos.y = groundHeight;
      player.jumpVelocity = 0;
      player.grounded = true;
      // fall damage: from the highest point of the fall (a jump off a two-storey build is fine)
      const hurt = fallDamage(player.fallPeak - player.pos.y);
      player.fallPeak = player.pos.y;
      if (hurt) {
        playTone(95, 0.16, 0.22, 'square');
        damagePlayer(hurt, 'fall');
        if (!player.alive) return;
      }
    }
  }
  if (player.reloading && match.time >= player.reloadEnd) finishReload();
  updateUse();
  if (input.fireHeld && !edit.b && (player.build || player.stats.auto)) tryShoot(true);
  playerMesh.position.copy(player.pos);
  animateCharacter(playerMesh, dt, {
    facing, pitch: player.pitch, aim: player.aiming, sprint, firing: match.time - player.lastShot < 0.35, airborne: !player.grounded,
    weapon: player.weapon, reload: player.reloading ? (match.time - player.reloadStart) / (player.reloadEnd - player.reloadStart) : -1,
    crouch: player.crouching, swap: 1 - (match.time - player.swapStart) / 0.3,
    swing: pickPhase(match.time - player.swingStart),
    use: player.using ? (match.time - player.using.start) / (player.using.end - player.using.start) : -1,
  });
  placeBlob(playerMesh, player.pos.x, player.pos.z, player.pos.y);
  const chest = nearestChest();
  const drop = nearestDrop();
  ui['interact-prompt'].classList.toggle('hidden', !chest && !drop);
  if (drop && (!chest || Math.hypot(player.pos.x - drop.x, player.pos.z - drop.z) < Math.hypot(player.pos.x - chest.position.x, player.pos.z - chest.position.z))) {
    const item = drop.item, full = !player.slots.includes(null) && !(WEAPONS[item.name].consumable && player.slots.some((slot) => slot && slot.name === item.name && slot.count < WEAPONS[item.name].stack));
    const stats = slotStats(item);
    const owned = stats.ammo && player.slots.find(s => s?.name === item.name);
    const verb = owned ? (stats.rank > slotStats(owned).rank ? 'UPGRADE' : 'TAKE AMMO') : full && player.active >= 0 ? 'SWAP FOR' : 'PICK UP';
    setText(ui['interact-prompt'], `${keyName('interact')}  ${verb} ${stats.ammo ? stats.rarity.toUpperCase() + ' ' : ''}${item.name}${item.count > 1 ? ` ×${item.count}` : ''}`);
  } else if (chest) setText(ui['interact-prompt'], `${keyName('interact')}  OPEN SUPPLY CHEST`);
  const weaponInfo = player.stats;
  setStyle(ui['reload-bar'], 'width', player.reloading && weaponInfo.reload ? `${(clamp((match.time - player.reloadStart) / (player.reloadEnd - player.reloadStart), 0, 1) * 100).toFixed(1)}%` : '0%');
}

export { skydiveBanner, toggleCrouch, jump, deployGlider, closeGlider, updatePlayer };
