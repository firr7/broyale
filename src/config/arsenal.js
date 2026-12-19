import { WEAPONS } from './items.js';

// Keep the existing weapon IDs. A tier belongs to an individual drop or slot.
export const TIERS = ['common', 'uncommon', 'rare', 'epic', 'legendary'];
const odds = { floor: [50, 30, 14, 5, 1], chest: [12, 35, 32, 16, 5] };
export function rollTier(floor, roll = Math.random()) {
  let remaining = roll * 100;
  const weights = floor ? odds.floor : odds.chest;
  for (let i = 0; i < weights.length; ++i) {
    remaining -= weights[i];
    if (remaining < 0) return TIERS[i];
  }
  return TIERS.at(-1);
}

// Angles in radians. A slower return lets sustained fire climb between shots.
const kicks = {
  pistol: { up: 0.026, side: 0.004, recovery: 10, pose: 0.95 },
  rifle: { up: 0.017, side: 0.004, recovery: 5, pose: 0.75 },
  burst: { up: 0.013, side: 0.007, recovery: 4, pose: 0.62 },
  shotgun: { up: 0.066, side: 0.006, recovery: 6, pose: 1.5 },
};
const variants = new Map();
for (const [name, gun] of Object.entries(WEAPONS)) {
  if (!gun.ammo) continue;
  const levels = new Map();
  TIERS.forEach((rarity, rank) => {
    // The middle tier keeps the original balance.
    const delta = rank - 2;
    levels.set(rarity, {
      ...gun, rarity, rank, kick: kicks[gun.model],
      damage: +(gun.damage * (1 + delta * 0.05)).toFixed(1),
      spread: gun.spread * (1 - delta * 0.04),
      reload: +(gun.reload * (1 - delta * 0.04)).toFixed(2),
    });
  });
  variants.set(name, levels);
}
export function itemStats(name, rarity = WEAPONS[name]?.rarity) {
  return variants.get(name)?.get(rarity) ?? WEAPONS[name];
}
export const slotStats = item => itemStats(item.name, item.rarity);
