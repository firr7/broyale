import { BoxGeometry } from 'three';

// The inner faces of the jambs, head and sill must stand proud of the
// masonry cut. Otherwise both materials compete along the entire reveal.
export function addWindow(box, put, trim, glass, thickness, axis, pos, opening, outward, style) {
  const { c, w, b, t } = opening;
  const house = style === 'house';
  const fw = house ? 0.24 : 0.22;
  const depth = thickness + (house ? 0.22 : 0.2);
  const lip = 0.04, width = w - 2 * lip, height = t - b - 2 * lip;
  const cy = (t + b) / 2;
  const along = (u, v, su, sv, sd, offset = 0) => {
    const options = { collide: house };
    if (axis === 'x') box(trim, su, sv, sd, u, v, pos + offset, options);
    else box(trim, sd, sv, su, pos + offset, v, u, options);
  };
  const border = fw + lip;
  for (const sign of [-1, 1]) {
    along(c + sign * (width + border) / 2, cy, border, t - b + 2 * fw, depth);
  }
  along(c, t - lip + border / 2, width, border, depth);
  along(c, b + lip - border / 2, w + (house ? 0.5 : 0.4), border,
    depth + (house ? 0.35 : 0.3), outward * (house ? 0.15 : 0.12));
  if (style !== 'modern') along(c, cy, house ? 0.14 : 0.12, height, house ? 0.18 : 0.16);
  if (house) along(c, cy, width, 0.14, 0.16);

  // The pane ends inside the trim and remains a camera-only obstacle.
  const pane = axis === 'x'
    ? new BoxGeometry(w, t - b, 0.06).translate(c, cy, pos)
    : new BoxGeometry(0.06, t - b, w).translate(pos, cy, c);
  put(glass, pane, false, true);
}
