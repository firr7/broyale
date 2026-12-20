import { districts } from '../config/districts.js';
import { locations, cabinSites } from './terrain.js';
import { random } from './random.js';
import { makeIsland } from './islands.js';
import { scatterNature } from './nature.js';
import { crossing, square } from './streets.js';
import { houses, makeBuilding, makeBlock, finalizeBuildings } from './buildings.js';
import { propKit, LANDMARKS } from './landmarks.js';
import { VILLAGE_LAYOUTS } from './layouts.js';
import { addLoot } from './chests.js';
import { TAU } from '../core/math.js';
import { stdMat } from '../graphics/materials.js';

function makeVillages() {
  // Pin the original Chromium layout. A random sort comparator consumed a
  // browser-dependent number of draws, shifting every subsequent district.
  const castleLots = [{ w: 24, d: 18 }, { w: 22, d: 17 }, { w: 18, d: 15 }, { w: 21, d: 16 }];
  for (const place of locations) {
    const theme = districts[place.name];
    place.padX = place.x;
    place.padZ = place.z;
    place.padR = place.padInner || 46;
    if (place.layout === 'castle') {
      // the castle keeps its gates (on the axes) clear by putting its houses on the diagonals
      place.landmarkX = place.x;
      place.landmarkZ = place.z;
      const offset = Math.PI / 4;
      place.offset = offset;
      castleLots.forEach((size, k) => {
        const a = offset + k * (Math.PI / 2);
        const r = 26 + size.d / 2 - 7 + random() * 2;
        const x = place.x + Math.cos(a) * r, z = place.z + Math.sin(a) * r;
        const angle = Math.atan2(place.x - x, place.z - z);
        makeBuilding(x, z, angle, { ...size, place, wallHex: theme.walls[k % theme.walls.length], roofHex: theme.roofs[Math.floor(random() * theme.roofs.length)] });
      });
      square(place, propKit(place.x, place.z), houses);
      LANDMARKS[place.theme](place);
      continue;
    }
    // every other place: its own layout, turned a random way
    const turn = place.layout === 'city' ? Math.round(random() * 4) * (Math.PI / 2) + (random() - 0.5) * 0.3 : random() * TAU;
    const c = Math.cos(turn), sn = Math.sin(turn);
    const toWorld = (lx, lz) => [place.x + lx * c - lz * sn, place.z + lx * sn + lz * c];
    const plan = VILLAGE_LAYOUTS[place.layout || 'ring'](place);
    plan.buildings.forEach(([lx, lz, fx, fz, spec], k) => {
      const [x, z] = toWorld(lx, lz);
      const wfx = fx * c - fz * sn, wfz = fx * sn + fz * c;
      const angle = Math.atan2(wfx, wfz);
      const wallHex = theme.walls[(k + Math.floor(random() * 3)) % theme.walls.length];
      const roofHex = theme.roofs[Math.floor(random() * theme.roofs.length)];
      if (spec.floors) makeBlock(x, z, angle, { ...spec, place, wallHex, roofHex });
      else makeBuilding(x, z, angle, { ...spec, place, wallHex, roofHex });
    });
    // streets
    place.roads = (plan.roads || []).map(([lx, lz, len, wid]) => {
      const [x, z] = toWorld(lx, lz);
      return { x, z, len, wid, angle: turn };
    });
    if (place.roads.length) {
      const asphalt = stdMat('#4f5257', 0.95), line = stdMat('#e8e2c8', 0.8), curb = stdMat('#a9a59b', 0.9);
      const k = propKit(place.x, place.z, -turn);
      for (const [lx, lz, len, wid] of plan.roads) {
        const alongX = len >= wid;
        // Keep a single road surface through the Skyline junction.
        if (!alongX && place.theme === 'city') {
          const span = (wid - plan.roads[0][3]) / 2;
          for (const s of [-1, 1]) k.box(asphalt, len, 0.08, span, lx, 0.04, lz + s * (wid - span) / 2, { collide: false });
        } else k.box(asphalt, len, 0.08, wid, lx, 0.04, lz, { collide: false });
        if (alongX) {
          for (let u = -len / 2 + 3; u < len / 2 - 2; u += 7) {
            if (place.theme !== 'city' || Math.abs(u) > 16) k.box(line, 3, 0.04, 0.35, lx + u, 0.1, lz, { collide: false });
          }
          for (const e of [-1, 1]) {
            const z = lz + e * (wid / 2 + 0.25);
            if (place.theme === 'city') {
              for (const s of [-1, 1]) k.box(curb, 59, 0.22, 0.5, s * 36.5, 0.11, z, { collide: false });
            } else k.box(curb, len, 0.22, 0.5, lx, 0.11, z, { collide: false });
          }
        } else {
          for (let u = -len / 2 + 3; u < len / 2 - 2; u += 7) {
            if (place.theme !== 'city' || Math.abs(u) > 16) k.box(line, 0.35, 0.04, 3, lx, 0.1, lz + u, { collide: false });
          }
        }
      }
    }
    place.offset = turn;
    if (place.theme === 'city') crossing(propKit(place.x, place.z, -turn));
    if (!place.roads.length) square(place, propKit(place.x, place.z), houses);
    // the landmark (and its props) in the middle, or where the layout puts it
    const at = plan.landmark ? toWorld(plan.landmark[0], plan.landmark[1]) : [place.x, place.z];
    [place.landmarkX, place.landmarkZ] = at;
    LANDMARKS[place.theme]({ ...place, x: at[0], z: at[1], padX: place.x, padZ: place.z });
  }
  // lone cabins and smaller shacks out in the wild, each with its own chest
  const wildWalls = ['#a8865f', '#8f7a5c', '#b9a27c', '#7f8c7a', '#9c6f55', '#c0b49a'];
  const wildRoofs = ['#56695a', '#6e4a3a', '#4f5f6d', '#7a5a3a', '#5d4a6e'];
  for (const site of cabinSites) {
    const size = site.kind === 'shack' ? { w: 12, d: 11 } : { w: 16, d: 13 };
    makeBuilding(site.x, site.z, random() * TAU, { ...size, wallHex: wildWalls[Math.floor(random() * wildWalls.length)], roofHex: wildRoofs[Math.floor(random() * wildRoofs.length)] });
  }
  finalizeBuildings();
}

function makeWorld() {
  makeIsland();
  makeVillages();
  addLoot();
  scatterNature();
}

export { makeWorld };
