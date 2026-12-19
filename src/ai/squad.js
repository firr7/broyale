import { clampToIsland, locations } from '../world/terrain.js';
import { groundAt } from '../world/ground.js';
import { houses } from '../world/buildings.js';
import { rand } from '../core/math.js';
import { setCharacterVisible, resetRig } from '../character/avatar.js';
import { BUS_SCALE } from '../graphics/vehicles.js';
import { GLIDER_AUTO_HEIGHT } from '../character/body.js';
import { matchIsland, storm, outsideStorm } from '../match/storm.js';
import { bus, bots } from '../match/actors.js';
import { player } from '../match/player.js';
import { match } from '../match/session.js';
import { net } from '../network/session.js';
import { STATE_CODES } from '../network/protocol.js';

/* =====================================================================
   Bots
   ===================================================================== */
const mateSpotOut = { x: 0, z: 0 };
/** Where a teammate likes to be: a loose arc around the squad member it is with. */
const MATE_ANGLES = [1.5, -1.5, 2.5]; // left flank, right flank, ahead-left: never between you and the camera or in your line of fire
function mateSpot(bot, radius = 6, anchor = bot.buddy) {
  const a = anchor.yaw + MATE_ANGLES[bot.mateIndex % 3];
  mateSpotOut.x = anchor.pos.x + Math.sin(a) * radius;
  mateSpotOut.z = anchor.pos.z + Math.cos(a) * radius;
  return mateSpotOut;
}

/* ---- AI teammates: each one picks a squad member to play alongside (you or an online friend), spreading out
   between you; they still loot, heal, and run to help whoever in the squad is being shot at. If no human of the
   squad is left on the island, they carry on as a squad of their own, following the first of them. ---- */
const anchorPool = [];
function anchorFor(i) { return anchorPool[i] || (anchorPool[i] = { key: '', pos: null, yaw: 0, gliding: false }); }
function assignBuddies() {
  const mates = [];
  for (const bot of bots) if (bot.mate && (bot.status === 'alive' || bot.status === 'gliding')) mates.push(bot);
  if (!mates.length) return 0;
  let n = 0;
  const addAnchor = (key, pos, yaw, gliding) => { const a = anchorFor(n++); a.key = key; a.pos = pos; a.yaw = yaw; a.gliding = gliding; };
  if (player.alive && (match.state === 'ground' || match.state === 'gliding')) addAnchor('me', player.pos, player.yaw, match.state === 'gliding');
  if (match.mode === 'squad') {
    for (const rec of net.remote.values()) {
      if (!rec.alive || rec.left || !rec.seen || (rec.s !== STATE_CODES.ground && rec.s !== STATE_CODES.gliding)) continue;
      addAnchor(rec.id, rec.pos, rec.yaw, rec.s === STATE_CODES.gliding);
    }
  }
  if (n) {
    // nearest human, but spread out (a busy human counts as further away) and loyal to the current one
    const load = new Map();
    mates.sort((a, b) => a.mateIndex - b.mateIndex);
    for (const bot of mates) {
      let best = null, bestScore = Infinity;
      for (let i = 0; i < n; i++) {
        const h = anchorPool[i];
        const score = Math.hypot(h.pos.x - bot.pos.x, h.pos.z - bot.pos.z) + (load.get(h.key) || 0) * 120 - (bot.buddyKey === h.key ? 45 : 0);
        if (score < bestScore) { bestScore = score; best = h; }
      }
      bot.buddy = best;
      bot.buddyKey = best.key;
      load.set(best.key, (load.get(best.key) || 0) + 1);
    }
  } else {
    // no human of the squad on the island: the first bot plays on its own, the others stick with it
    const lead = mates.find((bot) => bot.status === 'alive') || mates[0];
    const a = anchorFor(0);
    a.key = `bot${lead.id}`; a.pos = lead.pos; a.yaw = lead.facing + Math.PI; a.gliding = lead.status === 'gliding';
    for (const bot of mates) { bot.buddy = bot === lead ? null : a; bot.buddyKey = bot === lead ? '' : a.key; }
  }
  return n;
}

/** Someone in the squad is being shot at: teammate bots nearby come and help. */
function callSquad(x, z) {
  for (const mate of bots) {
    if (!mate.mate || mate.status !== 'alive' || mate.enemy) continue;
    if (Math.abs(mate.pos.x - x) > 110 || Math.abs(mate.pos.z - z) > 110) continue;
    if (mate.buddy) mate.assist = { x, z, until: match.time + 10 };
    else mate.noise = { x, z, until: match.time + 10 };
  }
}

function dropBot(bot) {
  if (bot.status !== 'bus') return;
  bot.status = 'gliding';
  bot.pos.copy(bus.position);
  bot.pos.x += rand(-3, 3);
  bot.pos.z += rand(-3, 3);
  bot.pos.y -= 3.5 * BUS_SCALE;
  // Aim for a point of interest within reach, or somewhere random nearby.
  let nearest = { x: matchIsland.x, z: matchIsland.z }, best = Infinity;
  for (const place of locations) {
    if (place.island !== matchIsland.id) continue;
    const d = Math.hypot(place.x - bot.pos.x, place.z - bot.pos.z);
    if (d < best) { best = d; nearest = place; }
  }
  if (Math.random() < 0.55) {
    const reach = Math.min(best, 140) / (best || 1);
    bot.target.set(bot.pos.x + (nearest.x - bot.pos.x) * reach + rand(-12, 12), 0, bot.pos.z + (nearest.z - bot.pos.z) * reach + rand(-12, 12));
  } else {
    bot.target.set(bot.pos.x + rand(-35, 35), 0, bot.pos.z + rand(-35, 35));
  }
  clampToIsland(bot.target, 20);
  bot.facing = Math.atan2(bot.target.x - bot.pos.x, bot.target.z - bot.pos.z);
  bot.mesh.position.copy(bot.pos);
  resetRig(bot.mesh, bot.pos.x, bot.pos.z, bot.facing);
  setCharacterVisible(bot.mesh, true);
  // skydiving first, the glider opens lower down (each bot at its own height)
  bot.skydive = true;
  bot.deployAt = rand(GLIDER_AUTO_HEIGHT, GLIDER_AUTO_HEIGHT + 45);
  bot.glider.visible = false;
}

/** The closest opponent (you, a friend or a bot of another team) within maxDistance — bots go hunting. */
function nearestOpponent(bot, maxDistance) {
  let best = null, bestD = maxDistance;
  const consider = (target, pos, human) => {
    const d = Math.hypot(pos.x - bot.pos.x, pos.z - bot.pos.z) * (human ? 1 : 1.8);
    if (d < bestD) { bestD = d; best = target; }
  };
  if (bot.team !== 0) {
    if (player.alive && match.state === 'ground') consider(player, player.pos, true);
    for (const rec of net.remote.values()) if (rec.status === 'alive') consider(rec, rec.pos, true);
  }
  for (const other of bots) if (other !== bot && other.status === 'alive' && other.team !== bot.team) consider(other, other.pos);
  return best;
}

function chooseBotWander(bot, centerX = bot.pos.x, centerZ = bot.pos.z, spread = 85) {
  bot.detours = 0;
  // hunters: a good share of the time, head roughly to where the nearest opponent is
  if (!(bot.mate && bot.buddy) && Math.random() < 0.42) {
    const prey = nearestOpponent(bot, 170);
    if (prey && !outsideStorm(prey.pos.x, prey.pos.z)) {
      bot.wander.set(prey.pos.x + rand(-14, 14), 0, prey.pos.z + rand(-14, 14));
      clampToIsland(bot.wander, 20);
      return;
    }
  }
  bot.wander.set(centerX + rand(-spread, spread), 0, centerZ + rand(-spread, spread));
  clampToIsland(bot.wander, 20);
  if (outsideStorm(bot.wander.x, bot.wander.z)) bot.wander.set(storm.center.x + rand(-6, 6), 0, storm.center.y + rand(-6, 6));
  // like players, bots like to loot houses
  if (Math.random() < 0.35) {
    let nearest = null, best = 110;
    for (const house of houses) {
      const d = Math.hypot(house.x - centerX, house.z - centerZ);
      if (d < best && !outsideStorm(house.x, house.z)) { best = d; nearest = house; }
    }
    if (nearest) {
      // the doorway, then the room behind it
      const inside = Math.random() < 0.5;
      const lz = nearest.d / 2 + (inside ? -3 : 4);
      bot.wander.set(nearest.x + lz * nearest.sin, 0, nearest.z + lz * nearest.cos);
    }
  }
}

function landBot(bot) {
  bot.skydive = false;
  bot.status = 'alive';
  bot.landedAt = match.time;
  bot.glider.visible = false;
  bot.pos.y = groundAt(bot.pos.x, bot.pos.z, bot.pos.y);
  bot.fallPeak = bot.pos.y;
  bot.vy = 0;
  bot.stuck = 0;
  bot.detour = 0;
  chooseBotWander(bot);
}

export { mateSpot, assignBuddies, callSquad, dropBot, chooseBotWander, landBot };
