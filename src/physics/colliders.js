import { generation } from '../world/pieces.js';

/* =====================================================================
   Colliders (walls, furniture, trees, rocks) on a coarse grid
   ===================================================================== */
const COLL_CELL = 12;
const collGrid = new Map();
const cellKey = (ix, iz) => (ix + 512) * 1024 + (iz + 512);
function addCollider(c) {
  if (generation.pieceNow) { generation.pieceNow.colliders.push(c); c.piece = generation.pieceNow; } // (goes when the piece breaks)
  const reach = (c.type === 'circle' ? c.r : Math.hypot(c.hx, c.hz)) + 2;
  for (let ix = Math.floor((c.x - reach) / COLL_CELL); ix <= Math.floor((c.x + reach) / COLL_CELL); ix++) {
    for (let iz = Math.floor((c.z - reach) / COLL_CELL); iz <= Math.floor((c.z + reach) / COLL_CELL); iz++) {
      const key = cellKey(ix, iz);
      if (!collGrid.has(key)) collGrid.set(key, []);
      collGrid.get(key).push(c);
    }
  }
  return c;
}
const addCircleCollider = (x, z, r, y0 = -1e9, y1 = 1e9) => addCollider({ type: 'circle', x, z, r, y0, y1 });
const addBoxCollider = (x, z, angle, hx, hz, y0, y1) => addCollider({ type: 'box', x, z, c: Math.cos(angle), s: Math.sin(angle), hx, hz, y0, y1 });

/** Push `pos` (feet position) out of any solid it overlaps. Returns true on contact. */

function removeCollider(c) {
  c.dead = true;
  const reach = (c.type === 'circle' ? c.r : Math.hypot(c.hx, c.hz)) + 2;
  for (let ix = Math.floor((c.x - reach) / COLL_CELL); ix <= Math.floor((c.x + reach) / COLL_CELL); ix++) {
    for (let iz = Math.floor((c.z - reach) / COLL_CELL); iz <= Math.floor((c.z + reach) / COLL_CELL); iz++) {
      const list = collGrid.get(cellKey(ix, iz));
      const at = list ? list.indexOf(c) : -1;
      if (at >= 0) list.splice(at, 1);
    }
  }
}

export { COLL_CELL, collGrid, cellKey, addCircleCollider, addBoxCollider, removeCollider };
