import { itemStats, slotStats } from '../config/arsenal.js';
import { findChest } from '../world/chestSearch.js';
import { terrainY } from '../world/terrain.js';
import { stairsBroken } from '../building/destruction.js';
import { MATS_MAX } from '../config/building.js';
import { STOREY } from '../world/buildings.js';
import { blockAt } from '../world/floors.js';
import { chestGrid } from '../world/chests.js';
import { rand } from '../core/math.js';
import { AMMO_AMOUNT, WEAPONS, CONSUMABLES } from '../config/items.js';
import { playTone } from '../engine/audio.js';
import { outsideStorm } from '../match/storm.js';
import { botWeaponStats } from '../config/bots.js';
import { player } from '../match/player.js';
import { match } from '../match/session.js';
import { dropItem, markChestOpened } from '../gameplay/loot.js';
import { rollChest } from '../config/loot.js';
import { isOnlineHost } from '../network/session.js';
import { broadcast } from '../network/transport.js';

function setBotWeapon(bot, name, rarity) {
  bot.weapon = name;
  bot.held = name;
  const info = itemStats(name, rarity), base = botWeaponStats[name];
  bot.rarity = info.rarity;
  bot.stats = info.ammo ? {
    ...base, damage: base.damage * info.damage / WEAPONS[name].damage,
    reload: base.reload * info.reload / WEAPONS[name].reload,
  } : base;
  bot.magLeft = bot.stats.mag;
  bot.reloadUntil = 0;
  bot.burstLeft = 0;
}
const botHealCount = (bot) => CONSUMABLES.reduce((n, name) => n + bot.heals[name], 0);
/** The heal or shield worth using right now, if any. */
function botPickHeal(bot) {
  const h = bot.heals, shield = bot.shield || 0;
  if (bot.health < 55 && h.MEDKIT) return 'MEDKIT';
  if (bot.health < 70 && h.BANDAGES) return 'BANDAGES';
  if (shield < 50 && h['SMALL SHIELD']) return 'SMALL SHIELD';
  if (shield <= 60 && h['SHIELD POTION']) return 'SHIELD POTION';
  if (bot.health < 85 && h.MEDKIT) return 'MEDKIT';
  return null;
}
function startBotUse(bot, name) {
  bot.using = { name, start: match.time, end: match.time + WEAPONS[name].use * rand(1, 1.15) };
  bot.held = name;
  bot.burstLeft = 0;
}
function cancelBotUse(bot) {
  bot.using = null;
  bot.held = bot.weapon;
}
function finishBotUse(bot) {
  const info = WEAPONS[bot.using.name];
  if (info.kind === 'shield') bot.shield = Math.max(bot.shield || 0, Math.min(info.cap, (bot.shield || 0) + info.amount));
  else bot.health = Math.max(bot.health, Math.min(info.cap, bot.health + info.amount));
  bot.heals[bot.using.name] = Math.max(0, bot.heals[bot.using.name] - 1);
  cancelBotUse(bot);
  // patched up after running away: go back for whoever did it
  if (bot.revenge && !botPickHeal(bot) && match.time - bot.revenge.t < 40) {
    bot.noise = { x: bot.revenge.x, z: bot.revenge.z, until: match.time + 14 };
    bot.revenge = null;
  }
}

const botWantsLoot = (bot) => bot.stats.tier < 2 || botHealCount(bot) < 3 || bot.health + (bot.shield || 0) < 150;
function nearestBotChest(bot, maxDistance, near = null, nearMax = Infinity) {
  return findChest(chestGrid, bot.pos, maxDistance, (chest) => {
    if ((bot.banned.get(chest.index) || 0) > match.time) return false;
    const { x, z } = chest.position;
    if (near && Math.hypot(x - near.x, z - near.z) > nearMax) return false;
    return !outsideStorm(x, z) && !chestCutOff(chest);
  });
}
/** An upstairs chest whose stairs were knocked down (bots can't get there). */
function chestCutOff(chest) {
  if (!stairsBroken) return false;
  if (chest.block === undefined) chest.block = chest.position.y > terrainY(chest.position.x, chest.position.z) + 2 ? blockAt(chest.position.x, chest.position.z, chest.position.y + 0.5) : null;
  const b = chest.block;
  if (!b) return false;
  const level = Math.round((chest.position.y - b.floorY) / STOREY);
  for (let j = 0; j < Math.min(level, b.storeys.flights); j++) if (b.storeys.flightPieces[j].broken) return true;
  return false;
}
function botOpenChest(bot, chest) {
  markChestOpened(chest);
  if (isOnlineHost()) broadcast({ t: 'chestOpen', i: chest.index });
  for (const item of rollChest()) {
    const info = WEAPONS[item.name];
    if (info.consumable) {
      const keep = Math.min(info.stack - bot.heals[item.name], item.count);
      bot.heals[item.name] += keep;
      if (item.count > keep) dropItem({ name: item.name, count: item.count - keep }, chest.position, rand(1.6, 2.4), true);
    } else {
      const st = botWeaponStats[item.name];
      const better = slotStats(item).rank > itemStats(bot.weapon, bot.rarity).rank;
      if (st.tier > bot.stats.tier || (st.tier === bot.stats.tier && better)) {
        // upgrade: the old gun is left on the floor
        if (bot.weapon !== 'PICKAXE') dropItem({ name: bot.weapon, rarity: bot.rarity, ammo: WEAPONS[bot.weapon].mag }, chest.position, rand(1.6, 2.4), true);
        setBotWeapon(bot, item.name, item.rarity);
      } else dropItem(item, chest.position, rand(1.6, 2.4), true); // not wanted: stays on the floor for someone else
    }
  }
  bot.magLeft = bot.stats.mag;
  bot.mats = Math.min(MATS_MAX, (bot.mats || 0) + 30); // (materials too, for cover)
  bot.lootChest = null;
  const d = Math.hypot(player.pos.x - chest.position.x, player.pos.z - chest.position.z);
  if (d < 45 && match.state === 'ground') playTone(660, 0.1, 0.05 * (1 - d / 45), 'triangle');
}

/** Eliminated players drop their loot, like in Fortnite. */
function dropBotLoot(bot) {
  if (match.state === 'menu') return;
  if (bot.weapon && bot.weapon !== 'PICKAXE') {
    const info = WEAPONS[bot.weapon];
    dropItem({ name: bot.weapon, rarity: bot.rarity, ammo: info.mag }, bot.pos, 1.0);
    dropItem({ ammoType: info.ammo, amount: AMMO_AMOUNT[info.ammo] }, bot.pos, 1.3);
  }
  for (const name of CONSUMABLES) if (bot.heals[name] > 0) dropItem({ name, count: bot.heals[name] }, bot.pos, 1.5);
}

export { setBotWeapon, botHealCount, botPickHeal, startBotUse, cancelBotUse, finishBotUse, botWantsLoot, nearestBotChest, botOpenChest, dropBotLoot };
