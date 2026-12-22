import { PICK_PERIOD } from './pickaxe.js';
/* =====================================================================
   Weapons
   ===================================================================== */
const WEAPONS = {
  PICKAXE: { model: 'pickaxe', melee: true, damage: 20, rate: PICK_PERIOD, mag: 0, auto: true, pellets: 1, spread: 0, range: 4.8, reload: 0, glyph: '⛏', rarity: 'common' },
  SIDEARM: { model: 'pistol', ammo: 'light', rarity: 'common', damage: 24, rate: 0.3, mag: 12, auto: false, pellets: 1, spread: 0.012, range: 110, reload: 1.1, glyph: '⌁' },
  'RANGER AR': { model: 'rifle', ammo: 'medium', rarity: 'uncommon', damage: 21, rate: 0.18, mag: 30, auto: true, pellets: 1, spread: 0.02, range: 140, reload: 1.8, glyph: '╦' },
  'BURST RIFLE': { model: 'burst', ammo: 'medium', rarity: 'epic', damage: 17, rate: 0.13, mag: 30, auto: true, pellets: 1, spread: 0.028, range: 140, reload: 1.9, glyph: '╪' },
  'PUMP SHOTGUN': { model: 'shotgun', ammo: 'shells', rarity: 'rare', damage: 10, rate: 0.85, mag: 8, auto: false, pellets: 7, spread: 0.042, range: 55, reload: 2.4, glyph: '≡' },
  // consumables: they sit in the normal slots, stack, and are used with the fire button
  BANDAGES: { model: 'bandage', consumable: true, kind: 'health', amount: 15, cap: 75, use: 2.2, stack: 10, rarity: 'common', glyph: '✚', label: 'BANDAGING' },
  MEDKIT: { model: 'medkit', consumable: true, kind: 'health', amount: 100, cap: 100, use: 5, stack: 3, rarity: 'uncommon', glyph: '✙', label: 'HEALING' },
  'SMALL SHIELD': { model: 'minishield', consumable: true, kind: 'shield', amount: 25, cap: 50, use: 1.6, stack: 6, rarity: 'uncommon', glyph: '◈', label: 'DRINKING' },
  'SHIELD POTION': { model: 'shieldpot', consumable: true, kind: 'shield', amount: 50, cap: 100, use: 4.5, stack: 3, rarity: 'rare', glyph: '⬢', label: 'DRINKING' },
};
for (const info of Object.values(WEAPONS)) if (info.consumable) Object.assign(info, { rate: 0.3, mag: 0, auto: false, pellets: 0, spread: 0, range: 0, reload: 0 });
const WEAPON_NAMES = Object.keys(WEAPONS);
const CONSUMABLES = WEAPON_NAMES.filter((name) => WEAPONS[name].consumable);
const AMMO_NAMES = { light: 'LIGHT', medium: 'MEDIUM', shells: 'SHELLS' };

const RARITY_ACCENT = { common: '#9aa39a', uncommon: '#5fae4a', rare: '#3f8fd8', epic: '#a45ce0' };

const AMMO_AMOUNT = { light: 24, medium: 30, shells: 8 };

const RARITY_COLORS = { common: '#cfd6c8', uncommon: '#7ee06a', rare: '#5fb4ff', epic: '#c780ff', legendary: '#ffac35' };

export { RARITY_COLORS, AMMO_AMOUNT, WEAPONS, WEAPON_NAMES, CONSUMABLES, AMMO_NAMES, RARITY_ACCENT };
