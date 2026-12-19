import { AMMO_AMOUNT, WEAPONS } from '../config/items.js';
import { TIERS } from '../config/arsenal.js';

export function validStack(name, count) {
  return Number.isInteger(count) && count > 0 && count <= WEAPONS[name]?.stack;
}

// Canonical copies only. Never infer a shield count from a weapon's magazine.
export function cleanItem(item) {
  if (!item || typeof item !== 'object') return null;
  const { name, count, rarity, ammo, ammoType, amount } = item;
  if (ammoType !== undefined) {
    if (typeof ammoType !== 'string' || !Object.hasOwn(AMMO_AMOUNT, ammoType)
      || !Number.isInteger(amount) || amount <= 0 || amount > AMMO_AMOUNT[ammoType]) return null;
    return { ammoType, amount };
  }
  if (typeof name !== 'string' || !Object.hasOwn(WEAPONS, name)) return null;
  const info = WEAPONS[name];
  if (info.consumable) return validStack(name, count) ? { name, count } : null;
  if (!info.ammo || !Number.isInteger(ammo) || ammo < 0 || ammo > info.mag) return null;
  const tier = rarity ?? info.rarity;
  return TIERS.includes(tier) ? { name, ammo, rarity: tier } : null;
}

export function inReach(origin, at, radius, vertical = 3.5) {
  return !!origin && !!at && [at.x, at.y, at.z].every(Number.isFinite)
    && Math.abs(at.y - origin.y) <= vertical && Math.hypot(at.x - origin.x, at.z - origin.z) <= radius;
}
