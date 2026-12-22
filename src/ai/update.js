import { camera } from '../engine/scene.js';
import { clampToIsland, terrainY } from '../world/terrain.js';
import { resolveCollisions } from '../physics/movement.js';
import { DIRS, PICKAXE_PIECE_DAMAGE } from '../config/building.js';
import { builds } from '../building/structures.js';
import { groundAt } from '../world/ground.js';
import { houseAt } from '../world/floors.js';
import { TAU, clamp, rand } from '../core/math.js';
import { GLIDER_Y, GLIDER_FALL_SPEED } from '../character/body.js';
import { setCharacterShadow } from '../character/skin.js';
import { setCharacterVisible, placeBlob, animateCharacter } from '../character/avatar.js';
import { storm, inCircle, outsideStorm } from '../match/storm.js';
import { bots } from '../match/actors.js';
import { player } from '../match/player.js';
import { match } from '../match/session.js';
import { hitPiece } from '../building/actions.js';
import { fallDamage, killBot, damageBot } from '../combat/damage.js';
import { botMayRush, botRushStep } from './building.js';
import { mateSpot, assignBuddies, dropBot, chooseBotWander, landBot } from './squad.js';
import { findEnemy, buildAhead } from './targeting.js';
import { botTrigger } from './combat.js';
import { botHealCount, botPickHeal, startBotUse, cancelBotUse, finishBotUse, botWantsLoot, nearestBotChest, botOpenChest } from './loot.js';
import { planRetreat, routeTo } from './navigation.js';
import { isClient } from '../network/session.js';

let botFrame = 0;
function updateBots(dt) {
  botFrame++;
  const humansOut = assignBuddies();
  for (const bot of bots) {
    if (bot.status === 'dead') continue;
    if (bot.status === 'bus') {
      // teammates jump with the first of the squad to jump (you or a friend)
      if (match.busTime >= bot.dropAt || (bot.mate && humansOut > 0)) dropBot(bot);
      continue;
    }
    const mesh = bot.mesh;
    let enemy = null, enemyDistance = Infinity, fleeing = false, engaged = false, moving = false, speed = 6.2;
    if (bot.status === 'gliding') {
      if (bot.mate && bot.buddy) {
        const spot = mateSpot(bot, 7);
        bot.target.set(spot.x, 0, spot.z);
      }
      const dx = bot.target.x - bot.pos.x, dz = bot.target.z - bot.pos.z;
      const distance = Math.hypot(dx, dz) || 1;
      const step = Math.min(distance, dt * (bot.skydive ? 16 : bot.mate ? 10.5 : 8));
      bot.pos.x += (dx / distance) * step;
      bot.pos.z += (dz / distance) * step;
      bot.pos.y -= dt * (bot.skydive ? 26 : GLIDER_FALL_SPEED + 0.5); // (bots glide down a touch faster than players, as before)
      if (bot.skydive && bot.pos.y - groundAt(bot.pos.x, bot.pos.z, bot.pos.y) < bot.deployAt) { bot.skydive = false; bot.glider.visible = true; }
      if (distance > 0.6) bot.facing = Math.atan2(dx, dz);
      bot.glider.position.set(bot.pos.x, bot.pos.y + GLIDER_Y, bot.pos.z);
      bot.glider.rotation.y = bot.facing + Math.PI;
      if (bot.pos.y <= groundAt(bot.pos.x, bot.pos.z, bot.pos.y) + 0.15) landBot(bot);
    } else {
      const outside = outsideStorm(bot.pos.x, bot.pos.z);
      if (outside) {
        bot.health -= storm.damage * dt;
        if (bot.health <= 0) { killBot(bot); continue; }
      }
      bot.scan -= dt;
      if (bot.scan <= 0) {
        bot.scan = 0.3;
        const found = findEnemy(bot);
        // a short reaction time when a new target shows up
        if (found && found !== bot.enemy) bot.cooldown = Math.max(bot.cooldown, rand(0.25, 0.5) / bot.skill);
        bot.enemy = found;
      }
      enemy = bot.enemy;
      if (enemy && (enemy === player ? !(player.alive && match.state === 'ground') : enemy.status !== 'alive')) enemy = bot.enemy = null;
      if (enemy) {
        enemyDistance = Math.hypot(enemy.pos.x - bot.pos.x, enemy.pos.z - bot.pos.z);
        bot.lastSeen = match.time;
        bot.noise = null;
      }
      const hp = bot.health + (bot.shield || 0);
      // with only a pickaxe, an armed enemy far away isn't worth charging: keep looting instead
      const human = enemy === player || !!(enemy && enemy.remoteId);
      const threat = enemy && !(bot.stats.melee && (enemyDistance > 16 || (!human && enemyDistance > 6)));

      const outsideNext = !inCircle(bot.pos.x, bot.pos.z, storm.nextCenter.x, storm.nextCenter.y, storm.nextRadius * 0.92);
      fleeing = outside || (outsideNext && storm.stage !== 'final' && (storm.stage === 'shrink' || (storm.remaining < 22 && bot.smart > 0.35)));
      if (fleeing && bot.zoneIndex !== storm.index) {
        const ang = Math.random() * TAU, rad = Math.sqrt(Math.random()) * storm.nextRadius * 0.6;
        bot.wander.set(storm.nextCenter.x + Math.cos(ang) * rad, 0, storm.nextCenter.y + Math.sin(ang) * rad);
        bot.zoneIndex = storm.index;
      }
      const buddy = bot.mate ? bot.buddy : null;
      const toLeader = buddy ? Math.hypot(buddy.pos.x - bot.pos.x, buddy.pos.z - bot.pos.z) : Infinity;
      const leading = !!buddy;
      if (bot.assist && (match.time > bot.assist.until || !leading)) bot.assist = null;

      // heals and shields: finish, get interrupted, or start one once it's quiet
      if (bot.using && !bot.frozen) {
        if (outside || (enemy && enemyDistance < 16) || (leading && toLeader > 32)) cancelBotUse(bot);
        else if (match.time >= bot.using.end) finishBotUse(bot);
      }
      if (!bot.using && !outside && match.time - bot.lastSeen > 1.3 && !(leading && toLeader > 22)) {
        const item = botPickHeal(bot);
        if (item) startBotUse(bot, item);
      }
      // top the magazine up when nobody's around
      if (!enemy && !bot.reloadUntil && bot.magLeft < bot.stats.mag) bot.reloadUntil = match.time + bot.stats.reload;
      if (bot.reloadUntil && match.time >= bot.reloadUntil) { bot.reloadUntil = 0; bot.magLeft = bot.stats.mag; }
      // looting: now and then pick a chest nearby (teammates only open chests close to you)
      {
        if (bot.lootChest && (bot.lootChest.opened || match.time - bot.lootSince > 25)) {
          if (!bot.lootChest.opened) bot.banned.set(bot.lootChest.index, match.time + 45);
          bot.lootChest = null;
        }
        bot.lootScan -= dt;
        if (bot.lootScan <= 0) {
          bot.lootScan = leading && bot.stats.melee ? rand(0.5, 1) : rand(1.5, 3);
          if (!bot.lootChest && !threat && botWantsLoot(bot)) {
            const unarmed = bot.stats.melee; // only a pickaxe: worth going a bit further for a gun
            const chest = leading ? nearestBotChest(bot, unarmed ? 75 : 48, buddy.pos, unarmed ? 62 : 40)
              : nearestBotChest(bot, bot.stats.melee ? 130 : hp < 100 && !botHealCount(bot) ? 110 : 75);
            if (chest) { bot.lootChest = chest; bot.lootSince = match.time; }
          }
        }
      }

      let dirX = 0, dirZ = 0;
      const steer = (tx, tz, ty = null) => {
        const wp = routeTo(bot, tx, tz, ty);
        dirX = wp.x - bot.pos.x;
        dirZ = wp.z - bot.pos.z;
      };
      const fight = () => {
        if (!enemy || enemyDistance > bot.stats.range) return;
        engaged = true;
        bot.facing = Math.atan2(enemy.pos.x - bot.pos.x, enemy.pos.z - bot.pos.z);
        botTrigger(bot, enemy, enemyDistance, dt);
      };
      const tryJump = (chance) => {
        bot.jumpT -= dt;
        if (bot.jumpT > 0) return;
        bot.jumpT = rand(0.6, 1.8);
        if (bot.grounded && !bot.frozen && Math.random() < chance && !houseAt(bot.pos.x, bot.pos.z, bot.pos.y + 0.5)) { bot.vy = 8.6; bot.grounded = false; }
      };
      let strafing = false;
      if (bot.rush && !botRushStep(bot, enemy, dt)) bot.rushDir = null;
      if (bot.rush) {
        // ramp rush (see botRushStep): straight on up its ramps, then across; at the top, stand and fight
        if (bot.rushDir) {
          dirX = bot.rushDir[0]; dirZ = bot.rushDir[1];
          speed = bot.rush.phase === 'bridge' ? 7 : bot.rush.phase === 'back' ? 8 : 8.6;
          if (bot.rush.phase === 'back' && enemy) { engaged = true; bot.facing = Math.atan2(enemy.pos.x - bot.pos.x, enemy.pos.z - bot.pos.z); }
          else bot.facing = Math.atan2(DIRS[bot.rush.dir][0], DIRS[bot.rush.dir][1]);
        } else {
          speed = 0;
          fight();
        }
      } else if (bot.detour > 0) {
        bot.detour -= dt;
        dirX = bot.detourTarget.x - bot.pos.x; dirZ = bot.detourTarget.z - bot.pos.z;
        speed = 6.5;
        fight();
      } else if (leading && !(threat && enemyDistance < 34 && toLeader < 45)) {
        // teammate: play alongside its squad member — run to help whoever in the squad is under fire,
        // loot chests around, catch up when left behind, fight what comes close
        const assist = bot.assist && !threat && Math.hypot(bot.assist.x - buddy.pos.x, bot.assist.z - buddy.pos.z) < 75 ? bot.assist : null;
        const chest = bot.lootChest && !threat && toLeader < (bot.stats.melee ? 66 : 42) ? bot.lootChest.position : null;
        if (toLeader > (bot.stats.melee ? 75 : 55)) {
          const spot = mateSpot(bot);
          steer(spot.x, spot.z);
          speed = 12.5;
        } else if (assist) {
          steer(assist.x, assist.z);
          speed = 10;
          tryJump(0.25);
          if (Math.hypot(assist.x - bot.pos.x, assist.z - bot.pos.z) < 6) bot.assist = null;
        } else if (chest && Math.hypot(chest.x - bot.pos.x, chest.z - bot.pos.z) < 2.9 && Math.abs(chest.y - bot.pos.y) < 2.5) {
          botOpenChest(bot, bot.lootChest);
        } else if (chest) {
          steer(chest.x, chest.z, chest.y);
          speed = 8.5;
        } else if (toLeader > 8) {
          const spot = mateSpot(bot);
          steer(spot.x, spot.z);
          speed = toLeader > 22 ? 12.5 : toLeader > 12 ? 11.5 : 7;
        } else if (!enemy && !bot.using) {
          bot.facing = buddy.yaw + Math.PI;
        }
        fight();
      } else if (bot.using) {
        speed = 0; // healing up: stand still with the item in hand
      } else if (fleeing && !(enemy && enemyDistance < 14)) {
        steer(bot.wander.x, bot.wander.z);
        speed = 8;
        fight(); // shoots on the run
      } else if (enemy && hp < 45 && enemyDistance > 7 && (botHealCount(bot) > 0 || bot.smart > 0.4)) {
        // hurt: break off and run for cover, then heal
        if (!bot.retreat || match.time > bot.retreat.until) planRetreat(bot, enemy);
        steer(bot.retreat.x, bot.retreat.z);
        speed = 9;
        tryJump(0.3);
      } else if (threat) {
        engaged = true;
        const toX = enemy.pos.x - bot.pos.x, toZ = enemy.pos.z - bot.pos.z;
        const len = Math.hypot(toX, toZ) || 1;
        bot.facing = Math.atan2(toX, toZ);
        const st = bot.stats;
        const near = st.shotgun ? 3.5 : st.range * 0.22, far = st.shotgun ? 8 : st.range * 0.55;
        bot.strafeT -= dt;
        if (bot.strafeT <= 0) { bot.strafeT = rand(0.3, 1.0); bot.strafeDir = Math.random() < 0.5 ? -1 : 1; }
        const perched = bot.pos.y - terrainY(bot.pos.x, bot.pos.z) > 4 && !houseAt(bot.pos.x, bot.pos.z, bot.pos.y + 0.5);
        if (botMayRush(bot, enemy, enemyDistance)) {
          speed = 0; // (from the next frame on: the rush)
        } else if (st.melee) {
          // pickaxe: run straight at them and swing
          steer(enemy.pos.x, enemy.pos.z, enemy.pos.y);
          speed = enemyDistance > 2.2 ? 9 : 0;
        } else if (perched && enemyDistance < st.range * 0.92) {
          speed = 0; // up on builds or a roof: stay put and shoot (strafing would walk it off the edge)
        } else if (enemyDistance > st.range * 0.92) {
          steer(enemy.pos.x, enemy.pos.z, enemy.pos.y);
          speed = 8.4;
        } else {
          // keep moving sideways (switching direction at random) while closing in or backing off to a good range
          const push = enemyDistance > far ? 0.85 : enemyDistance < near ? -0.7 : 0.1;
          dirX = (-toZ / len) * bot.strafeDir + (toX / len) * push;
          dirZ = (toX / len) * bot.strafeDir + (toZ / len) * push;
          speed = st.shotgun ? 7.8 : 6.6;
          strafing = true;
        }
        if (!perched) tryJump(0.6);
        botTrigger(bot, enemy, enemyDistance, dt);
      } else if (bot.retreat && match.time < bot.retreat.until) {
        steer(bot.retreat.x, bot.retreat.z);
        speed = 9;
        if (Math.hypot(bot.retreat.x - bot.pos.x, bot.retreat.z - bot.pos.z) < 2.5) bot.retreat.until = 0;
      } else if (bot.lootChest && (bot.stats.tier === 0 || hp < 100 || !botHealCount(bot) || !bot.noise || match.time > bot.noise.until)) {
        const c = bot.lootChest.position;
        const d = Math.hypot(c.x - bot.pos.x, c.z - bot.pos.z);
        if (d < 2.9 && Math.abs(c.y - bot.pos.y) < 2.5) { botOpenChest(bot, bot.lootChest); speed = 0; }
        else { steer(c.x, c.z, c.y); speed = d > 18 ? 8.2 : 6.5; }
      } else if (bot.noise && match.time < bot.noise.until) {
        // heard shooting: go and see
        steer(bot.noise.x, bot.noise.z);
        speed = 8.2;
        if (Math.hypot(bot.noise.x - bot.pos.x, bot.noise.z - bot.pos.z) < 4) bot.noise = null;
      } else {
        bot.noise = null;
        if (Math.hypot(bot.wander.x - bot.pos.x, bot.wander.z - bot.pos.z) < 4) chooseBotWander(bot);
        steer(bot.wander.x, bot.wander.z);
        speed = bot.smart > 0.5 ? 7 : 6.2;
      }
      if (bot.frozen || speed <= 0) { dirX = 0; dirZ = 0; }
      const len = Math.hypot(dirX, dirZ);
      const startX = bot.pos.x, startZ = bot.pos.z;
      if (len > 0.01) {
        moving = true;
        bot.pos.x += (dirX / len) * speed * dt;
        bot.pos.z += (dirZ / len) * speed * dt;
        if (!engaged) bot.facing = Math.atan2(dirX, dirZ);
      }
      resolveCollisions(bot.pos, 0.7);
      clampToIsland(bot.pos, 4);
      // blocked by a wall / tree for a while → walk somewhere else for a bit
      const progressed = Math.hypot(bot.pos.x - startX, bot.pos.z - startZ);
      if (len > 0.01 && progressed < speed * dt * 0.35) bot.stuck += dt;
      else bot.stuck = Math.max(0, bot.stuck - dt * 0.5);
      let blocker = bot.stuck > 0.3 && builds.size && len > 0.01 && match.time - (bot.buildHitAt || 0) > 0.55 ? buildAhead(bot, dirX / len, dirZ / len) : null;
      if (blocker && bot.rush && blocker.piece.type === 'ramp' && blocker.piece.owner === `bot:${bot.team}`) blocker = null; // (its own way up)
      if (blocker) {
        // a build in the way: pickaxe it down
        bot.buildHitAt = match.time;
        bot.swingStart = match.time;
        hitPiece(blocker.piece, PICKAXE_PIECE_DAMAGE, blocker.point);
        bot.stuck = 0.3;
      } else if (bot.rush) {
        // (a rush deals with getting stuck itself)
      } else if (strafing && bot.stuck > 0.25) {
        // strafing into a wall: just go the other way
        bot.strafeDir *= -1;
        bot.strafeT = rand(0.5, 1);
        bot.stuck = 0;
      } else if (bot.stuck > 0.7) {
        // side-step around whatever blocks the way, then try again
        const l = Math.hypot(dirX, dirZ) || 1, side = Math.random() < 0.5 ? -1 : 1;
        bot.detourTarget.set(bot.pos.x + (-dirZ / l) * side * 9 - (dirX / l) * 2.5, 0, bot.pos.z + (dirX / l) * side * 9 - (dirZ / l) * 2.5);
        bot.detour = 1.2;
        bot.stuck = 0;
        if (bot.grounded && !bot.frozen && Math.random() < 0.5) bot.vy = 8.6;
        if (++bot.detours > 3) {
          bot.detours = 0;
          if (fleeing) bot.zoneIndex = -1;
          else if (bot.lootChest) { bot.banned.set(bot.lootChest.index, match.time + 45); bot.lootChest = null; }
          else if (bot.noise) bot.noise = null;
          else chooseBotWander(bot);
        }
      }
      // watchdog: no real progress for a while (and not fighting / healing) → start over somewhere else
      if (Math.hypot(bot.pos.x - bot.watchX, bot.pos.z - bot.watchZ) > 3) {
        bot.watchX = bot.pos.x; bot.watchZ = bot.pos.z; bot.watchT = 0;
      } else if (!engaged && !bot.using && !(leading && toLeader < 12)) {
        bot.watchT += dt;
        if (bot.watchT > 6) {
          bot.watchT = 0;
          bot.entering = null;
          bot.visited = null;
          bot.zoneIndex = -1;
          if (bot.lootChest) { bot.banned.set(bot.lootChest.index, match.time + 45); bot.lootChest = null; }
          bot.noise = null;
          bot.retreat = null;
          chooseBotWander(bot, bot.pos.x, bot.pos.z, 26);
          const a = Math.random() * TAU;
          bot.detourTarget.set(bot.pos.x + Math.cos(a) * 12, 0, bot.pos.z + Math.sin(a) * 12);
          bot.detour = 2;
        }
      }
      // gravity (and combat jumps)
      const ground = groundAt(bot.pos.x, bot.pos.z, bot.pos.y);
      if (bot.vy > 0 || bot.pos.y > ground + 0.05) {
        bot.vy -= 24 * dt;
        bot.pos.y += bot.vy * dt;
        if (bot.pos.y <= ground) { bot.pos.y = ground; bot.vy = 0; }
      } else {
        bot.pos.y = ground;
        bot.vy = 0;
      }
      const wasGrounded = bot.grounded;
      bot.grounded = bot.pos.y <= ground + 0.05 && bot.vy <= 0;
      bot.airborne = bot.pos.y > ground + 0.4;
      // fall damage: measured from the highest point of the fall
      if (!bot.grounded) bot.fallPeak = Math.max(bot.fallPeak ?? bot.pos.y, bot.pos.y);
      else {
        const hurt = !wasGrounded ? fallDamage((bot.fallPeak ?? bot.pos.y) - bot.pos.y) : 0;
        bot.fallPeak = bot.pos.y;
        if (hurt && !isClient()) {
          bot.lastFall = { at: match.time, amount: hurt };
          if (damageBot(bot, hurt, false, null, true)) continue;
        }
      }
    }
    bot.aiming = engaged;
    bot.sprinting = moving && !engaged && speed >= 7.8;
    mesh.position.copy(bot.pos);
    const d2 = mesh.position.distanceToSquared(camera.position);
    const near = d2 < 250 * 250;
    if (mesh.visible !== near) setCharacterVisible(mesh, near);
    setCharacterShadow(mesh, d2 < 70 * 70);
    // with 50 players: characters far away are animated less often (every third frame)
    bot.animDt = (bot.animDt || 0) + dt;
    if (near && (d2 < 90 * 90 || (botFrame + bot.id) % 3 === 0)) {
      const adt = Math.min(bot.animDt, 0.12);
      bot.animDt = 0;
      animateCharacter(mesh, adt, {
        ground: d2 < 45 * 45 ? groundAt : null, facing: bot.facing, pitch: 0, aim: engaged ? 1 : 0, sprint: bot.sprinting, gliding: bot.status === 'gliding', skydive: bot.status === 'gliding' && !!bot.skydive, airborne: bot.airborne,
        firing: mesh.userData.anim.recoil > 0.3, weapon: bot.held,
        reload: bot.reloadUntil ? clamp(1 - (bot.reloadUntil - match.time) / bot.stats.reload, 0, 1) : -1,
        use: bot.using ? (match.time - bot.using.start) / (bot.using.end - bot.using.start) : -1,
        swing: match.time - (bot.swingStart ?? -9) < 0.5 ? (match.time - bot.swingStart) / 0.5 : -1,
      });
      placeBlob(mesh, bot.pos.x, bot.pos.z, bot.pos.y);
    }
  }
}

export { updateBots };
