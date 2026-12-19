import { random } from './random.js';
import { houses } from './buildings.js';

const single = (w, d) => ({ w, d });
const multi = (w, d, floors, roof = 'flat', style = 'house') => ({ w, d, floors, roof, style });
const VILLAGE_LAYOUTS = {
  // a little downtown: two crossing streets lined with shops, offices, apartments and a tower
  city: () => ({
    roads: [[0, 0, 132, 12], [0, 0, 12, 100]],
    buildings: [
      [-46, -15, 0, 1, multi(16, 14, 2, 'flat', 'shop')],
      [-26, -15, 0, 1, multi(16, 14, 4, 'flat', 'office')],
      [26, -16, 0, 1, multi(16, 16, 7, 'flat', 'tower')],
      [46, -14.5, 0, 1, multi(14, 13, 3, 'gable')],
      [-46, 14.5, 0, -1, multi(14, 13, 2, 'gable')],
      [-26, 15, 0, -1, multi(18, 14, 1, 'flat', 'shop')],
      [26, 15, 0, -1, multi(16, 14, 3, 'flat', 'office')],
      [46, 15, 0, -1, multi(16, 14, 5, 'flat', 'tower')],
      [14.5, -34.5, -1, 0, multi(16, 13, 2, 'flat', 'shop')],
      [-14, -34.5, 1, 0, multi(14, 13, 3, 'gable')],
      [15, 34.5, -1, 0, multi(16, 14, 4, 'flat', 'office')],
      [-14.5, 34.5, 1, 0, multi(16, 13, 1, 'flat', 'shop')],
    ],
  }),
  // a harbour street: tall narrow townhouses on both sides, the lighthouse where the street meets the sea
  street: () => ({
    roads: [[-12, 0, 78, 10]],
    landmark: [34, 0],
    buildings: [
      [-43, -12.5, 0, 1, multi(14, 13, 2, 'gable')],
      [-26, -12.5, 0, 1, multi(14, 13, 3, 'gable')],
      [-8, -12, 0, 1, multi(16, 12, 1, 'flat', 'shop')],
      [11, -12.5, 0, 1, multi(14, 13, 2, 'gable')],
      [-34, 12.5, 0, -1, multi(14, 13, 3, 'gable')],
      [-17, 12, 0, -1, single(14, 12)],
      [1, 12.5, 0, -1, multi(14, 13, 2, 'flat', 'shop')],
    ],
  }),
  // a farm: farmhouse, big barn, cottage and a shed spread around the windmill
  farmstead: () => ({
    buildings: [
      [-27, 12, 1, -0.35, multi(16, 13, 2, 'gable')],
      [27, -9, -1, 0.3, single(24, 18)],
      [6, 30, -0.1, -1, single(16, 13)],
      [-4, -30, 0.1, 1, multi(14, 12, 1, 'flat', 'works')],
    ],
  }),
  // a factory: office block, two warehouses and a workshop around the water tower
  works: (place) => ({
    buildings: place.island === 'arena'
      ? [
        [-24, -16, 0.8, 0.6, multi(16, 14, 3, 'flat', 'office')],
        [25, -8, -1, 0, multi(22, 16, 1, 'flat', 'works')],
        [0, 28, 0, -1, multi(20, 14, 1, 'flat', 'works')],
        [-25, 17, 1, -0.4, single(16, 13)],
      ]
      : [
        [-25, -19, 0.8, 0.6, multi(16, 14, 3, 'flat', 'office')],
        [27, -14, -1, 0, multi(26, 18, 1, 'flat', 'works')],
        [2, 31, 0, -1, multi(22, 16, 1, 'flat', 'works')],
        [-28, 18, 1, -0.4, single(18, 15)],
        [26, 21, -0.7, -0.7, multi(14, 12, 2, 'flat', 'office')],
      ],
  }),
  // a scrapyard: one big shed, a two-storey office, little huts between the container stacks
  yard: () => ({
    buildings: [
      [-22, -24, 0.4, 1, multi(24, 16, 1, 'flat', 'works')],
      [26, -12, -1, 0.2, multi(14, 13, 2, 'flat', 'office')],
      [20, 26, -0.6, -1, multi(14, 12, 1, 'flat', 'works')],
      [-24, 22, 1, -0.5, single(16, 13)],
    ],
  }),
  // a work camp: a row of huts facing the crane and a site office
  camp: () => ({
    buildings: [
      [-25, 26, 0, -1, multi(14, 12, 1, 'flat', 'works')],
      [-8, 27, 0, -1, multi(14, 12, 1, 'flat', 'works')],
      [9, 26, 0, -1, multi(14, 12, 1, 'flat', 'works')],
      [-27, -18, 1, 0.8, multi(14, 13, 2, 'flat', 'office')],
      [24, -20, -0.7, 0.9, single(18, 15)],
    ],
  }),
  // the other quarry: huts in an L along the pit's edge
  pit: () => ({
    buildings: [
      [-28, -10, 1, 0, multi(14, 12, 1, 'flat', 'works')],
      [-28, 8, 1, 0, multi(14, 12, 1, 'flat', 'works')],
      [-16, 28, 0.3, -1, multi(14, 13, 2, 'flat', 'office')],
      [8, 30, 0, -1, single(16, 13)],
      [26, -18, -0.8, 0.8, single(18, 15)],
    ],
  }),
  // a spa: a tall hotel looking over the crystal pond, two villas and a kiosk
  resort: (place) => ({
    buildings: [
      [0, -31, 0, 1, multi(18, 16, place.small ? 4 : 6, 'flat', 'tower')],
      [-30, 13, 1, -0.4, single(18, 15)],
      [30, 13, -1, -0.4, single(18, 15)],
      [0, 30, 0, -1, multi(14, 12, 1, 'flat', 'shop')],
    ],
  }),
  // cabins along a trail through the woods
  trail: () => ({
    buildings: [
      [-31, -5, 1, 0.15, single(14, 12)],
      [-13, 28, 0.35, -1, single(16, 13)],
      [17, 27, -0.5, -1, multi(14, 12, 2, 'gable')],
      [32, -12, -1, 0.3, single(14, 12)],
      [3, -32, 0, 1, single(16, 13)],
    ],
  }),
  // a hunting lodge with cabins round it
  lodge: () => ({
    buildings: [
      [0, -30, 0, 1, multi(20, 15, 2, 'gable')],
      [-30, 8, 1, -0.2, single(14, 12)],
      [29, 9, -1, -0.2, single(16, 13)],
      [-10, 31, 0.3, -1, single(14, 12)],
      [14, 30, -0.3, -1, single(14, 12)],
    ],
  }),
  // the old way: four buildings round the landmark, a couple of them two storeys tall
  ring: (place) => ({
    buildings: [0, 1, 2, 3].map((k) => {
      const a = (k * Math.PI) / 2 + (random() - 0.5) * 0.18;
      const spec = k === 0 && place.theme === 'springs' ? multi(16, 14, 4, 'flat', 'tower')
        : k === 0 && place.theme === 'industrial' ? multi(16, 14, 3, 'flat', 'office')
          : k % 2 ? multi(16, 13, 2, 'gable') : single(k ? 21 : 22, k ? 16 : 17);
      const r = 26 + spec.d / 2 - 7 + random() * 2;
      return [Math.cos(a) * r, Math.sin(a) * r, -Math.cos(a), -Math.sin(a), spec];
    }),
  }),
};

/** Spots for props round a place's landmark: in the gaps, nudged until they're clear of buildings. */
const gapSpot = (place, k, r) => {
  const clear = (x, z) => {
    if (Math.hypot(x - place.padX, z - place.padZ) > place.padR - 4) return false;
    for (const h of houses) {
      const dx = x - h.x, dz = z - h.z;
      if (dx * dx + dz * dz > h.reach2 + 400) continue;
      const lx = dx * h.cos - dz * h.sin, lz = dx * h.sin + dz * h.cos;
      if (Math.abs(lx) < h.w / 2 + 5 && lz > -h.d / 2 - 5 && lz < h.d / 2 + 9) return false;
    }
    return true;
  };
  const base = place.offset + Math.PI / 4 + k * (Math.PI / 2);
  for (const rr of [r, r - 6, r + 6, r - 12]) {
    for (const t of [0, 0.25, -0.25, 0.5, -0.5, 0.75, -0.75]) {
      const a = base + t, x = place.x + Math.cos(a) * rr, z = place.z + Math.sin(a) * rr;
      if (clear(x, z)) return { x, z, a };
    }
  }
  return { x: place.x + Math.cos(base) * r, z: place.z + Math.sin(base) * r, a: base };
};

export { VILLAGE_LAYOUTS, gapSpot };
