let redrawAll = false;
function invalidateShadows() { redrawAll = true; }

/* ---------- the island's shadows: when something changes in sight, only the bit of the shadow map around it is redrawn ---------- */
const MAX_SPOTS = 64;
const TALL = 46;  // a change can throw or lose shadow from this high up
const WIDE = 14;  // …and this far around its middle
const JOIN = 40;  // changes this close are redrawn together
const shadowSpots = []; // { x, z, y }
function shadowDirtyNear(x, z, y = 0) {
  if (shadowSpots.length >= MAX_SPOTS) shadowSpots.shift(); // only the latest changes matter
  shadowSpots.push({ x, z, y });
}
/**
 * What to redraw now, if anything: 'all', or a box { x0, x1, z0, z1, y0, y1 } round the changes in sight of `from`
 * (the camera) that are close to each other. Asking takes it off the list.
 */
function takeShadowWork(from) {
  if (redrawAll) { redrawAll = false; shadowSpots.length = 0; return 'all'; }
  const first = shadowSpots.findIndex((s) => Math.hypot(s.x - from.x, s.z - from.z) < 320);
  if (first < 0) return null;
  const [s] = shadowSpots.splice(first, 1);
  const box = { x0: s.x, x1: s.x, z0: s.z, z1: s.z, y0: s.y, y1: s.y };
  for (let i = shadowSpots.length - 1; i >= 0; i--) {
    const o = shadowSpots[i];
    if (Math.abs(o.x - s.x) > JOIN || Math.abs(o.z - s.z) > JOIN) continue;
    box.x0 = Math.min(box.x0, o.x); box.x1 = Math.max(box.x1, o.x);
    box.z0 = Math.min(box.z0, o.z); box.z1 = Math.max(box.z1, o.z);
    box.y0 = Math.min(box.y0, o.y); box.y1 = Math.max(box.y1, o.y);
    shadowSpots.splice(i, 1);
  }
  box.x0 -= WIDE; box.x1 += WIDE; box.z0 -= WIDE; box.z1 += WIDE; box.y0 -= 8; box.y1 += TALL;
  return box;
}
const pendingShadowSpots = () => shadowSpots.length;

export { invalidateShadows, shadowDirtyNear, takeShadowWork, pendingShadowSpots };
