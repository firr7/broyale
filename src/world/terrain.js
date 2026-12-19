import { SpatialGrid } from '../core/spatialGrid.js';
import { THEMES, locations } from '../config/locations.js';
import * as THREE from 'three';

/* The island is not a circle: its coast is a sum of a few waves around the centre, which gives
   capes, bays and a long north-west arm. landEdge() is 0 at the centre and 1 on the shoreline. */
const islandRadius = 560; // average size
const coastRadius = (a) => islandRadius * (1 + 0.15 * Math.sin(2 * a + 0.9) + 0.10 * Math.sin(3 * a + 2.3) + 0.065 * Math.sin(5 * a + 0.2)
  + 0.04 * Math.sin(7 * a + 4.1) + 0.022 * Math.sin(11 * a + 1.7) + 0.012 * Math.sin(17 * a + 0.5));
const MAX_COAST = (() => { let m = 0; for (let i = 0; i < 720; i++) m = Math.max(m, coastRadius((i / 720) * Math.PI * 2)); return m; })();
/* A second, much smaller island far out at sea: the arena for Versus matches against friends. */
const ARENA_R = 175;
const arenaCoast = (a) => ARENA_R * (1 + 0.12 * Math.sin(2 * a + 1.3) + 0.08 * Math.sin(3 * a + 0.4) + 0.05 * Math.sin(5 * a + 2.2) + 0.025 * Math.sin(9 * a + 0.9));
const ISLANDS = {
  main: { id: 'main', x: 0, z: 0, coast: coastRadius, max: MAX_COAST, name: 'VERDANT REACH' },
  arena: { id: 'arena', x: 2600, z: 300, coast: arenaCoast, max: 0, name: 'SKIRMISH ISLE' },
};
ISLANDS.arena.max = (() => { let m = 0; for (let i = 0; i < 360; i++) m = Math.max(m, arenaCoast((i / 360) * Math.PI * 2)); return m; })();
/** The island a point belongs to (the two are far apart, so the closer centre wins). */
const islandAt = (x, z) => (Math.hypot(x - ISLANDS.arena.x, z - ISLANDS.arena.z) < 1100 ? ISLANDS.arena : ISLANDS.main);
/** 0 at the island's centre, 1 on its shoreline. */
const landEdge = (x, z) => {
  const isl = islandAt(x, z);
  const dx = x - isl.x, dz = z - isl.z;
  return Math.hypot(dx, dz) / isl.coast(Math.atan2(dz, dx));
};
const PLAY_EDGE = 0.91; // the beach ends here; beyond it the ground drops under the sea
/** Pull a point back onto its island (keeps `margin` metres from the end of the beach). */
function clampToIsland(pos, margin = 0) {
  const isl = islandAt(pos.x, pos.z);
  const dx = pos.x - isl.x, dz = pos.z - isl.z;
  const d = Math.hypot(dx, dz);
  if (d < 1) return false;
  const limit = isl.coast(Math.atan2(dz, dx)) * PLAY_EDGE - margin;
  if (d <= limit) return false;
  pos.x = isl.x + (dx * limit) / d;
  pos.z = isl.z + (dz * limit) / d;
  return true;
}
/* Lone cabins and shacks out in the wild, away from the named places (same layout for every player). */
const cabinSites = (() => {
  let seed = 90517;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const sites = [];
  for (let tries = 0; tries < 9000 && sites.length < 60; tries++) {
    const x = (rnd() * 2 - 1) * MAX_COAST, z = (rnd() * 2 - 1) * MAX_COAST;
    if (landEdge(x, z) > 0.78) continue;
    if (locations.some((p) => Math.hypot(x - p.x, z - p.z) < (p.theme === 'castle' ? 125 : (p.padInner || 46) + 34))) continue;
    if (sites.some((p) => Math.hypot(x - p.x, z - p.z) < 60)) continue;
    sites.push({ x: Math.round(x), z: Math.round(z), kind: rnd() < 0.35 ? 'shack' : 'cabin' });
  }
  // a few lone cabins on the arena too
  const A = ISLANDS.arena, arenaPlaces = locations.filter((p) => p.island === 'arena');
  let found = 0;
  for (let tries = 0; tries < 3000 && found < 7; tries++) {
    const x = A.x + (rnd() * 2 - 1) * A.max, z = A.z + (rnd() * 2 - 1) * A.max;
    if (landEdge(x, z) > 0.74) continue;
    if (arenaPlaces.some((p) => Math.hypot(x - p.x, z - p.z) < 66)) continue;
    if (sites.some((p) => Math.hypot(x - p.x, z - p.z) < 46)) continue;
    sites.push({ x: Math.round(x), z: Math.round(z), kind: rnd() < 0.5 ? 'shack' : 'cabin' });
    found++;
  }
  return sites;
})();
const HILLS = [
  { x: -15, z: -25, h: 16, s: 3600 },
  { x: 168, z: 42, h: 9, s: 5880 },
  { x: -168, z: 56, h: 8, s: 5096 },
  { x: 84, z: -364, h: 7, s: 5880 },
  { x: -70, z: 322, h: 6, s: 6860 },
  { x: 448, z: -112, h: 7, s: 5096 },
  { x: -448, z: -154, h: 8, s: 5488 },
  { x: 280, z: 336, h: 6, s: 4704 },
  { x: -420, z: 322, h: 7, s: 5096 },
  { x: 430, z: -330, h: 7, s: 4000 },
  { x: 150, z: 470, h: 6, s: 4000 },
  { x: 2600, z: 300, h: 7, s: 1800 },
  { x: 2550, z: 390, h: 5, s: 1200 },
  { x: 2690, z: 190, h: 5, s: 1300 },
];
const rawLand = (x, z) => {
  let y = 1.2 + Math.sin(x * 0.03) * Math.cos(z * 0.026) * 1.4 + Math.sin(x * 0.071 + 1) * Math.sin(z * 0.06) * 0.7;
  for (const hill of HILLS) y += hill.h * Math.exp(-((x - hill.x) ** 2 + (z - hill.z) ** 2) / hill.s);
  return y;
};
const pads = [
  ...locations.map((p) => ({ x: p.x, z: p.z, square: !!p.squarePad, inner: p.padInner || 46, outer: (p.padInner || 46) + (p.squarePad ? 26 : 22), base: rawLand(p.x, p.z) })),
  ...cabinSites.map((p) => ({ x: p.x, z: p.z, inner: 17, outer: 30, base: rawLand(p.x, p.z) })),
];
/** Pads are round, except the castle's, which is square so its corner towers stand on level ground. */
const padDistance = (pad, x, z) => (pad.square ? Math.max(Math.abs(x - pad.x), Math.abs(z - pad.z)) : Math.hypot(x - pad.x, z - pad.z));
// Keep original pad order where two flattened areas overlap.
const padGrid = new SpatialGrid(64);
for (const pad of pads) padGrid.add(pad, pad.x, pad.z, pad.outer);

const terrainY = (x, z) => {
  let y = rawLand(x, z);
  for (const pad of padGrid.at(x, z)) {
    if (Math.abs(x - pad.x) >= pad.outer || Math.abs(z - pad.z) >= pad.outer) continue; // (exact: too far either way)
    const d = padDistance(pad, x, z);
    if (d < pad.outer) y += (pad.base - y) * (1 - THREE.MathUtils.smoothstep(d, pad.inner, pad.outer));
  }
  return y - THREE.MathUtils.smoothstep(landEdge(x, z), 0.82, 1) * 16;
};

export { coastRadius, MAX_COAST, ISLANDS, islandAt, landEdge, PLAY_EDGE, clampToIsland, THEMES, locations, cabinSites, pads, padDistance, terrainY };
