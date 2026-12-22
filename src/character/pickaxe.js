import * as THREE from 'three';
import { clamp, smooth01 } from '../core/math.js';
import { PICK_GRIP_Y, PICK_IMPACT } from '../config/pickaxe.js';

// Aim-pivot coordinates: +z forward, -x to the character's right.
// Anchor the lower (left) hand and slide the right along the same rigid shaft.
const pick = { anchor: new THREE.Vector3(), shaft: new THREE.Vector3(), tip: new THREE.Vector3(), sep: 0, twist: 0, lean: 0 };
const cross = new THREE.Vector3(), basis = new THREE.Matrix4();

function frame(t, x, y, z, ux, uy, uz, px, py, pz, sep, twist, lean) {
  const shaft = new THREE.Vector3(ux, uy, uz).normalize();
  const tip = new THREE.Vector3(px, py, pz);
  cross.crossVectors(shaft, tip).normalize();
  tip.crossVectors(cross, shaft);
  const rotation = new THREE.Quaternion().setFromRotationMatrix(basis.makeBasis(cross, shaft, tip));
  return { t, anchor: new THREE.Vector3(x, y, z), rotation, sep, twist, lean };
}

// A full chop lasts 0.5 s. Keys are defined in order of time, left grip,
// shaft direction, cutting edge, grip spacing, torso turn and lean.
// Precompute the tool rotations so the shaft and tip travel together.
const carry = frame(0, 0.445, -0.44, 0.355, -0.96, 0.27, 0.23, 0, 0.85, 1, 0.915, 0.045, 0.03);

const swings = {};
for (const side of [1, -1]) {
  const right = side === 1;
  swings[side] = [
    { ...carry, rotation: carry.rotation.clone() },
    frame(0.205, right ? -0.04 : 0.20, 0.035, 0.52, right ? -0.53 : 0.26, 0.87, -0.22, 0, 0.34, 1, 0.35, -side * 0.52, -0.06),
    frame(PICK_IMPACT, -0.02 * side, -0.12, 0.36, 0.08 * side, 0.03, 1, 0.42 * side, -1, 0, 0.215, side * 0.04, 0.12),
    frame(0.55, -0.045 * side, -0.215, 0.325, 0.25 * side, -0.40, 0.78, 0.25 * side, -1, -0.8, 0.225, side * 0.46, 0.19),
    frame(0.75, 0.12, -0.26, 0.355, -0.79, 0.09, 0.66, 0, -0.5, 1, 0.405, side * 0.1, 0.08),
    { ...carry, t: 1, rotation: carry.rotation.clone() },
  ];
  // Adjacent quaternions must be in the same hemisphere before blending.
  const keys = swings[side];
  for (let i = 1; i < keys.length; i++) {
    const q = keys[i].rotation;
    if (q.dot(keys[i - 1].rotation) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
  }
}

const rotation = new THREE.Quaternion();
function pickaxePose(s, side, sprint, bob, sway, swap) {
  const keys = swings[side];
  const t = clamp(s, 0, 1);
  let i = 1;
  while (t > keys[i].t) i++;
  const a = keys[i - 1], b = keys[i];
  const f = (t - a.t) / (b.t - a.t);
  // Time-weighted cubic tangents give both sides of each key the same
  // velocity. Start and finish at rest, pass through impact without a stop.
  const prev = keys[i - 2] || a, next = keys[i + 1] || b;
  const e = smooth01(f);
  const u = prev === a ? 0 : f * (1 - f) ** 2 * (b.t - a.t) / (b.t - prev.t);
  const v = next === b ? 0 : f * f * (f - 1) * (b.t - a.t) / (next.t - a.t);
  const w0 = -u, w1 = 1 - e - v, w2 = e + u, w3 = v;
  const rest = i === 1 ? 1 - e : i === keys.length - 1 ? e : 0;
  pick.anchor.copy(prev.anchor).multiplyScalar(w0).addScaledVector(a.anchor, w1)
    .addScaledVector(b.anchor, w2).addScaledVector(next.anchor, w3);
  pick.anchor.x += rest * sway * 0.6;
  pick.anchor.y += rest * (bob - 0.02 * sprint - swap * 0.08);
  pick.anchor.z += rest * 0.055 * sprint;
  // Bring the handle forward to clear the chest on the way up.
  if (i === 1) pick.anchor.z += (side === 1 ? 0.065 : 0.15) * 4 * e * (1 - e);
  pick.sep = Math.max(0.205, prev.sep*w0 + a.sep*w1 + b.sep*w2 + next.sep*w3) - rest * 0.04 * sprint;
  pick.twist = prev.twist*w0 + a.twist*w1 + b.twist*w2 + next.twist*w3;
  pick.lean = prev.lean*w0 + a.lean*w1 + b.lean*w2 + next.lean*w3;
  const p = prev.rotation, q = a.rotation, r = b.rotation, n = next.rotation;
  rotation.set(p.x*w0 + q.x*w1 + r.x*w2 + n.x*w3, p.y*w0 + q.y*w1 + r.y*w2 + n.y*w3,
    p.z*w0 + q.z*w1 + r.z*w2 + n.z*w3, p.w*w0 + q.w*w1 + r.w*w2 + n.w*w3).normalize();
  pick.shaft.set(0, 1, 0).applyQuaternion(rotation);
  pick.tip.set(0, 0, 1).applyQuaternion(rotation);
}

// Only the swing history belongs to the individual character.
export function posePickaxe(rig, a, s, sprint, bob, sway, swap) {
  if (s >= 0 && !(a.swingPrev >= 0 && s >= a.swingPrev - 0.05)) a.swingSide = a.swingSide === 1 ? -1 : 1;
  a.swingPrev = s;
  pickaxePose(s, a.swingSide || 1, sprint, bob, sway, swap);
  rig.mount.quaternion.copy(rotation);
  rig.mount.position.copy(pick.anchor).addScaledVector(pick.shaft, -PICK_GRIP_Y * rig.mount.scale.y);
  rig.spine.rotation.y += pick.twist;
  rig.spine.rotation.x += pick.lean;
  rig.head.rotation.y -= pick.twist * 0.85;
  rig.head.rotation.x -= pick.lean * 0.6;
  return pick;
}
