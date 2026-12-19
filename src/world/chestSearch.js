/** Preserve the original spawn order on ties, including stacked floors.
 * The outer distance limit is exclusive. Filters run only for contenders.
 */
export function findChest(grid, pos, radius, allowed) {
  let nearest = null, distance = radius;
  grid.forEachNearbyPoint(pos.x, pos.z, radius, (chest) => {
    if (chest.opened) return;
    const d = Math.hypot(pos.x - chest.position.x, pos.z - chest.position.z);
    if (d >= radius || d > distance || (d === distance && chest.index >= nearest.index)) return;
    if (!allowed(chest)) return;
    distance = d;
    nearest = chest;
  });
  return nearest;
}
