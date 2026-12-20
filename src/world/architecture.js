// Ratios of ridge height to depth. The same rise feeds roof rendering and groundAt.
const pitches = { pines: 0.41, castle: 0.38, industrial: 0.17, farm: 0.35, springs: 0.18, harbor: 0.32, quarry: 0.2 };
export const ridgeHeight = (theme, depth) => (pitches[theme] ?? 0.3) * depth;

// Called inside each destructible front wall. Everything here is trim, merged
// by material with its parent. It consumes no random numbers or new piece IDs.
export function facade(place, box, paint, w, d, base, height, windows) {
  if (!place) return;
  const theme = place.theme;
  const top = base + height, z = d / 2 + 0.39;
  const trim = (color, x, y, width, h, depth = 0.22, offset = 0, rot = null) =>
    box(paint(color), width, h, depth, x, y, z + offset, { collide: false, rot });
  const cream = '#fff0cc', timber = '#643622', iron = '#304457', brass = '#efad37';
  const ends = [-1, 1];
  if (theme === 'springs' || theme === 'pines' || theme === 'harbor') {
    // Window boxes attached to the wall, clear of the actual opening.
    const bloom = place.small || place.layout === 'trail' ? '#f54e85' : '#f4af39';
    for (const o of windows) if (o.b - base > 1.3) {
      trim(theme === 'pines' ? timber : cream, o.c, o.b - 0.86, o.w + 0.5, 0.45, 0.9, 0.3);
      trim('#307553', o.c, o.b - 0.52, o.w + 0.4, 0.31, 0.72, 0.34);
      for (const t of [-1, 0, 1]) trim(t ? bloom : '#fff3d4', o.c + t * o.w / 3, o.b - 0.32, 0.34, 0.3, 0.46, 0.55, [0, 0, 0.6]);
    }
  }
  switch (theme) {
    case 'harbor': {
      const stripe = place.layout === 'street' ? '#167f9d' : '#dc5141';
      // Canvas awnings with scalloped fronts and painted shutters.
      if (!base) for (let i = -4; i <= 4; i++) {
        const color = i % 2 ? stripe : cream;
        trim(color, i * 0.64, 5.67, 0.64, 0.13, 2.56, 1.16, [0.21, 0, 0]);
        trim(color, i * 0.64, 5.23, 0.64, 0.36, 0.12, 2.36);
      }
      for (const o of windows) if (o.b > base) for (const s of ends)
        trim(stripe, o.c + s * (o.w / 2 + 0.53), (o.t + o.b) / 2, 0.53, o.t - o.b + 0.35);
      break;
    }
    case 'farm':
      // White board trim and crossed barn shutters below the windows.
      for (const s of ends) trim(cream, s * (w / 2 - 0.28), base + height / 2, 0.56, height, 0.32);
      for (const o of windows) if (o.b - base > 1.8) {
        trim(place.island === 'arena' ? '#237763' : '#a32e28', o.c, base + 0.92, 3.1, 1.68);
        for (const s of ends) trim(cream, o.c, base + 0.92, 3.28, 0.17, 0.1, 0.14, [0, 0, s * 0.46]);
      }
      trim(cream, 0, top - 0.42, w, 0.36, 0.32);
      break;
    case 'castle':
      // Dressed corner stones and hanging pennants.
      for (const s of ends) {
        for (let k = 0; k < 6; k++) trim(k % 2 ? '#81756d' : '#b5a68e', s * (w / 2 - 0.44), base + (k + 0.5) * height / 6, k % 2 ? 1.46 : 1.1, height / 6 - 0.05, 0.63);
        const x = s * (w / 2 - 1.65);
        trim('#862449', x, top - 2.43, 1.04, 4.12, 0.1, 0.36);
        trim(brass, x, top - 2.22, 0.59, 0.59, 0.07, 0.46, [0, 0, Math.PI / 4]);
        trim(brass, x, top - 0.35, 1.52, 0.19, 0.26, 0.36);
      }
      break;
    case 'pines':
      for (const s of ends) {
        const x = s * (w / 2 - 0.45);
        trim(timber, x, base + height / 2, 0.72, height, 0.7);
        trim(timber, x - s * 0.8, top - 1, 2.5, 0.35, 0.56, 0, [0, 0, -s * Math.PI / 4]);
      }
      trim(timber, 0, top - 0.35, w + 1.6, 0.52, 0.78);
      if (!base) trim(place.layout === 'trail' ? '#ad4026' : '#1c644e', 0, 5.63, 5.2, 0.24, 2.8, 1.2, [0.12, 0, 0]);
      break;
    case 'industrial':
      for (const s of ends) {
        trim(iron, s * (w / 2 - 0.5), base + height / 2, 0.6, height, 0.53);
        trim(place.layout === 'yard' ? brass : '#e15b21', s * (w / 2 - 0.5), base + height / 2, 0.19, height, 0.12, 0.31);
      }
      if (!base) for (let i = -4; i <= 4; i++)
        trim(i % 2 ? iron : brass, i * 0.63, 5.64, 0.64, 0.48, 0.15, 0.32, [0, 0, -0.19]);
      break;
    case 'quarry':
      for (const s of ends) {
        trim('#695d50', s * (w / 2 - 0.4), base + height / 2, 1, height, 0.62);
        trim('#907a65', s * (w / 2 - 0.4), base + 0.75, 1.55, 1.5, 0.95);
      }
      trim(place.layout === 'pit' ? brass : '#da6430', 0, top - 0.4, w + 0.6, 0.35, 0.66);
      break;
    case 'springs':
      trim(cream, 0, top - 0.24, w + 1.1, 0.42, 1.85, 0.53);
      trim(place.small ? '#c53481' : '#1cb9b2', 0, top - 0.49, w + 1, 0.14, 1.8, 0.53);
      for (const s of ends) trim(cream, s * (w / 2 - 0.34), base + height / 2, 0.48, height, 0.64);
      break;
    case 'city':
      for (const s of ends) {
        trim(iron, s * (w / 2 - 0.48), base + height / 2, 0.78, height, 0.72);
        trim('#55d4eb', s * (w / 2 - 0.48), base + height / 2, 0.18, height - 0.3, 0.1, 0.4);
      }
      trim(iron, 0, top - 0.32, w, 0.38, 0.38);
      break;
  }
}

// A stepped Art Deco crown or striped flue, anchored to the roof piece.
export function skyline(place, box, paint, w, d, height, floors) {
  const part = (color, width, h, x, y, depth, z) =>
    box(paint(color), width, h, depth, x, height + y, z, { collide: false });
  if (place?.theme === 'industrial') {
    const x = -w / 2 + 1.4, z = d / 2 - 1.5;
    for (let i = 0; i < 5; i++) part(i % 2 ? '#fff0cc' : '#c64b2e', 1.24, 1.4, x, i * 1.4 + 0.7, 1.24, z);
    part('#304457', 1.52, 0.42, x, 7.2, 1.52, z);
  } else if (place?.theme === 'city' && floors >= 3) {
    for (let i = 0; i < 3; i++) part(i === 1 ? '#55d4eb' : '#304457', w * (0.6 - i * 0.15), 0.6, 0, 1.3 + i * 0.6, 0.5, d / 2 + 0.37);
  }
}

// Cover the cut in the masonry. The lintel sits between the jambs so
// their front faces never overlap, even at the two upper corners.
export function doorFrame(box, trim, width, height, thickness, z) {
  const lip = 0.04, border = 0.32;
  const clear = width - 2 * lip, top = height + border;
  for (const sign of [-1, 1]) {
    box(trim, border + lip, top, thickness + 0.24, sign * (clear + border + lip) / 2, top / 2, z);
  }
  box(trim, clear, border + lip, thickness + 0.24, 0, top - (border + lip) / 2, z);
}

// The first stair lane runs flush against the back wall. Bury only the
// slab's exposed edge in that wall, leaving the other lane and rails alone.
export function stairSlabEdge(holeStart, innerWall) {
  return Math.abs(holeStart - innerWall) < 0.001 ? innerWall - 0.05 : holeStart;
}

// Keep wall caps inside the slab, below the walking surface. Gabled
// buildings still need full-height walls and their projecting corner posts.
export function roofJunction(flat, storeyHeight, floors) {
  const recess = flat ? 0.12 : 0;
  return {
    lastWall: storeyHeight - recess,
    postHeight: storeyHeight * floors + (flat ? -recess : 0.2),
  };
}

// The end rails span the full width. Side rails fit between them.
export function parapet(box, walls, width, depth, top) {
  const rail = 0.35;
  for (const sign of [-1, 1]) {
    box(walls, width, 1, rail, 0, top + 0.5, sign * (depth - rail) / 2, { collide: false });
    box(walls, rail, 1, depth - 2 * rail, sign * (width - rail) / 2, top + 0.5, 0, { collide: false });
  }
}
