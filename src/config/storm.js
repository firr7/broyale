// quicker phases: a match lasts about 7 minutes (the storm alone ~6½)
const stormPhases = [
  { wait: 60, shrink: 65, radius: 400, damage: 1 },
  { wait: 42, shrink: 40, radius: 255, damage: 2 },
  { wait: 32, shrink: 30, radius: 148, damage: 3 },
  { wait: 25, shrink: 24, radius: 76, damage: 5 },
  { wait: 18, shrink: 18, radius: 30, damage: 8 },
  { wait: 14, shrink: 15, radius: 5, damage: 10 },
];
const arenaPhases = [
  { wait: 45, shrink: 35, radius: 120, damage: 1 },
  { wait: 35, shrink: 30, radius: 75, damage: 2 },
  { wait: 30, shrink: 25, radius: 42, damage: 4 },
  { wait: 25, shrink: 20, radius: 20, damage: 6 },
  { wait: 20, shrink: 18, radius: 8, damage: 8 },
  { wait: 15, shrink: 15, radius: 2, damage: 10 },
];

export { stormPhases, arenaPhases };
