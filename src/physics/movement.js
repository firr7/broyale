import { COLL_CELL, collGrid, cellKey } from './colliders.js';
import { buildCols, buildsNear, resolveRamps } from '../building/structures.js';

function resolveCollisions(pos, radius, height = 3.4) {
  const list = collGrid.get(cellKey(Math.floor(pos.x / COLL_CELL), Math.floor(pos.z / COLL_CELL)));
  let hit = buildCols.size && buildsNear(pos.x, pos.z) ? resolveRamps(pos, radius, height) : false;
  if (!list) return hit;
  for (let pass = 0; pass < 2; pass++) {
    for (const c of list) {
      if (c.dead || pos.y >= c.y1 - (c.step || 0.25) || pos.y + height <= c.y0) continue;
      const dx = pos.x - c.x, dz = pos.z - c.z;
      if (c.type === 'circle') {
        const rr = c.r + radius, d2 = dx * dx + dz * dz;
        if (d2 >= rr * rr) continue;
        const d = Math.sqrt(d2) || 1e-4;
        pos.x += (dx / d) * (rr - d);
        pos.z += (dz / d) * (rr - d);
        hit = true;
        continue;
      }
      const lx = dx * c.c - dz * c.s, lz = dx * c.s + dz * c.c;
      const ex = lx - Math.max(-c.hx, Math.min(c.hx, lx)), ez = lz - Math.max(-c.hz, Math.min(c.hz, lz));
      const d2 = ex * ex + ez * ez;
      if (d2 >= radius * radius) continue;
      let px, pz;
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2), k = (radius - d) / d;
        px = ex * k; pz = ez * k;
      } else {
        const ox = c.hx - Math.abs(lx), oz = c.hz - Math.abs(lz);
        if (ox < oz) { px = (ox + radius) * (lx < 0 ? -1 : 1); pz = 0; } else { px = 0; pz = (oz + radius) * (lz < 0 ? -1 : 1); }
      }
      pos.x += px * c.c + pz * c.s;
      pos.z += -px * c.s + pz * c.c;
      hit = true;
    }
  }
  return hit;
}

export { resolveCollisions };
