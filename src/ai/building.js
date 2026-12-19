import { terrainY } from '../world/terrain.js';
import { BUILD_G, BUILD_H, BUILD_COST, RAMP_STEP, DIRS } from '../config/building.js';
import { buildKeys, allocateBuildId, buildKey, createBuild, rampUnder } from '../building/structures.js';
import { groundAt } from '../world/ground.js';
import { mapGround, houseAt } from '../world/floors.js';
import { clamp, rand } from '../core/math.js';
import { playTone } from '../engine/audio.js';
import { player } from '../match/player.js';
import { match } from '../match/session.js';
import { buildPhase, buildPlanAt, liftOntoRamp } from '../building/controls.js';
import { isClient, isOnlineHost } from '../network/session.js';
import { broadcast } from '../network/transport.js';

/**
 * Shot at, a bot sometimes builds cover like a player would: a wall between it and the shooter, a ramp leaning on
 * that wall (it ends up on top), or — hurt — a box of four walls. Its materials run out (chests give more).
 */
function botPanicBuild(bot, from) {
  if (bot.status !== 'alive' || !bot.grounded || isClient() || bot.rush || (bot.mats || 0) < BUILD_COST) return;
  if (match.time - (bot.lastBuild ?? -99) < 3.6 / bot.skill) return;
  const dx = from.x - bot.pos.x, dz = from.z - bot.pos.z, dist = Math.hypot(dx, dz);
  if (dist < 5 || dist > 140 || Math.random() > (bot.health < 50 ? 0.7 : 0.42)) return;
  bot.lastBuild = match.time;
  const G = BUILD_G, H = BUILD_H, ix = Math.floor(bot.pos.x / G), iz = Math.floor(bot.pos.z / G), feet = bot.pos.y;
  const dir = Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 0 : 2) : (dz > 0 ? 1 : 3);
  const phase = buildPhase(ix, iz, feet);
  const level = Math.round((phase + Math.floor((feet - phase + 0.6) / H) * H) * 100) / 100;
  const wallTo = (d) => (d === 0 ? { k: 0, x: ix + 1, z: iz, y: level, d: 1 } : d === 2 ? { k: 0, x: ix, z: iz, y: level, d: 1 }
    : d === 1 ? { k: 0, x: ix, z: iz + 1, y: level, d: 0 } : { k: 0, x: ix, z: iz, y: level, d: 0 });
  const r = Math.random(), plan = [wallTo(dir)];
  if (bot.health < 55 && r < 0.4) plan.push(wallTo((dir + 1) % 4), wallTo((dir + 2) % 4), wallTo((dir + 3) % 4)); // a box
  else if (r < 0.45) plan.push({ k: 2, x: ix, z: iz, y: level, d: dir }); // "/|": up onto a ramp behind the wall
  let made = 0;
  for (const spec of plan) {
    if (bot.mats < BUILD_COST) break;
    const b = createBuild(spec, allocateBuildId(), `bot:${bot.team}`);
    if (!b) continue;
    bot.mats -= BUILD_COST;
    made++;
    if (isOnlineHost()) broadcast({ t: 'bo', id: b.id, ...spec, by: b.owner });
  }
  if (made) {
    const d = Math.hypot(bot.pos.x - player.pos.x, bot.pos.z - player.pos.z);
    if (d < 70) playTone(280, 0.06, 0.08 * (1 - d / 70), 'triangle');
  }
}

/** A bot puts up a piece of its own (host / offline); false if it can't (no materials, or no room there). */
function botBuild(bot, spec) {
  if ((bot.mats || 0) < BUILD_COST) return false;
  if (buildKeys.has(buildKey(spec))) return true;
  const b = createBuild(spec, allocateBuildId(), `bot:${bot.team}`);
  if (!b) return false;
  bot.mats -= BUILD_COST;
  bot.lastBuild = match.time;
  if (b.type === 'ramp' && liftOntoRamp(bot.pos, b)) { bot.vy = 0; bot.grounded = true; }
  if (isOnlineHost()) broadcast({ t: 'bo', id: b.id, ...spec, by: b.owner });
  const d = Math.hypot(bot.pos.x - player.pos.x, bot.pos.z - player.pos.z);
  if (d < 60) playTone(260 + spec.k * 60, 0.05, 0.07 * (1 - d / 60), 'triangle');
  return true;
}

/**
 * Ramp rush: someone up on builds or on a roof, out of reach on foot. A bot with the materials runs at them building
 * ramps one level up at a time (with a wall under each when it has plenty: "/|/|"), then a floor or two across to
 * them, and fights from up there — like a player would, instead of shooting at their builds from below.
 */
function botMayRush(bot, enemy, dist) {
  if (bot.rush || !bot.grounded || bot.frozen || bot.using || isClient() || match.time < (bot.rushNext || 0)) return false;
  if ((bot.mats || 0) < BUILD_COST * 3 || match.time - (bot.lastBuild ?? -99) < 1) return false;
  const dy = enemy.pos.y - bot.pos.y;
  if (dy < 4.5 || dy > BUILD_H * 7 || dist < 3 || dist > 55) return false;
  bot.rushNext = match.time + rand(1.5, 3);
  // only for someone up on something (builds, a roof, a tower) — a hill you just walk up
  if (enemy.pos.y - terrainY(enemy.pos.x, enemy.pos.z) < 3.5) return false;
  if (houseAt(bot.pos.x, bot.pos.z, bot.pos.y + 0.5) || houseAt(enemy.pos.x, enemy.pos.z, enemy.pos.y + 0.5)) return false;
  if (Math.random() > 0.3 + 0.55 * bot.smart) return false;
  const dx = enemy.pos.x - bot.pos.x, dz = enemy.pos.z - bot.pos.z;
  const dir = Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 0 : 2) : (dz > 0 ? 1 : 3);
  const [ux, uz] = DIRS[dir];
  // the way up has to be clear of the map: nothing (a house, its roof) where the ramps would go
  const along = dx * ux + dz * uz, slope = BUILD_H / BUILD_G;
  for (let t = 2; t < along - 3; t += 2.5) {
    const x = bot.pos.x + ux * t, z = bot.pos.z + uz * t, y = bot.pos.y + Math.min(dy, t * slope);
    if (houseAt(x, z, y + 1) || mapGround(x, z, y + 2.5) > y + 1.2) return false;
  }
  // up the column of cells they're in (lined up first if it's off to the side), so it comes out right next to them
  const G = BUILD_G, col = dir % 2 === 0 ? Math.floor(enemy.pos.z / G) : Math.floor(enemy.pos.x / G);
  const myCol = dir % 2 === 0 ? Math.floor(bot.pos.z / G) : Math.floor(bot.pos.x / G);
  if (Math.abs(col - myCol) > 3) return false;
  const need = Math.ceil((dy - 0.8) / BUILD_H); // ramps (one cell each) to get level with them
  bot.rush = { target: enemy, dir, col, need, phase: rushRoom(bot, enemy, dir) > need && col === myCol ? 'climb' : 'back', since: match.time, until: match.time + 20,
    backUntil: match.time + 4.5, bestY: bot.pos.y, upAt: match.time, nextAt: match.time, walls: bot.mats >= 80 && bot.smart > 0.35 };
  bot.detour = 0;
  return true;
}
/** Whole cells between a bot and its target along a grid direction (the ramps have to fit in before them). */
function rushRoom(bot, enemy, dir) {
  const G = BUILD_G;
  return dir === 0 ? Math.floor(enemy.pos.x / G) - Math.floor(bot.pos.x / G) : dir === 2 ? Math.floor(bot.pos.x / G) - Math.floor(enemy.pos.x / G)
    : dir === 1 ? Math.floor(enemy.pos.z / G) - Math.floor(bot.pos.z / G) : Math.floor(bot.pos.z / G) - Math.floor(enemy.pos.z / G);
}
function endRush(bot, wait = 5, why = '') {
  bot.rush = null;
  bot.rushWhy = why; // (for the tests)
  bot.rushNext = match.time + wait;
}
/** One frame of a ramp rush: where to go (sets bot.rushDir) and what to build. Returns false once it's over. */
function botRushStep(bot, enemy, dt) {
  const r = bot.rush, G = BUILD_G, [ux, uz] = DIRS[r.dir];
  if (enemy && enemy !== r.target && r.phase !== 'hold') r.target = enemy;
  const t = r.target;
  const alive = t === player ? player.alive && match.state === 'ground' : t.remoteId ? t.alive && !t.left : t.status === 'alive';
  if (!alive || match.time - bot.lastSeen > 5 || ((bot.mats || 0) < BUILD_COST && r.phase !== 'hold') || match.time > r.until) { endRush(bot, 5, 'lost'); return false; }
  enemy = t;
  if (bot.pos.y > r.bestY + 0.4) { r.bestY = bot.pos.y; r.upAt = match.time; }
  const ahead = (enemy.pos.x - bot.pos.x) * ux + (enemy.pos.z - bot.pos.z) * uz;
  const dy = enemy.pos.y - bot.pos.y;
  if (!bot.grounded && bot.vy < -7) { endRush(bot, 6, 'fell'); return false; } // knocked off (a ramp shot away)
  const chopping = match.time - (bot.buildHitAt || -9) < 0.9; // (knocking down a build in the way)
  if (chopping) r.upAt = match.time;
  // across to their column of cells / how far from its middle
  const lat = (r.col + 0.5) * G - (r.dir % 2 === 0 ? bot.pos.z : bot.pos.x);
  const room = rushRoom(bot, t, r.dir) > r.need;
  if (r.phase === 'back') {
    // too close to get up in time, or off to the side: back off / step across first, to line the ramps up
    if (room && Math.abs(lat) < 1.5) { r.phase = 'climb'; r.upAt = match.time; }
    else if (match.time > r.backUntil || (bot.stuck > 0.5 && !chopping)) { endRush(bot, 5, 'no room'); return false; }
  }
  if (r.phase === 'climb') {
    if (dy < 0.8) { r.phase = 'hold'; r.holdUntil = match.time + rand(4, 7); } // (level with them already)
    else if (ahead < -G || match.time - r.upAt > 2.6 || (bot.stuck > 0.5 && !chopping)) { endRush(bot, 5, 'stalled'); return false; } // ran past them, or not getting any higher
  }
  if (r.phase === 'bridge') {
    // (it may still be walking up its last ramps: then it ends like the climb, when it stops getting higher)
    if ((dy > 2 && (match.time - r.upAt > 2.6 || (bot.stuck > 0.5 && !chopping))) || match.time > r.bridgeUntil) { endRush(bot, 3, 'bridge'); return false; }
    if (dy < 2 && (ahead < G * 0.9 || (bot.stuck > 0.5 && !chopping))) { r.phase = 'hold'; r.holdUntil = match.time + rand(4, 7); }
  }
  if (r.phase === 'hold') {
    // up there with them: stand and fight (strafing about would walk it off the edge)
    bot.rushDir = null;
    if (match.time > r.holdUntil || dy > 3 || dy < -6) { endRush(bot, 3, 'held'); return false; }
    return true;
  }
  // along its line of cells, kept in the middle of the column
  const side = clamp(lat * 0.6, r.phase === 'back' ? -1 : -0.7, r.phase === 'back' ? 1 : 0.7);
  const fwd = r.phase === 'back' ? (room ? 0 : -1) : 1;
  bot.rushDir = r.dir % 2 === 0 ? [ux * fwd, side] : [side, uz * fwd];
  if (r.phase === 'back') return true;
  // the ramps go one after the other up its column, the next one put up as soon as it reaches the cell of the last
  // (a whole cell ahead of it, however low the frame rate)
  const feet = bot.pos.y, H = BUILD_H;
  const along = (cx, cz) => (r.dir === 0 ? cx : r.dir === 2 ? -cx : r.dir === 1 ? cz : -cz);
  const ready = match.time >= r.nextAt;
  const done = () => { r.nextAt = match.time + 0.1 + 0.16 / bot.skill; return true; };
  const lvl = (y) => Math.round(y * 100) / 100;
  if (!r.last) {
    // the first ramp — or the one it's already on, going the right way
    const on = rampUnder(bot.pos.x, bot.pos.z, feet);
    if (on && on.spec.d === r.dir) { r.last = { x: on.spec.x, z: on.spec.z, y: on.y0 }; return true; }
    if (!bot.grounded || !ready) return true;
    if (r.walls) {
      // "/|": the wall first, then the ramp leaning on it in this very cell (it's lifted onto it)
      const wall = buildPlanAt('wall', bot.pos.x, bot.pos.z, feet, r.dir, 0);
      if (!buildKeys.has(buildKey(wall))) { if (!botBuild(bot, wall)) r.walls = false; return done(); }
    }
    const ramp = buildPlanAt('ramp', bot.pos.x, bot.pos.z, feet, r.dir, 0);
    if (!botBuild(bot, ramp)) { endRush(bot, 5, 'no first ramp'); return false; }
    r.last = { x: ramp.x, z: ramp.z, y: ramp.y };
    return done();
  }
  const L = r.last, top = lvl(L.y + H);
  const reached = along(Math.floor(bot.pos.x / G), Math.floor(bot.pos.z / G)) >= along(L.x, L.z);
  // its last ramp comes out level with them (a metre below is fine: a step up): no more ramps, floors across instead
  if (r.phase === 'climb' && top + 0.05 >= t.pos.y - RAMP_STEP) { r.phase = 'bridge'; r.bridgeUntil = match.time + 9; r.topY = top; }
  if (r.phase === 'bridge') {
    if (!reached) return true;
    const spec = { k: 1, x: L.x + ux, z: L.z + uz, y: r.topY, d: 0 };
    r.last = { x: spec.x, z: spec.z, y: lvl(r.topY - H) };
    // (something to step onto there already — their floor, a roof — no floor of its own)
    const cx = (spec.x + 0.5) * G, cz = (spec.z + 0.5) * G;
    if (buildKeys.has(buildKey(spec)) || Math.abs(groundAt(cx, cz, spec.y + RAMP_STEP) - spec.y) < RAMP_STEP) return true;
    if (!botBuild(bot, spec)) { r.phase = 'hold'; r.holdUntil = match.time + rand(3, 6); }
    return done();
  }
  if (reached) {
    const spec = { k: 2, x: L.x + ux, z: L.z + uz, y: top, d: r.dir };
    if (!buildKeys.has(buildKey(spec)) && !botBuild(bot, spec)) { endRush(bot, 5, 'no ramp'); return false; }
    r.last = { x: spec.x, z: spec.z, y: spec.y };
    return done();
  }
  if (r.walls && ready && bot.mats >= BUILD_COST * 2) {
    // the wall under the top of its last ramp ("/|/|"), when there are materials to spare
    const wall = r.dir === 0 ? { k: 0, x: L.x + 1, z: L.z, y: L.y, d: 1 } : r.dir === 2 ? { k: 0, x: L.x, z: L.z, y: L.y, d: 1 }
      : r.dir === 1 ? { k: 0, x: L.x, z: L.z + 1, y: L.y, d: 0 } : { k: 0, x: L.x, z: L.z, y: L.y, d: 0 };
    if (!buildKeys.has(buildKey(wall))) { botBuild(bot, wall); return done(); }
  }
  return true;
}

export { botPanicBuild, botMayRush, botRushStep };
