import { TAU, approach, clamp, lerp, smooth01 } from '../core/math.js';

// One cycle per leg, starting as its knee passes the planted leg.
// Knee drive, reach, contact, support, push-off, trailing leg, heel recovery.
// Angles in radians. Negative thigh rotates the knee forward (+Z).
const jog = [
  [-0.65, -0.94, -0.83, -0.57, -0.24, 0.26, 0.54, 0.12],
  [ 1.65,  1.27,  0.57,  0.23,  0.45, 0.28, 0.72, 1.63],
  [ 0.78,  0.31, -0.18, -0.12, -0.04, 0.35, 0.99, 1.19],
];
const dash = [
  [-0.81, -1.29, -1.04, -0.68, -0.31, 0.34, 0.70, 0.24],
  [ 1.95,  1.53,  0.65,  0.24,  0.55, 0.24, 0.89, 1.94],
  [ 0.92,  0.36, -0.21, -0.15, -0.05, 0.46, 1.20, 1.44],
];

// Periodic Catmull-Rom interpolation keeps joint velocities continuous at wrap.
function sample(keys, i, t) {
  const a = keys[(i + 7) & 7], b = keys[i], c = keys[(i + 1) & 7], d = keys[(i + 2) & 7];
  return b + 0.5 * t * (c - a + t * (2*a - 5*b + 4*c - d + t * (3*(b - c) + d - a)));
}

export function stride(phase, sprint, joint) {
  const p = phase * 8 / TAU, k = Math.floor(p), t = p - k;
  return lerp(sample(jog[joint], k & 7, t), sample(dash[joint], k & 7, t), sprint);
}

// Use actual vertical motion so that stepping off a roof skips the takeoff.
// Store all history on the avatar, including which knee was leading at lift-off.
export function updateFlight(a, y, airborne, gliding, dt) {
  const flying = airborne && !gliding;
  const vy = dt > 0 ? clamp((y - (a.prevY ?? y)) / dt, -16, 12) : 0;
  a.prevY = y;
  if (flying && !a.wasAir) {
    a.lead = Math.sin(a.phase + 0.45) >= 0 ? 0 : 1;
    a.lift = vy;
    a.landStrength = 0;
  }
  if (flying) a.lift = approach(a.lift, vy, 22, dt);
  if (a.wasAir && !airborne && !gliding) {
    a.landStrength = Math.min(1, 0.28 + a.airTime * 0.75);
    a.landTime = 0;
  }
  a.wasAir = flying;
  a.airTime = flying ? (a.airTime || 0) + dt : 0;
  a.air = approach(a.air, flying ? 1 : 0, flying ? 16 : 21, dt);
  a.landTime = Math.min(0.31, (a.landTime ?? 0.31) + dt);
  a.land = (a.landStrength || 0) * smooth01(a.landTime / 0.085) * smooth01((0.31 - a.landTime) / 0.225);
  a.descent = smooth01((2 - (a.lift || 0)) / 9);
}
