// initial mesh equipment before the match resets everyone to pickaxes. Bot handling: range, damage per hit, shots per burst,
// time between shots in a burst, rest between bursts, magazine and reload time
const botWeaponPool = ['SIDEARM', 'SIDEARM', 'RANGER AR', 'PUMP SHOTGUN', 'SIDEARM', 'RANGER AR'];
const botWeaponStats = {
  PICKAXE: { range: 3.2, damage: 20, burst: 1, gap: 0, rest: [0.6, 0.8], mag: Infinity, reload: 0, tier: -1, melee: true },
  SIDEARM: { range: 36, damage: 9, burst: 3, gap: 0.17, rest: [0.45, 0.85], mag: 12, reload: 1.2, tier: 0 },
  'RANGER AR': { range: 58, damage: 7.5, burst: 5, gap: 0.12, rest: [0.5, 1.0], mag: 30, reload: 1.8, tier: 1 },
  'PUMP SHOTGUN': { range: 19, damage: 36, burst: 1, gap: 0, rest: [0.85, 1.15], mag: 8, reload: 2.4, tier: 1, shotgun: true },
  'BURST RIFLE': { range: 58, damage: 8, burst: 3, gap: 0.08, rest: [0.4, 0.75], mag: 30, reload: 1.9, tier: 2 },
};
const BOT_VS_BOT = 0.28; // bots hurt each other a bit less than they hurt you, so the island doesn't empty in minutes

export { botWeaponPool, botWeaponStats, BOT_VS_BOT };
