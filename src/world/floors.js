import { terrainY } from './terrain.js';
import { housesNear, WALL_T, ROOF_OV, STOREY, STAIR_RUN, BULKHEAD_H } from './buildings.js';

/** Height of the floor, stairs or roof under (lx, lz) of a multi-storey building, for something at height fromY. */
function blockGround(house, lx, lz, fromY) {
  const S = house.storeys, top = fromY + 0.7, base = house.floorY;
  let best = -Infinity;
  const inLane = (j) => lx >= S.x0 && lx <= S.x1 && Math.abs(lz - (j % 2 ? S.zB : S.zA)) <= S.band / 2;
  const levels = S.access ? S.n : S.n - 1; // the flat roof is walkable too
  for (let k = 0; k <= levels; k++) {
    if (k > 0 && k - 1 < S.flights && inLane(k - 1)) continue; // the opening above the flight below
    if (k > 0 && S.slabPieces[k].broken) continue; // knocked out with a pickaxe
    const y = base + k * STOREY;
    if (y <= top && y > best) best = y;
  }
  for (let j = 0; j < S.flights; j++) {
    if (S.flightPieces[j].broken) continue;
    // (a body brushing the side of the steps counts as on them)
    if (lx < S.x0 || lx > S.x1 || Math.abs(lz - (j % 2 ? S.zB : S.zA)) > S.band / 2 + 0.6) continue;
    const frac = j % 2 ? (S.x1 - lx) / STAIR_RUN : (lx - S.x0) / STAIR_RUN;
    const y = base + j * STOREY + Math.min(STOREY, frac * STOREY + 0.2);
    // (the first steps can be stepped onto from a bit lower: walking into them from the side lifts you up
    // instead of leaving your legs inside them)
    if (y <= top + 0.45 && y > best) best = y;
  }
  if (S.access && inLane(S.flights - 1) && !S.bulkPiece.broken) {
    const y = base + S.n * STOREY + BULKHEAD_H + 0.4; // on top of the stair housing
    if (y <= top && y > best) best = y;
  }
  return best > -Infinity ? best : base;
}

/** The multi-storey building (inside, on its stairs or on its roof) at this point, or null. */
function blockAt(x, z, y) {
  for (const house of housesNear(x, z)) {
    if (!house.storeys) continue;
    const dx = x - house.x, dz = z - house.z;
    if (dx * dx + dz * dz > house.reach2) continue;
    const lx = dx * house.cos - dz * house.sin, lz = dx * house.sin + dz * house.cos;
    if (Math.abs(lx) < house.w / 2 + 0.2 && Math.abs(lz) < house.d / 2 + 0.2 && y > house.floorY - 1 && y < house.floorY + house.h + BULKHEAD_H + 2) return house;
  }
  return null;
}

function mapGround(x, z, fromY = Infinity) {
  let y = terrainY(x, z);
  for (const house of housesNear(x, z)) {
    const dx = x - house.x, dz = z - house.z;
    if (dx * dx + dz * dz > house.reach2) continue;
    const lx = dx * house.cos - dz * house.sin, lz = dx * house.sin + dz * house.cos;
    const ax = Math.abs(lx), az = Math.abs(lz);
    const roofBase = house.floorY + house.h + 0.35;
    if (house.rise && !house.roofPiece.broken && fromY >= roofBase - 2 && ax <= house.w / 2 + ROOF_OV && az <= house.run) {
      y = Math.max(y, roofBase + house.rise * (1 - az / (house.d / 2)) + 0.45);
      continue;
    }
    if (ax <= house.w / 2 + 0.5 && az <= house.d / 2 + 0.5) y = Math.max(y, house.storeys ? blockGround(house, lx, lz, fromY) : house.floorY);
    else if (ax <= house.porchHalf && lz > 0 && lz <= house.d / 2 + WALL_T / 2 + 2.8) y = Math.max(y, house.floorY);
    else if (ax <= house.porchHalf - 0.5 && lz > 0 && lz <= house.d / 2 + WALL_T / 2 + 4.1) y = Math.max(y, house.floorY - 0.3);
  }

  return y;
}

/** The house whose interior contains this point (below the ceiling), or null. */
function houseAt(x, z, y) {
  for (const house of housesNear(x, z)) {
    const dx = x - house.x, dz = z - house.z;
    if (dx * dx + dz * dz > house.reach2) continue;
    const lx = dx * house.cos - dz * house.sin, lz = dx * house.sin + dz * house.cos;
    if (Math.abs(lx) < house.w / 2 - 0.2 && Math.abs(lz) < house.d / 2 - 0.2 && y < house.floorY + house.h - 0.5) return house;
  }
  return null;
}

const navPoint = { x: 0, z: 0 };
const houseLocal = (house, lx, lz) => {
  navPoint.x = house.x + lx * house.cos + lz * house.sin;
  navPoint.z = house.z - lx * house.sin + lz * house.cos;
  return navPoint;
};

export { blockAt, mapGround, houseAt, navPoint, houseLocal };
