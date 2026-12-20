import { ExtrudeGeometry, RingGeometry, Shape } from 'three';
import { districts } from '../config/districts.js';
import { TAU } from '../core/math.js';

const trim = { collide: false };

// All coordinates here lie on the flat village pad. These shallow surfaces
// are decorative, below the floor threshold and clear of loot and doors.
export function square(place, k, houses) {
  const { theme, name } = place;
  const { path } = districts[name];
  const castle = theme === 'castle', spa = theme === 'springs', port = theme === 'harbor';
  const rim = castle ? '#7a7068' : spa ? '#fcf2d5' : port ? '#845632' : path;
  const radius = castle || spa ? 12 : port ? 10 : 7;
  const seg = castle || port ? 8 : 24;
  const top = 0.1;
  // The trim used to run under the whole path, just 2 cm below its
  // surface. Tile the width instead so each point has a single top face.
  function pathTo(x, z, width, border) {
    const end = Math.hypot(x, z), yaw = Math.atan2(x, z);
    // In the path's local coordinates, trace the front half of the
    // polygon from left to right. Clip each lane to that same outline.
    const step = TAU / seg;
    const first = Math.round((yaw - Math.PI / 2) / step);
    const edge = Array.from({ length: seg / 2 + 1 }, (_, i) => {
      const a = (first + i) * step - yaw;
      return { x: radius * Math.sin(a), z: radius * Math.cos(a) };
    });
    const options = { ...trim, rot: [0, yaw, 0] };
    const lane = (color, left, right, to = end) => {
      const profile = new Shape();
      profile.moveTo(left, -to);
      for (let i = 1; i < edge.length; i++) {
        const a = edge[i - 1], b = edge[i];
        if (b.x <= left || a.x >= right) continue;
        const at = u => -a.z - (b.z - a.z) * (u - a.x) / (b.x - a.x);
        if (a.x <= left) profile.lineTo(left, at(left));
        const u = Math.min(b.x, right);
        profile.lineTo(u, at(u));
      }
      profile.lineTo(right, -to);
      const g = new ExtrudeGeometry(profile, { depth: top, bevelEnabled: false });
      k.geo(color, g.rotateX(-Math.PI / 2), 0, 0, 0, options);
    };
    if (port) {
      // Fit the first board to the plaza. Fill only the gaps between planks.
      const start = radius + 0.5;
      lane(path, -2.15, 2.15, start);
      for (let t = start; t < end; t += 1.15) {
        const gap = Math.min(0.12, end - t), plank = Math.min(1.03, end - t - gap);
        const board = (color, w, len, mid) =>
          k.box(color, w, top, len, x * mid / end, top / 2, z * mid / end, options);
        board(rim, 4, gap, t + gap / 2);
        if (plank > 0) board(path, 4.3, plank, t + gap + plank / 2);
      }
    } else {
      const half = width / 2;
      lane(path, -half, half);
      if (border) {
        lane(rim, -half - border, -half);
        lane(rim, half, half + border);
      }
    }
  }
  if (castle) for (const sign of [-1, 1]) {
    pathTo(0, sign * 59, 8, 0.5);
    pathTo(sign * 59, 0, 8, 0.5);
  }
  for (const h of houses) {
    if (h.district !== name) continue;
    const x = h.x - place.x + h.sin * h.d / 2, z = h.z - place.z + h.cos * h.d / 2;
    pathTo(x, z, path === rim ? 4.8 : 4, path === rim ? 0 : 0.4);
  }
  const inner = path === rim ? radius : radius - 0.48;
  // A hollow border shares its inner edge with the plaza. The outer
  // cylinder has no caps, so it cannot obscure the centre from above.
  k.cyl(path, inner, inner, top, 0, top / 2, 0, { seg, ...trim });
  if (inner < radius) {
    k.cyl(rim, radius, radius, top, 0, top / 2, 0, { seg, open: true, ...trim });
    k.geo(rim, new RingGeometry(inner, radius, seg).rotateX(-Math.PI / 2), 0, top, 0, trim);
  }
  if (spa || castle || port) {
    const accent = spa ? (place.small ? '#ca67b0' : '#32b5c6') : castle ? '#bb7742' : '#fff1cb';
    for (let i = 0; i < 16; i++) {
      const a = i * TAU / 16;
      k.box(accent, 0.86, 0.04, i % 2 ? 0.9 : 2.1, Math.sin(a) * (radius - 2.3), top + 0.02,
        Math.cos(a) * (radius - 2.3), { rot: [0, a + (i % 2 ? Math.PI / 4 : 0), 0], ...trim });
    }
  }
  if (theme === 'farm') crops(k, place);
}

// Raised furrows and clumps in the gaps either side of the farmstead.
// Alternate the height without drawing from the shared generation seed.
function crops(k, place) {
  const lavender = place.island === 'arena';
  const tops = lavender ? ['#975aa8', '#be81de'] : ['#eead28', '#ffcf51'];
  const c = Math.cos(place.offset), s = Math.sin(place.offset);
  for (const side of [-1, 1]) {
    const row = (color, x, z, width, height, depth) =>
      k.box(color, width, height, depth, side * (x * c - z * s), height / 2, side * (x * s + z * c),
        { rot: [0, -place.offset, 0], ...trim });
    row('#966133', 18, 14, 14.5, 0.06, 10);
    for (let i = 0; i < 7; i++) {
      const x = 12 + i * 2;
      row(lavender ? '#698842' : '#b2892d', x, 14, 1.4, 0.35, 9.6);
      for (let j = 0; j < 5; j++) row(tops[(i + j) % 2], x, 10.2 + 1.9 * j, 1.12, 0.77 + 0.18 * Math.sin(17 * i + j), 1.82);
    }
  }
}

export function crossing(k) {
  for (const sign of [-1, 1]) {
    for (let i = -4; i <= 4; i++) {
      k.box('#f5edcc', 3.2, 0.04, 0.64, 13 * sign, 0.11, i * 1.25, trim);
      k.box('#f5edcc', 0.64, 0.04, 3.2, i * 1.25, 0.11, 13 * sign, trim);
    }
    k.box('#a9a59b', 0.5, 0.22, 43, 6.25, 0.11, 28.5 * sign, trim);
    k.box('#a9a59b', 0.5, 0.22, 43, -6.25, 0.11, 28.5 * sign, trim);
  }
}
