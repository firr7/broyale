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
  if (castle) for (const sign of [-1, 1]) {
    k.box(rim, 9, 0.06, 58, 0, 0, sign * 30, trim);
    k.box(rim, 58, 0.06, 9, sign * 30, 0, 0, trim);
    k.box(path, 8, 0.08, 58, 0, 0.01, sign * 30, trim);
    k.box(path, 58, 0.08, 8, sign * 30, 0.01, 0, trim);
  }
  for (const h of houses) {
    if (h.district !== name) continue;
    const x = h.x - place.x + h.sin * h.d / 2, z = h.z - place.z + h.cos * h.d / 2;
    const end = Math.hypot(x, z);
    const start = radius - 1, a = Math.atan2(x, z);
    const options = { ...trim, rot: [0, a, 0] };
    const strip = (color, width, from, to, top) => {
      const mid = (from + to) / 2;
      k.box(color, width, top, to - from, x * mid / end, top / 2, z * mid / end, options);
    };
    if (port) {
      strip(rim, 4, start, end, 0.06);
      for (let t = start; t < end; t += 1.15) strip(path, 4.3, t, t + 1.03, 0.1);
    } else {
      strip(rim, 4.8, start, end, 0.04);
      if (path !== rim) strip(path, 4, start, end, 0.07);
    }
  }
  const seg = castle || port ? 8 : 24;
  k.cyl(rim, radius, radius, 0.12, 0, 0.055, 0, { seg, ...trim });
  k.cyl(path, radius - 0.48, radius - 0.48, 0.14, 0, 0.06, 0, { seg, ...trim });
  if (spa || castle || port) {
    const accent = spa ? (place.small ? '#ca67b0' : '#32b5c6') : castle ? '#bb7742' : '#fff1cb';
    for (let i = 0; i < 16; i++) {
      const a = i * TAU / 16;
      k.box(accent, 0.86, 0.04, i % 2 ? 0.9 : 2.1, Math.sin(a) * (radius - 2.3), 0.14,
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
