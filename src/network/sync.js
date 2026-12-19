import * as THREE from 'three';
import { scene, camera } from '../engine/scene.js';
import { clamp } from '../core/math.js';
import { WEAPON_NAMES, CONSUMABLES } from '../config/items.js';
import { GLIDER_Y, DEFAULT_SKINS } from '../character/body.js';
import { setCharacterShadow } from '../character/skin.js';
import { makeCharacter, setCharacterVisible, resetRig, placeBlob, fireFx, animateCharacter, muzzleWorld } from '../character/avatar.js';
import { makeGlider } from '../graphics/glider.js';
import { spawnTracer } from '../graphics/effects.js';
import { playGunshot } from '../engine/audio.js';
import { storm } from '../match/storm.js';
import { bots } from '../match/actors.js';
import { player } from '../match/player.js';
import { match } from '../match/session.js';
import { damageBot } from '../combat/damage.js';
import { botNoise } from '../ai/targeting.js';
import { dropBotLoot } from '../ai/loot.js';
import { net, isClient, r2 } from './session.js';
import { sendTo } from './transport.js';
import { STATE_CODES, BOT_STATUS } from './protocol.js';
import { matesAlive, humansAlive, versusCheck, hostEnd } from './results.js';

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();

/* =====================================================================
   In-match networking
   ===================================================================== */

const FRIEND_OUTFITS = [
  DEFAULT_SKINS[0], DEFAULT_SKINS[6], DEFAULT_SKINS[2], DEFAULT_SKINS[10],
];
const avatarPool = [];

function selfState() {
  const flags = (player.aiming ? 1 : 0) | (player.sprinting ? 2 : 0) | (player.crouching ? 4 : 0) | (!player.grounded ? 8 : 0)
    | (player.reloading ? 16 : 0) | (match.time - player.swingStart < 0.5 ? 32 : 0) | (player.using ? 64 : 0) | (match.state === 'gliding' && player.skydive ? 128 : 0);
  return [net.myId, r2(player.pos.x), r2(player.pos.y), r2(player.pos.z), r2(player.yaw), r2(player.pitch),
    STATE_CODES[match.state] ?? 5, flags, WEAPON_NAMES.indexOf(player.weapon), Math.round(player.health), Math.round(player.shield), player.alive ? 1 : 0];
}

function makeRemote(id, name, color) {
  let avatar = avatarPool.find((a) => !a.inUse);
  if (!avatar) {
    const mesh = makeCharacter(FRIEND_OUTFITS[avatarPool.length % FRIEND_OUTFITS.length], WEAPON_NAMES, 0);
    scene.add(mesh);
    const glider = makeGlider(['#4f9cc4', '#5fb8a8', '#d08a4a', '#9a7ad0'][avatarPool.length % 4]);
    scene.add(glider);
    avatar = { mesh, glider, inUse: false };
    avatarPool.push(avatar);
  }
  avatar.inUse = true;
  setCharacterVisible(avatar.mesh, false);
  avatar.glider.visible = false;
  const rec = {
    id, name, color, avatar, remoteId: id, team: 0,
    pos: new THREE.Vector3(), view: new THREE.Vector3(), yaw: 0, pitch: 0, s: 0, flags: 0, weapon: 'SIDEARM',
    health: 100, shield: 0, alive: true, left: false, status: 'away', crouching: false, seen: false,
  };
  avatar.mesh.userData.hitBoxes.forEach((box) => { box.userData.rec = rec; box.userData.bot = null; });
  net.remote.set(id, rec);
  return rec;
}

function clearRemotes() {
  for (const rec of net.remote.values()) {
    rec.avatar.inUse = false;
    setCharacterVisible(rec.avatar.mesh, false);
    rec.avatar.glider.visible = false;
  }
  net.remote.clear();
}

function applyPlayerState(rec, s) {
  // ignore malformed updates (a broken or tampered message must not put NaN into the physics)
  if (!Array.isArray(s) || s.length < 12) return;
  for (let i = 1; i <= 10; i++) if (typeof s[i] !== 'number' || !Number.isFinite(s[i])) return;
  if (Math.abs(s[1]) > 5000 || Math.abs(s[3]) > 5000 || Math.abs(s[2]) > 2000) return;
  rec.pos.set(s[1], s[2], s[3]);
  if (!rec.seen) { rec.view.copy(rec.pos); rec.seen = true; resetRig(rec.avatar.mesh, s[1], s[3], s[4] + Math.PI); }
  rec.yaw = s[4];
  rec.pitch = s[5];
  rec.s = s[6];
  rec.flags = s[7];
  rec.weapon = WEAPON_NAMES[s[8]] || 'SIDEARM';
  rec.health = s[9];
  rec.shield = s[10];
  if (!rec.left) rec.alive = !!s[11];
  rec.crouching = !!(rec.flags & 4);
  rec.status = rec.alive && rec.s === STATE_CODES.ground ? 'alive' : 'away';
}

function remoteShot(rec, point) {
  const avatar = rec.avatar.mesh;
  fireFx(avatar);
  muzzleWorld(avatar, rec.weapon, tmpA);
  tmpB.set(point[0], point[1], point[2]);
  spawnTracer(tmpA, tmpB);
  const distance = Math.hypot(rec.pos.x - player.pos.x, rec.pos.z - player.pos.z);
  playGunshot(rec.weapon, Math.max(0, 0.22 * (1 - distance / 120)), distance);
}

/** Host: a friend's update (their character + shots they fired). */
function receivePlayerState(s, fx, id) {
  const rec = net.remote.get(id);
  if (!rec || !Array.isArray(s)) return;
  applyPlayerState(rec, s);
  if (Array.isArray(fx)) {
    for (const shot of fx.slice(0, 12)) {
      if (!Array.isArray(shot) || shot.length < 3 || !Number.isFinite(shot[0]) || !Number.isFinite(shot[1]) || !Number.isFinite(shot[2])) continue;
      remoteShot(rec, shot);
      net.fx.push(['p', id, shot[0], shot[1], shot[2]]);
      botNoise(rec.pos.x, rec.pos.z, 0, 125);
    }
  }
}

/** Client: the host's snapshot of bots, storm, bus and everybody's characters. */
function applySnapshot(msg) {
  if (!net.online) return;
  match.busTime = msg.bt;
  const st = msg.st;
  storm.index = st[0];
  storm.stage = ['wait', 'shrink', 'final'][st[1]];
  storm.remaining = st[2];
  storm.radius = st[3];
  storm.center.set(st[4], st[5]);
  storm.nextCenter.set(st[6], st[7]);
  storm.nextRadius = st[8];
  storm.damage = st[9];
  storm.stageTime = st[10];
  msg.b.forEach((e, i) => {
    const bot = bots[i];
    if (!bot) return;
    const status = BOT_STATUS[e[0]];
    if (status !== bot.status) {
      if (status === 'dead') {
        setCharacterVisible(bot.mesh, false);
        bot.glider.visible = false;
        if (bot.status === 'alive') { for (const name of CONSUMABLES) bot.heals[name] = 0; dropBotLoot(bot); }
      }
      if (status === 'gliding' || (status === 'alive' && bot.status === 'bus')) {
        bot.pos.set(e[1], e[2], e[3]);
        resetRig(bot.mesh, e[1], e[3], e[4]);
      }
      bot.status = status;
    }
    bot.netTarget = bot.netTarget || new THREE.Vector3();
    bot.netTarget.set(e[1], e[2], e[3]);
    bot.facing = e[4];
    bot.netFlags = e[5];
    bot.health = e[6];
    bot.shield = e[7];
    if (WEAPON_NAMES[e[8]]) bot.weapon = bot.held = WEAPON_NAMES[e[8]];
  });
  for (const s of msg.p) {
    if (s[0] === net.myId) continue;
    const rec = net.remote.get(s[0]);
    if (rec) applyPlayerState(rec, s);
  }
  for (const f of msg.fx) {
    if (f[0] === 'b') {
      const bot = bots[f[1]];
      if (!bot || bot.status === 'dead') continue;
      fireFx(bot.mesh);
      muzzleWorld(bot.mesh, bot.weapon, tmpA);
      tmpB.set(f[2], f[3], f[4]);
      spawnTracer(tmpA, tmpB, '#ffcf8a');
      const distance = Math.hypot(player.pos.x - bot.pos.x, player.pos.z - bot.pos.z);
      playGunshot(bot.weapon, Math.max(0, 0.2 * (1 - distance / 110)), distance);
    } else if (f[1] !== net.myId) {
      const rec = net.remote.get(f[1]);
      if (rec) remoteShot(rec, [f[2], f[3], f[4]]);
    }
  }
}

/** Every frame, on both sides: move and animate the other humans' characters. */
function updateRemoteAvatars(dt) {
  for (const rec of net.remote.values()) {
    const { mesh, glider } = rec.avatar;
    const visible = rec.seen && rec.alive && (rec.s === STATE_CODES.gliding || rec.s === STATE_CODES.ground);
    if (mesh.visible !== visible) setCharacterVisible(mesh, visible);
    glider.visible = visible && rec.s === STATE_CODES.gliding && !(rec.flags & 128);
    if (!visible) continue;
    if (rec.view.distanceToSquared(rec.pos) > 400) rec.view.copy(rec.pos);
    else rec.view.lerp(rec.pos, 1 - Math.exp(-14 * dt));
    mesh.position.copy(rec.view);
    setCharacterShadow(mesh, mesh.position.distanceToSquared(camera.position) < 70 * 70);
    animateCharacter(mesh, dt, {
      facing: rec.yaw + Math.PI, pitch: rec.s === STATE_CODES.gliding ? clamp(rec.pitch, -0.5, 0.5) : rec.pitch,
      aim: !!(rec.flags & 1), sprint: !!(rec.flags & 2), crouch: !!(rec.flags & 4), airborne: !!(rec.flags & 8),
      gliding: rec.s === STATE_CODES.gliding, skydive: rec.s === STATE_CODES.gliding && !!(rec.flags & 128), firing: mesh.userData.anim.recoil > 0.3, weapon: rec.weapon,
      reload: rec.flags & 16 ? 0.5 : -1, swing: rec.flags & 32 ? (match.time * 2) % 1 : -1, use: rec.flags & 64 ? (match.time * 0.4) % 1 : -1,
    });
    placeBlob(mesh, rec.view.x, rec.view.z, rec.view.y);
    if (glider.visible) {
      glider.position.set(rec.view.x, rec.view.y + GLIDER_Y, rec.view.z);
      glider.rotation.y = rec.yaw;
    }
  }
}

/** Client: bots are puppets driven by the host's snapshots. */
let remoteBotFrame = 0;
function updateBotPuppets(dt) {
  remoteBotFrame++;
  for (const bot of bots) {
    if (bot.status === 'dead' || bot.status === 'bus' || !bot.netTarget) {
      if (bot.mesh.visible && bot.status !== 'alive' && bot.status !== 'gliding') setCharacterVisible(bot.mesh, false);
      continue;
    }
    if (bot.pos.distanceToSquared(bot.netTarget) > 900) bot.pos.copy(bot.netTarget);
    else bot.pos.lerp(bot.netTarget, 1 - Math.exp(-12 * dt));
    const mesh = bot.mesh;
    mesh.position.copy(bot.pos);
    const d2 = mesh.position.distanceToSquared(camera.position);
    const near = d2 < 250 * 250;
    if (mesh.visible !== near) setCharacterVisible(mesh, near);
    setCharacterShadow(mesh, d2 < 70 * 70);
    bot.glider.visible = bot.status === 'gliding' && !(bot.netFlags & 64);
    if (bot.glider.visible) {
      bot.glider.position.set(bot.pos.x, bot.pos.y + GLIDER_Y, bot.pos.z);
      bot.glider.rotation.y = bot.facing + Math.PI;
    }
    // same level of detail as on the host: far characters animate every third frame
    bot.animDt = (bot.animDt || 0) + dt;
    if (near && (d2 < 90 * 90 || (remoteBotFrame + bot.id) % 3 === 0)) {
      const adt = Math.min(bot.animDt, 0.12);
      bot.animDt = 0;
      animateCharacter(mesh, adt, {
        facing: bot.facing, pitch: 0, aim: !!(bot.netFlags & 1), sprint: !!(bot.netFlags & 2), gliding: bot.status === 'gliding', skydive: bot.status === 'gliding' && !!(bot.netFlags & 64),
        airborne: !!(bot.netFlags & 4), firing: mesh.userData.anim.recoil > 0.3, weapon: bot.held || bot.weapon,
        reload: bot.netFlags & 16 ? (match.time * 0.7) % 1 : -1, use: bot.netFlags & 8 ? (match.time * 0.4) % 1 : -1,
        swing: bot.netFlags & 32 ? (match.time * 2) % 1 : -1,
      });
      placeBlob(mesh, bot.pos.x, bot.pos.z, bot.pos.y);
    }
  }
}

/** Shots to show this snapshot; if more piled up (a big fight), the oldest are dropped instead of lagging behind. */
function takeEffects() {
  const fx = net.fx.splice(0, 60);
  net.fx.length = 0;
  return fx;
}
function hostSnapshot() {
  const stage = { wait: 0, shrink: 1, final: 2 }[storm.stage];
  return {
    t: 's',
    bt: r2(match.busTime),
    st: [storm.index, stage, r2(storm.remaining), r2(storm.radius), r2(storm.center.x), r2(storm.center.y),
      r2(storm.nextCenter.x), r2(storm.nextCenter.y), r2(storm.nextRadius), storm.damage, r2(storm.stageTime)],
    b: bots.map((bot) => [BOT_STATUS.indexOf(bot.status), r2(bot.pos.x), r2(bot.pos.y), r2(bot.pos.z), r2(bot.facing),
      (bot.aiming ? 1 : 0) | (bot.sprinting ? 2 : 0) | (bot.airborne ? 4 : 0) | (bot.using ? 8 : 0) | (bot.reloadUntil ? 16 : 0) | (match.time - (bot.swingStart ?? -9) < 0.5 ? 32 : 0) | (bot.status === 'gliding' && bot.skydive ? 64 : 0),
      Math.max(0, Math.round(bot.health)), Math.round(bot.shield || 0), WEAPON_NAMES.indexOf(bot.held)]),
    p: [selfState(), ...[...net.remote.values()].map((rec) => [rec.id, r2(rec.pos.x), r2(rec.pos.y), r2(rec.pos.z), r2(rec.yaw), r2(rec.pitch),
      rec.s, rec.flags, WEAPON_NAMES.indexOf(rec.weapon), rec.health, rec.shield, rec.alive ? 1 : 0])],
    fx: takeEffects(),
  };
}

/** Per frame networking: host streams snapshots, client streams its character. */
function updateNetwork(dt) {
  if (!net.online) return;
  updateRemoteAvatars(dt);
  net.sendClock -= dt;
  if (net.role === 'host') {
    if (net.sendClock <= 0 && net.conns.size) {
      net.sendClock = 1 / 12;
      const snapshot = hostSnapshot();
      // only to the friends still in the match (one who went back to the lobby doesn't need it)
      for (const [id, conn] of net.conns) if (conn.open && !net.remote.get(id)?.left) conn.send(snapshot);
    }
    if (match.state === 'bus' || match.state === 'gliding' || match.state === 'ground' || match.state === 'spectate') {
      if (match.mode === 'versus') versusCheck();
      else if (humansAlive() === 0 && matesAlive() === 0) hostEnd(false, player.deathCause);
      else if (bots.every((bot) => bot.status === 'dead' || bot.mate)) hostEnd(true);
    }
  } else if (net.sendClock <= 0 && net.hostConn && net.hostConn.open) {
    net.sendClock = 1 / 15;
    net.hostConn.send({ t: 'p', s: selfState(), fx: net.fx.splice(0, 12) });
  }
}

/** Your shot, as seen by the others (host relays it). */
function shareShot(point) {
  if (!net.online) return;
  if (net.role === 'host') net.fx.push(['p', net.myId, r2(point.x), r2(point.y), r2(point.z)]);
  else net.fx.push([r2(point.x), r2(point.y), r2(point.z)]);
}

/** Versus: damage you dealt to another human. Their own game applies it (the host relays guests' hits). */
function hitHuman(rec, amount) {
  const d = Math.round(amount * 10) / 10;
  if (net.role === 'host') sendTo(rec.id, { t: 'dmg', a: d, src: 'player', by: net.myId });
  else if (net.hostConn && net.hostConn.open) net.hostConn.send({ t: 'pvp', to: rec.id, d });
  // predicted locally so the damage number and the shield colour feel right; the snapshot corrects it
  const absorbed = Math.min(rec.shield || 0, d);
  rec.shield -= absorbed;
  rec.health = Math.max(0, rec.health - (d - absorbed));
  return false; // the elimination is confirmed by the host
}

/** Damage you dealt to a bot: applied directly, or sent to the host when you're a guest. */
function hitBot(bot, amount) {
  if (isClient()) {
    if (net.hostConn?.open) {
      const d = Math.round(amount * 10) / 10;
      net.hostConn.send({ t: 'hit', b: bot.id - 1, d });
      net.hitsSent++;
      // Predict shield depletion between host snapshots, as for human targets.
      bot.shield = Math.max(0, (bot.shield || 0) - d);
    }
    return false;
  }
  return damageBot(bot, amount, true, player.pos);
}

export { makeRemote, clearRemotes, receivePlayerState, applySnapshot, updateBotPuppets, updateNetwork, shareShot, hitHuman, hitBot };
