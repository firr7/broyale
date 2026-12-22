let redrawAll = false;
function invalidateShadows() { redrawAll = true; }

/* ---------- the island's shadows: redrawn (not too often) when something changed in sight ---------- */
const MAX_SPOTS = 32;
const shadowSpots = []; // x, z of each change, in pairs
function shadowDirtyNear(x, z) {
  // only the latest changes matter: drop the oldest one, both its numbers (dropping one would pair every z with the next x)
  if (shadowSpots.length >= MAX_SPOTS * 2) shadowSpots.splice(0, 2);
  shadowSpots.push(x, z);
}
/** True when a change worth redrawing the shadows for is within sight of `from` (the camera). */
function shadowsWanted(from) {
  if (redrawAll) { redrawAll = false; shadowSpots.length = 0; return true; }
  for (let i = 0; i < shadowSpots.length; i += 2) {
    if (Math.hypot(shadowSpots[i] - from.x, shadowSpots[i + 1] - from.z) < 320) { shadowSpots.length = 0; return true; }
  }
  return false;
}
const pendingShadowSpots = () => shadowSpots.length / 2;

export { invalidateShadows, shadowDirtyNear, shadowsWanted, pendingShadowSpots };
