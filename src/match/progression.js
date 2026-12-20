export const MAX_LEVEL = 100;
export const XP_PER_LEVEL = 1000;
const cap = (MAX_LEVEL - 1) * XP_PER_LEVEL;

export function progress(value) {
  const total = Number.isSafeInteger(value) ? Math.min(cap, Math.max(0, value)) : 0;
  return { total, level: 1 + Math.floor(total / XP_PER_LEVEL), xp: total % XP_PER_LEVEL };
}

export function awardMatch(total, { eliminations, won }) {
  const before = progress(total);
  const reward = 100 + 100 * eliminations + (won ? 500 : 0);
  const after = progress(before.total + reward);
  return { ...after, gained: after.total - before.total, leveled: after.level > before.level };
}
