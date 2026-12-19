import * as THREE from 'three';
import { camera } from '../engine/scene.js';
import { clamp } from '../core/math.js';
import { WEAPONS } from '../config/items.js';
import { sounds, reloadSources, playReloadSound, playTone } from '../engine/audio.js';
import { playerMesh } from '../match/actors.js';
import { player, activeSlot } from '../match/player.js';
import { match } from '../match/session.js';
import { ui, setText } from '../ui/dom.js';
import { showToast, syncHud } from '../ui/hud.js';
import { selectSlot, fallbackSlot, pickUpDrop } from '../gameplay/inventory.js';
import { nearestDrop, openChest, nearestChest } from '../gameplay/loot.js';
import { inventory } from '../ui/inventory.js';
import { net, isClient, isOnlineHost } from '../network/session.js';
import { broadcast } from '../network/transport.js';

/* ---- using heals and shields (hold the item, click, wait) ---- */
/**
 * How far shots can stray (radians) right now: wide while running and very wide in the air,
 * tighter when aiming and tightest when crouched and aiming. Shooting adds bloom that settles back.
 */
function playerSpread(weapon = WEAPONS[player.weapon]) {
  if (!weapon.spread) return 0;
  const anim = playerMesh.userData.anim;
  // shotguns barely care about moving or jumping (like in Fortnite) and don't bloom
  const shotgun = weapon.pellets > 1;
  const moving = anim.speed > 1 ? (shotgun ? 1.06 : player.sprinting ? 1.5 : 1.25) : 1;
  const air = player.grounded ? 1 : shotgun ? 1.15 : 1.7;
  const aim = 1 - (shotgun ? 0.3 : 0.62) * anim.aim;
  const crouch = player.crouching ? (shotgun ? 0.9 : anim.aim > 0.5 ? 0.55 : 0.8) : 1;
  return weapon.spread * moving * air * aim * crouch * (shotgun ? 1 : 1 + player.bloom * 0.9);
}

/* ---- crosshair: a different one for the pickaxe, guns, the shotgun and items; it opens and closes with the spread ---- */
let crosshairGap = 8, crosshairMode = '';
function updateCrosshair(dt) {
  const el = ui.crosshair;
  const show = match.state === 'ground' && !inventory.open;
  el.classList.toggle('hidden', !show);
  el.classList.toggle('hit', match.hitMarkerTimer > 0);
  player.bloom = Math.max(0, player.bloom - dt * (match.time - player.lastShot < 0.12 ? 0.4 : 2.6));
  if (!show) return;
  const weapon = WEAPONS[player.weapon];
  const mode = weapon.melee ? 'melee' : weapon.consumable ? 'item' : weapon.pellets > 1 ? 'shotgun' : 'gun';
  if (mode !== crosshairMode) {
    crosshairMode = mode;
    el.dataset.mode = mode;
  }
  // the gap is the real spread projected on screen, so the crosshair shows where shots can land
  const focal = (innerHeight / 2) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const target = mode === 'melee' ? 12 : mode === 'item' ? 0 : Math.max(mode === 'shotgun' ? 9 : 3, playerSpread(weapon) * focal);
  crosshairGap += (target - crosshairGap) * Math.min(1, dt * 14);
  const rounded = Math.round(crosshairGap * 2) / 2;
  if (rounded !== el._gap) {
    el._gap = rounded;
    el.style.setProperty('--gap', `${rounded}px`);
  }
}

function startUse() {
  if (match.state !== 'ground' || player.using || !player.alive) return;
  const slot = activeSlot();
  const info = slot && WEAPONS[slot.name];
  if (!info || !info.consumable || slot.count <= 0) return;
  if (info.kind === 'shield' && player.shield >= info.cap) { showToast(info.cap < 100 ? 'SMALL SHIELDS ONLY GO UP TO 50' : 'SHIELD IS ALREADY FULL'); return; }
  if (info.kind === 'health' && player.health >= info.cap) { showToast(info.cap < 100 ? 'BANDAGES ONLY HEAL UP TO 75' : 'HEALTH IS ALREADY FULL'); return; }
  if (player.sprinting) return;
  player.using = { slot: player.active, name: slot.name, start: match.time, end: match.time + info.use };
  playTone(info.kind === 'shield' ? 520 : 380, 0.1, 0.06, 'sine');
  syncHud();
}

function finishUse() {
  const use = player.using;
  player.using = null;
  ui['use-progress'].classList.add('hidden');
  const slot = player.slots[use.slot];
  if (!slot || slot.name !== use.name) return;
  const info = WEAPONS[use.name];
  if (info.kind === 'shield') {
    const before = player.shield;
    player.shield = Math.max(player.shield, Math.min(info.cap, player.shield + info.amount));
    showToast(`+${Math.round(player.shield - before)} SHIELD`);
    playTone(880, 0.14, 0.08, 'sine');
  } else {
    const before = player.health;
    player.health = Math.max(player.health, Math.min(info.cap, player.health + info.amount));
    showToast(`+${Math.round(player.health - before)} HEALTH`);
    playTone(700, 0.14, 0.08, 'sine');
  }
  slot.count--;
  if (slot.count <= 0) {
    player.slots[use.slot] = null;
    selectSlot(fallbackSlot(), true);
  }
  syncHud();
}
function updateUse() {
  const use = player.using;
  if (!use) return;
  const info = WEAPONS[use.name];
  const t = clamp((match.time - use.start) / (use.end - use.start), 0, 1);
  ui['use-progress'].classList.remove('hidden');
  ui['use-progress'].classList.toggle('shield', info.kind === 'shield');
  setText(ui['use-label'], `${info.label} · ${use.name}`);
  ui['use-bar'].style.width = `${t * 100}%`;
  setText(ui['use-time'], Math.max(0, use.end - match.time).toFixed(1));
  if (match.time >= use.end) finishUse();
}

function interact() {
  if (match.state !== 'ground') return;
  const drop = nearestDrop();
  const chest = nearestChest();
  if (drop && (!chest || Math.hypot(player.pos.x - drop.x, player.pos.z - drop.z) < Math.hypot(player.pos.x - chest.position.x, player.pos.z - chest.position.z))) {
    pickUpDrop(drop);
    return;
  }
  if (chest) {
    if (isClient()) {
      // the host decides who gets a chest when two people open it at once
      if (!chest.pending && net.hostConn && net.hostConn.open) {
        chest.pending = true;
        net.hostConn.send({ t: 'chest', i: chest.index });
        setTimeout(() => { chest.pending = false; }, 2000);
      }
      return;
    }
    openChest(chest);
    if (isOnlineHost()) broadcast({ t: 'chestOpen', i: chest.index });
  }
}

function startReload() {
  if (match.state !== 'ground' || player.reloading) return;
  const weapon = WEAPONS[player.weapon];
  if (weapon.melee || weapon.consumable) return;
  if (player.ammo >= weapon.mag) return;
  if (player.reserve <= 0) { showToast('OUT OF AMMO'); return; }
  player.reloading = true;
  player.reloadStart = match.time;
  player.reloadEnd = match.time + weapon.reload;
  playReloadSound(weapon.reload);
  syncHud();
}

function finishReload() {
  const weapon = WEAPONS[player.weapon];
  const take = Math.min(weapon.mag - player.ammo, player.reserve);
  player.ammo += take;
  player.reserve -= take;
  player.reloading = false;
  reloadSources.length = 0; // the magazine click is already playing
  if (!sounds.reload) playTone(420, 0.07, 0.1, 'square');
  syncHud();
}

export { playerSpread, updateCrosshair, startUse, updateUse, interact, startReload, finishReload };
