import * as THREE from 'three';
import { clamp, lerp, smooth01 } from '../core/math.js';
import { PICK_GRIP_Y } from '../config/pickaxe.js';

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
const end = { ...carry, t: 1 };
const swings = {};
for (const side of [1, -1]) {
  const right = side === 1;
  swings[side] = [
    carry,
    frame(0.15, right ? -0.04 : 0.20, 0.035, 0.52, right ? -0.53 : 0.26, 0.87, -0.22, 0, 0.34, 1, 0.35, -side * 0.52, -0.06),
    frame(0.30, -0.02 * side, -0.12, 0.36, 0.08 * side, 0.03, 1, 0.42 * side, -1, 0, 0.215, side * 0.04, 0.12),
    frame(0.46, -0.045 * side, -0.215, 0.325, 0.25 * side, -0.40, 0.78, 0.25 * side, -1, -0.8, 0.225, side * 0.46, 0.19),
    frame(0.70, 0.12, -0.26, 0.355, -0.79, 0.09, 0.66, 0, -0.5, 1, 0.405, side * 0.1, 0.08),
    end,
  ];
}

const rotation = new THREE.Quaternion();
function pickaxePose(s, side, sprint, bob, sway, swap) {
  const keys = swings[side];
  const t = clamp(s, 0, 1);
  let i = 1;
  while (t > keys[i].t) i++;
  const a = keys[i - 1], b = keys[i];
  const f = (t - a.t) / (b.t - a.t);
  // Accelerate into the hit at 0.15 seconds, then decelerate through it.
  const e = i === 2 ? f * f * (2 - f) : i === 3 ? 1 - (1 - f) ** 3 : smooth01(f);
  const rest = a === carry ? 1 - e : b === end ? e : 0;
  pick.anchor.lerpVectors(a.anchor, b.anchor, e);
  pick.anchor.x += rest * sway * 0.6;
  pick.anchor.y += rest * (bob - 0.02 * sprint - swap * 0.08);
  pick.anchor.z += rest * 0.055 * sprint;
  // Bring the handle forward to clear the chest on the way up.
  if (i === 1) pick.anchor.z += (side === 1 ? 0.065 : 0.15) * 4 * e * (1 - e);
  pick.sep = lerp(a.sep, b.sep, e) - rest * 0.04 * sprint;
  pick.twist = lerp(a.twist, b.twist, e);
  pick.lean = lerp(a.lean, b.lean, e);
  rotation.slerpQuaternions(a.rotation, b.rotation, e);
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
