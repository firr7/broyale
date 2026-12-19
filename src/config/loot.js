import { rollTier } from './arsenal.js';
import { WEAPONS } from './items.js';

/* ---- what a chest holds (shared by players and bots) ---- */
const LOOT_WEAPONS = { chest: [['BURST RIFLE', 0.18], ['RANGER AR', 0.32], ['PUMP SHOTGUN', 0.25], ['SIDEARM', 0.25]], floor: [['SIDEARM', 0.4], ['RANGER AR', 0.3], ['PUMP SHOTGUN', 0.22], ['BURST RIFLE', 0.08]] };
const LOOT_ITEMS = [['SMALL SHIELD', 0.3, 2, 3], ['SHIELD POTION', 0.24, 1, 1], ['BANDAGES', 0.26, 3, 5], ['MEDKIT', 0.2, 1, 1]];
function rollConsumable() {
  let r = Math.random();
  for (const [name, chance, min, max] of LOOT_ITEMS) {
    if (r < chance) return { name, count: min + Math.floor(Math.random() * (max - min + 1)) };
    r -= chance;
  }
  return { name: 'BANDAGES', count: 3 };
}
function rollWeapon(floor = false) {
  let r = Math.random();
  for (const [name, chance] of LOOT_WEAPONS[floor ? 'floor' : 'chest']) {
    if (r < chance) return { name, rarity: rollTier(floor), ammo: WEAPONS[name].mag };
    r -= chance;
  }
  return { name: 'SIDEARM', rarity: rollTier(floor), ammo: WEAPONS.SIDEARM.mag };
}
/** A chest always has a weapon, usually a heal or shield too, plus ammo. */
function rollChest() {
  const items = [rollWeapon()];
  if (Math.random() < 0.85) items.push(rollConsumable());
  return items;
}

export { LOOT_WEAPONS, LOOT_ITEMS, rollConsumable, rollWeapon, rollChest };
