import * as THREE from 'three';
import { rand } from '../core/math.js';
import { outsideStorm } from '../match/storm.js';
import { bots } from '../match/actors.js';
import { player } from '../match/player.js';
import { match } from '../match/session.js';
import { callSquad } from './squad.js';
import { occluderHit, sightLine } from '../physics/sight.js';
import { net, isClient } from '../network/session.js';

const tmpC = new THREE.Vector3();

/** Visible opponents nearby: you're harder to spot when crouched and quiet, or behind the bot. */
function findEnemy(bot) {
  const candidates = [];
  const fx = Math.sin(bot.facing), fz = Math.cos(bot.facing);
  const fresh = match.time - bot.landedAt < 25; // just landed: loot first, fight only what's close
  const reach = (pos, quiet, human) => {
    const dx = pos.x - bot.pos.x, dz = pos.z - bot.pos.z, d = Math.hypot(dx, dz);
    // bots notice people from further away than they notice each other (so the action finds you)
    let range = quiet ? 40 : human ? 72 : 46;
    if (fresh) range = Math.min(range, human ? 26 : 14);
    if (d > 1 && (dx * fx + dz * fz) / d < -0.25 && match.time - bot.lastSeen > 3) range *= 0.6; // behind it
    return d < range ? d : -1;
  };
  if (player.alive && match.state === 'ground' && bot.team !== 0) {
    const d = reach(player.pos, player.crouching && match.time - player.lastShot > 2, true);
    if (d >= 0) candidates.push([d, player]);
  }
  for (const other of bots) {
    if (other === bot || other.status !== 'alive' || other.team === bot.team) continue;
    const d = reach(other.pos, false);
    if (d >= 0) candidates.push([d, other]);
  }
  if (bot.team !== 0) {
    for (const rec of net.remote.values()) {
      if (rec.status !== 'alive') continue;
      const d = reach(rec.pos, rec.crouching, true);
      if (d >= 0) candidates.push([d, rec]);
    }
  }
  candidates.sort((x, y) => x[0] - y[0]);
  // stick with the current target while it's still visible (no flip-flopping between two); someone behind
  // builds close by counts too (the bot shoots the builds down)
  const seen = (c) => { const s = sightLine(bot.pos, c[1].pos); return s === 0 || (s === 1 && c[0] < 45); };
  const current = bot.enemy && candidates.find((c) => c[1] === bot.enemy);
  if (current && seen(current)) return bot.enemy;
  for (let i = 0; i < Math.min(3, candidates.length); i++) {
    if (seen(candidates[i])) return candidates[i][1];
  }
  return null;
}

/** A build right in front of a bot (that it walks into), or null. */
const aheadRay = new THREE.Raycaster();
function buildAhead(bot, dx, dz) {
  for (const up of [1.0, 2.6]) {
    aheadRay.set(tmpC.set(bot.pos.x, bot.pos.y + up, bot.pos.z), new THREE.Vector3(dx, 0, dz));
    aheadRay.far = 2.6;
    const hit = occluderHit(aheadRay);
    if (hit && hit.piece && hit.piece.build) return hit;
    if (hit) return null;
  }
  return null;
}

/** Gunfire is heard: bots in earshot with nothing better to do go and have a look. */
function botNoise(x, z, team, radius) {
  if (isClient() || outsideStorm(x, z)) return;
  if (team === 0) callSquad(x, z);
  for (const bot of bots) {
    if (bot.status !== 'alive' || (bot.mate && bot.buddy) || bot.team === team || bot.enemy || bot.using) continue;
    if (Math.abs(bot.pos.x - x) > radius || Math.abs(bot.pos.z - z) > radius) continue;
    if (bot.noise && match.time < bot.noise.until - 5) continue;
    const d = Math.hypot(bot.pos.x - x, bot.pos.z - z);
    if (d > radius || d < 5 || Math.random() > 0.5) continue;
    bot.noise = { x: x + rand(-7, 7), z: z + rand(-7, 7), until: match.time + rand(7, 12) };
  }
}

export { findEnemy, buildAhead, botNoise };
