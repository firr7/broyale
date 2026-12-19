import { itemStats } from '../config/arsenal.js';
import * as THREE from 'three';
import { clamp, lerp, rand } from '../core/math.js';
import { fireFx, muzzleWorld } from '../character/avatar.js';
import { spawnTracer } from '../graphics/effects.js';
import { playGunshot, playSwing } from '../engine/audio.js';
import { BOT_VS_BOT } from '../config/bots.js';
import { player } from '../match/player.js';
import { match } from '../match/session.js';
import { hitPiece } from '../building/actions.js';
import { PICKAXE_PIECE_DAMAGE } from '../config/building.js';
import { damagePlayer, damageBot } from '../combat/damage.js';
import { callSquad } from './squad.js';
import { sightLine } from '../physics/sight.js';
import { botNoise } from './targeting.js';
import { cancelBotUse } from './loot.js';
import { net, isOnlineHost, r2 } from '../network/session.js';
import { sendTo } from '../network/transport.js';

const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpC = new THREE.Vector3();

const missOffset = new THREE.Vector3();
function botSwing(bot, enemy, distance) {
  bot.swingStart = match.time;
  if (enemy === player || enemy.remoteId || enemy.mate) callSquad(bot.pos.x, bot.pos.z);
  const toPlayer = Math.hypot(player.pos.x - bot.pos.x, player.pos.z - bot.pos.z);
  playSwing(Math.max(0, 0.1 * (1 - toPlayer / 40)), distance <= bot.stats.range, toPlayer);
  const sight = sightLine(bot.pos, enemy.pos);
  if (sight === 1 && sightLine.build && sightLine.point.distanceTo(tmpC.set(bot.pos.x, bot.pos.y + 2.7, bot.pos.z)) < 5.5) {
    hitPiece(sightLine.build, PICKAXE_PIECE_DAMAGE, sightLine.point); // a build in the way: knock it down
    return;
  }
  if (distance > bot.stats.range || sight !== 0 || Math.random() > 0.85 * bot.skill) return;
  const damage = bot.stats.damage * rand(0.9, 1.1);
  if (enemy === player) damagePlayer(damage, 'bot', '', bot.name, bot.pos);
  else if (enemy.remoteId) sendTo(enemy.id, { t: 'dmg', a: r2(damage), n: bot.name, x: r2(bot.pos.x), z: r2(bot.pos.z) });
  else damageBot(enemy, damage * BOT_VS_BOT * 1.6, false, bot.pos);
}

function botShoot(bot, enemy, distance) {
  if (bot.stats.melee) { botSwing(bot, enemy, distance); return; }
  // every bullet checks its path: walls (castle walls included), rocks and trees stop it; builds take the bullets
  const sight = sightLine(bot.pos, enemy.pos);
  if (sight === 1 && sightLine.build && sightLine.build.owner === `bot:${bot.team}`) {
    // its own (or its team's) cover in the way: no shot; it stays behind it a moment (heal, reload), then pickaxes
    // out of it (close by) or, still stuck after a while, shoots it down like any build
    if (match.time - (bot.coverSeen ?? -99) > 1.5) bot.coverSince = match.time; // (a new spell behind cover)
    bot.coverSeen = match.time;
    const behind = match.time - bot.coverSince;
    if (behind > 2.5 && Math.hypot(sightLine.point.x - bot.pos.x, sightLine.point.z - bot.pos.z) < 6) {
      bot.swingStart = match.time;
      hitPiece(sightLine.build, PICKAXE_PIECE_DAMAGE * 3, sightLine.point);
      bot.coverSince = match.time;
      return;
    }
    if (behind < 3.5) return;
  }
  if (enemy === player || enemy.remoteId || enemy.mate) callSquad(bot.pos.x, bot.pos.z);
  fireFx(bot.mesh, itemStats(bot.weapon, bot.rarity).kick.pose);
  muzzleWorld(bot.mesh, bot.held, tmpA);
  bot.magLeft--;
  const st = bot.stats;
  const isPlayer = enemy === player;
  const isFriend = !!enemy.remoteId;
  const crouched = isPlayer ? player.crouching : isFriend ? enemy.crouching : false;
  const sprinting = isPlayer ? player.sprinting : isFriend ? !!(enemy.flags & 2) : false;
  const jumping = isPlayer ? !player.grounded : isFriend ? !!(enemy.flags & 8) : enemy.airborne;
  // accurate up close, less so far away; moving targets and jumping shooters miss more
  let chance = lerp(0.8, 0.3, clamp((distance - 5) / Math.max(1, st.range - 5), 0, 1));
  if (crouched) chance *= 0.82;
  if (sprinting) chance *= 0.8;
  if (jumping) chance *= 0.8;
  if (bot.airborne) chance *= 0.8;
  chance *= bot.skill;
  if (!isPlayer && !isFriend) chance *= 0.65;
  const clear = sight === 0;
  if (sight === 2) bot.scan = 0; // look again for a target it can actually see
  const build = sight === 1 ? sightLine.build : null;
  const hit = clear && Math.random() < chance;
  tmpB.set(enemy.pos.x, enemy.pos.y + 2, enemy.pos.z);
  if (build) tmpB.copy(sightLine.point);
  else if (!hit) tmpB.add(missOffset.set(rand(-1.6, 1.6), rand(-0.8, 1.4), rand(-1.6, 1.6)));
  spawnTracer(tmpA, tmpB, '#ffcf8a');
  const toPlayer = Math.hypot(player.pos.x - bot.pos.x, player.pos.z - bot.pos.z);
  playGunshot(bot.held || bot.weapon, Math.max(0, 0.2 * (1 - toPlayer / 110)), toPlayer);
  if (isOnlineHost()) net.fx.push(['b', bot.id - 1, r2(tmpB.x), r2(tmpB.y), r2(tmpB.z)]);
  botNoise(bot.pos.x, bot.pos.z, bot.team, 95);
  if (build) {
    if (Math.random() < 0.9) hitPiece(build, st.damage * (st.shotgun ? 0.8 : 1) * rand(0.85, 1.15), tmpB);
    return;
  }
  if (!hit) return;
  let damage = st.damage * rand(0.85, 1.15);
  if (st.shotgun) damage *= 1 - 0.6 * clamp(distance / st.range, 0, 1);
  else if (Math.random() < 0.12) damage *= 1.5; // the odd headshot
  if (isPlayer) damagePlayer(damage, 'bot', '', bot.name, bot.pos);
  else if (isFriend) sendTo(enemy.id, { t: 'dmg', a: r2(damage), n: bot.name, x: r2(bot.pos.x), z: r2(bot.pos.z) });
  else damageBot(enemy, damage * BOT_VS_BOT, false, bot.pos);
}

/** Bursts, pauses between them, magazines and reloads. */
function botTrigger(bot, enemy, distance, dt) {
  if (bot.using) cancelBotUse(bot);
  bot.held = bot.weapon;
  bot.cooldown = Math.max(-0.1, bot.cooldown - dt);
  if (bot.reloadUntil) {
    if (match.time < bot.reloadUntil) return;
    bot.reloadUntil = 0;
    bot.magLeft = bot.stats.mag;
  }
  if (bot.cooldown > 0 || distance > bot.stats.range) return;
  if (bot.burstLeft <= 0) bot.burstLeft = bot.stats.burst;
  botShoot(bot, enemy, distance);
  bot.burstLeft--;
  if (bot.magLeft <= 0) {
    bot.reloadUntil = match.time + bot.stats.reload;
    bot.burstLeft = 0;
    bot.cooldown = 0.15;
    return;
  }
  bot.cooldown = bot.burstLeft > 0 ? bot.stats.gap : rand(bot.stats.rest[0], bot.stats.rest[1]);
}

export { botTrigger };
