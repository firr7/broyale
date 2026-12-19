import { landEdge, PLAY_EDGE } from '../world/terrain.js';
import { houses, STOREY } from '../world/buildings.js';
import { blockAt, houseAt, navPoint, houseLocal } from '../world/floors.js';
import { clamp, rand } from '../core/math.js';
import { storm, outsideStorm } from '../match/storm.js';
import { match } from '../match/session.js';

/** Hurt: run away from the fight, into a nearby building if there's one on the far side. */
function planRetreat(bot, enemy) {
  const ax = bot.pos.x - enemy.pos.x, az = bot.pos.z - enemy.pos.z, l = Math.hypot(ax, az) || 1;
  let target = null, bestD = 34;
  for (const house of houses) {
    const hx = house.x - bot.pos.x, hz = house.z - bot.pos.z, d = Math.hypot(hx, hz);
    if (d < bestD && d > 3 && (hx * ax + hz * az) / (d * l) > 0.25 && !outsideStorm(house.x, house.z)) { bestD = d; target = { x: house.x, z: house.z }; }
  }
  if (!target) {
    for (const turn of [0, 0.7, -0.7, 1.3, -1.3, 2]) {
      const c = Math.cos(turn), s = Math.sin(turn);
      const x = bot.pos.x + ((ax * c - az * s) / l) * 30, z = bot.pos.z + ((ax * s + az * c) / l) * 30;
      if (landEdge(x, z) > PLAY_EDGE - 0.05 || outsideStorm(x, z)) continue;
      target = { x, z };
      break;
    }
  }
  if (!target) target = { x: storm.center.x + rand(-10, 10), z: storm.center.y + rand(-10, 10) };
  bot.retreat = { ...target, until: match.time + rand(3.5, 5) };
  bot.revenge = { x: enemy.pos.x, z: enemy.pos.z, t: match.time };
}

/**
 * In a building with storeys: the way to another floor (or down to the door). Stairs are taken from the landing
 * at the bottom (reached from the room side, never across the opening of the flight below) to the landing at the top.
 */
function stairRoute(bot, b, level, want) {
  const S = b.storeys;
  const dx = bot.pos.x - b.x, dz = bot.pos.z - b.z;
  const lx = dx * b.cos - dz * b.sin, lz = dx * b.sin + dz * b.cos;
  const up = want > level;
  const j = up ? level : level - 1; // the flight to take
  const lane = j % 2 ? S.zB : S.zA, dir = j % 2 ? -1 : 1;
  const lowX = dir > 0 ? S.x0 : S.x1, highX = dir > 0 ? S.x1 : S.x0;
  const floorAt = b.floorY + level * STOREY;
  const inLane = Math.abs(lz - lane) <= S.band / 2 + 0.2 && lx > S.x0 - 0.4 && lx < S.x1 + 0.4;
  const roomSide = S.zB + S.band / 2 + 1.0; // the walkway in front of the stairs
  const goal = () => {
    bot.stairGoal = { b, j, from: level, x: up ? highX + dir * 1.7 : lowX - dir * 1.7, z: lane };
    return houseLocal(b, bot.stairGoal.x, bot.stairGoal.z);
  };
  // committed to this flight (from its landing or already on it): keep going until the floor changes
  const g = bot.stairGoal;
  if (g && g.b === b && g.j === j && g.from === level && Math.abs(lz - lane) < S.band / 2 + 0.8) return houseLocal(b, g.x, g.z);
  if (inLane && (up ? bot.pos.y > floorAt + 0.15 : bot.pos.y < floorAt - 0.15)) return goal();
  // otherwise to the landing at the flight's end on this floor (bottom going up, top going down), via the room side
  const endX = up ? lowX - dir * 1.4 : highX + dir * 1.4;
  if (Math.hypot(lx - endX, lz - lane) < 1.1) return goal();
  const onLanding = (lx - (up ? lowX : highX)) * (up ? -dir : dir) > 0.6;
  return onLanding ? houseLocal(b, endX, lane) : houseLocal(b, endX, roomSide);
}

/** Next point to walk to on the way to (tx, tz) (at height ty, if known), using doorways and stairs. */
function routeTo(bot, tx, tz, ty = null) {
  // in a building with storeys and the target is on another floor (or outside, while we're upstairs)
  const block = blockAt(bot.pos.x, bot.pos.z, bot.pos.y + 0.5);
  if (block) {
    const rel = (bot.pos.y - block.floorY) / STOREY, level = Math.round(rel);
    const g = bot.stairGoal;
    if (g && g.b === block) {
      // on a flight: finish it, off the end onto the landing, before doing anything else
      const dx = bot.pos.x - block.x, dz = bot.pos.z - block.z;
      const lx = dx * block.cos - dz * block.sin, lz = dx * block.sin + dz * block.cos;
      const S = block.storeys;
      const inCorridor = Math.abs(lz - g.z) < S.band / 2 + 0.3 && Math.abs(lx) < block.w / 2; // the lane, landings included
      if (Math.abs(rel - level) * STOREY > 0.7 || (inCorridor && Math.hypot(lx - g.x, lz - g.z) > 0.8)) return houseLocal(block, g.x, g.z);
      bot.stairGoal = null; // made it to the landing
    }
    const top = block.storeys.access ? block.storeys.n : block.storeys.n - 1;
    let want = 0;
    if (ty != null && blockAt(tx, tz, ty) === block) want = clamp(Math.round((ty - block.floorY) / STOREY), 0, top);
    if (want !== level) return stairRoute(bot, block, clamp(level, 0, top), want);
    bot.stairGoal = null;
    if (level > 0) {
      // same floor (or the roof): straight there, but first off the lane of the flight that comes up here
      // (walking back along it would take you down again)
      const S = block.storeys, j = level - 1;
      if (j < S.flights) {
        const dx = bot.pos.x - block.x, dz = bot.pos.z - block.z;
        const lz = dx * block.sin + dz * block.cos, lane = j % 2 ? S.zB : S.zA;
        const ttz = (tx - block.x) * block.sin + (tz - block.z) * block.cos;
        if (Math.abs(lz - lane) < S.band / 2 + 0.3 && Math.abs(ttz - lane) > S.band / 2) {
          const dir = j % 2 ? -1 : 1;
          return houseLocal(block, (dir > 0 ? S.x1 : S.x0) + dir * 1.7, S.zB + S.band / 2 + 1.0);
        }
      }
      return aroundHouses(bot, tx, tz, block);
    }
  }
  const here = houseAt(bot.pos.x, bot.pos.z, bot.pos.y + 0.5);
  const goal = houseAt(tx, tz, -Infinity);
  if (here && here !== goal) {
    const dx = bot.pos.x - here.x, dz = bot.pos.z - here.z;
    const lx = dx * here.cos - dz * here.sin, lz = dx * here.sin + dz * here.cos;
    const doorZ = here.d * 0.2;
    if (here.partitionX != null && lx > here.partitionX + 0.3) {
      return Math.abs(lz - doorZ) > 0.9 ? houseLocal(here, here.partitionX + 1.7, doorZ) : houseLocal(here, here.partitionX - 2, doorZ);
    }
    if (here.partitionX != null && lx > here.partitionX - 1.2 && Math.abs(lz - doorZ) < 1.8) return houseLocal(here, here.partitionX - 2.4, doorZ);
    return lz < here.d / 2 - 2.4 ? houseLocal(here, 0, here.d / 2 - 1.3) : houseLocal(here, 0, here.d / 2 + 4);
  }
  if (!here && goal) {
    // walk to the porch first, then commit to going straight in through the door (no dithering on the threshold)
    if (bot.entering !== goal) {
      const porch = houseLocal(goal, 0, goal.d / 2 + 4);
      const px = porch.x, pz = porch.z;
      if (Math.hypot(bot.pos.x - px, bot.pos.z - pz) > 2.2) return aroundHouses(bot, px, pz, null);
      bot.entering = goal;
    }
    return houseLocal(goal, 0, goal.d / 2 - 2);
  }
  if (here) bot.entering = null;
  return aroundHouses(bot, tx, tz, goal);
}

/** Liang–Barsky: does segment (ax,az)→(bx,bz) cross the box |x|<hx, |z|<hz? */
function segmentHitsBox(ax, az, bx, bz, hx, hz) {
  let t0 = 0, t1 = 1;
  const dx = bx - ax, dz = bz - az;
  for (const [p, q] of [[-dx, ax + hx], [dx, hx - ax], [-dz, az + hz], [dz, hz - az]]) {
    if (Math.abs(p) < 1e-9) { if (q < 0) return false; continue; }
    const r = q / p;
    if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
  }
  return t0 < t1;
}
/** Walk around buildings that stand between the bot and its target (via the best visible corner). */
function aroundHouses(bot, tx, tz, skip) {
  // (houses nowhere near the path are skipped up front: exact, since both tests below need the path to reach the house)
  const minX = Math.min(bot.pos.x, tx), maxX = Math.max(bot.pos.x, tx), minZ = Math.min(bot.pos.z, tz), maxZ = Math.max(bot.pos.z, tz);
  for (const h of houses) {
    if (h === skip) continue;
    const r = h.pathReach || (h.pathReach = Math.hypot(h.w / 2 + 1.4, h.d / 2 + 1.4) + 0.5);
    if (h.x < minX - r || h.x > maxX + r || h.z < minZ - r || h.z > maxZ + r) continue;
    const toLx = (x, z) => (x - h.x) * h.cos - (z - h.z) * h.sin;
    const toLz = (x, z) => (x - h.x) * h.sin + (z - h.z) * h.cos;
    const sx = toLx(bot.pos.x, bot.pos.z), sz = toLz(bot.pos.x, bot.pos.z);
    const ex = toLx(tx, tz), ez = toLz(tx, tz);
    const hx = h.w / 2 + 1.4, hz = h.d / 2 + 1.4;
    if (Math.abs(sx) < hx && Math.abs(sz) < hz) {
      // standing right next to the walls (e.g. just stepped out of the door): step away first
      if (Math.abs(ex) < hx && Math.abs(ez) < hz) continue;
      const ox = Math.abs(sx) / hx > Math.abs(sz) / hz;
      return houseLocal(h, ox ? Math.sign(sx) * (hx + 2) : sx, ox ? sz : Math.sign(sz) * (hz + 2));
    }
    if (!segmentHitsBox(sx, sz, ex, ez, hx, hz)) continue;
    let best = null, bestCost = Infinity;
    if (!bot.visited || bot.visited.house !== h || match.time > bot.visited.until) bot.visited = { house: h, keys: new Set(), until: match.time + 8 };
    for (const cx of [-1, 1]) for (const cz of [-1, 1]) {
      const px = cx * (hx + 1.2), pz = cz * (hz + 1.2), key = cx * 2 + cz;
      if (Math.hypot(px - sx, pz - sz) < 1.6) { bot.visited.keys.add(key); bot.visited.until = match.time + 8; }
      if (bot.visited.keys.has(key)) continue; // corners already walked past: keep going round
      if (segmentHitsBox(sx, sz, px, pz, hx - 0.05, hz - 0.05)) continue;
      const cost = Math.hypot(px - sx, pz - sz) + Math.hypot(ex - px, ez - pz);
      if (cost < bestCost) { bestCost = cost; best = [px, pz]; }
    }
    if (best) return houseLocal(h, best[0], best[1]);
  }
  navPoint.x = tx;
  navPoint.z = tz;
  return navPoint;
}

export { planRetreat, routeTo };
