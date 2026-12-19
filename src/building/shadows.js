import { camera } from '../engine/scene.js';

let redrawAll = false;
function invalidateShadows() { redrawAll = true; }

/* ---------- the island's shadows: redrawn (not too often) when something changed in sight ---------- */
const shadowSpots = [];
function shadowDirtyNear(x, z) {
  if (shadowSpots.length > 63) shadowSpots.shift();
  shadowSpots.push(x, z);
}
/** True when a change worth redrawing the shadows for is within sight of the camera. */
function shadowsWanted() {
  if (redrawAll) { redrawAll = false; shadowSpots.length = 0; return true; }
  for (let i = 0; i < shadowSpots.length; i += 2) {
    if (Math.hypot(shadowSpots[i] - camera.position.x, shadowSpots[i + 1] - camera.position.z) < 320) { shadowSpots.length = 0; return true; }
  }
  return false;
}

export { invalidateShadows, shadowDirtyNear, shadowsWanted };
