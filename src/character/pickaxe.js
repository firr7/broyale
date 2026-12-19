import * as THREE from 'three';
import { clamp, lerp, smooth01 } from '../core/math.js';
import { PICK_GRIP_Y } from '../config/pickaxe.js';

/*
 * The pickaxe in both hands (aim pivot space, the character looking down +z, its left on +x): R where the right hand
 * holds the handle (near its end), U the way the handle points (to the head), P the way the pick points, sep how far
 * up the handle the left hand is; twist / lean turn and bend the chest. At rest it's held upright on the right (head by the right shoulder); a swing
 * (s 0 → 1 in 0.5 s) winds up over one shoulder, chops down through the front (the hit, s ≈ 0.3), follows through
 * low on the other side and comes back. Every pose keeps both hands within reach of their shoulders (an arm is
 * 0.74 long; the poses stay under 0.71) — out of reach, a hand would let go of the handle.
 */
// Scratch space reused within a single synchronous character update.
const pick = { R: new THREE.Vector3(), U: new THREE.Vector3(), P: new THREE.Vector3(), sep: 0.5, twist: 0, lean: 0 };
const _pickX = new THREE.Vector3(), _pickM = new THREE.Matrix4(), _pickA = new THREE.Vector3(), _pickB = new THREE.Vector3();
// [s, right hand x y z, handle x y z, hands apart, chest turn, lean]; 1 = from the right shoulder, -1 = from the left
// (at rest, like Fortnite: right hand by the right hip, left hand just above it, handle up and a little out to the
// right: the head up by the right side of the head. Both hands stay within reach in every pose and on the way to it.)
const PICK_SWINGS = {
  1: [
    [0.18, -0.22, 0.22, 0.25, -0.35, 0.7, -0.6, 0.2, -0.42, -0.08], // wound up over the right shoulder
    [0.3, 0, -0.1, 0.42, 0.25, 0.1, 1, 0.18, 0.08, 0.16], // the hit, in front
    [0.46, -0.05, -0.25, 0.3, 0.5, -0.6, 0.6, 0.18, 0.42, 0.22], // followed through, low on the left
    [0.72, -0.12, -0.3, 0.3, 0.3, 0.85, 0.35, 0.2, 0.12, 0.05], // brought back up
  ],
  [-1]: [
    [0.18, 0.2, 0.22, 0.25, 0.35, 0.7, -0.6, 0.2, 0.42, -0.08],
    [0.3, 0.06, -0.1, 0.4, -0.25, 0.1, 1, 0.18, -0.08, 0.16],
    [0.46, 0.07, -0.25, 0.28, -0.5, -0.6, 0.6, 0.18, -0.42, 0.22],
    [0.72, -0.1, -0.3, 0.3, 0.3, 0.85, 0.35, 0.2, -0.12, 0.05],
  ],
};
// each swing's plane (the pick points the way the head travels in it)
const PICK_PLANES = {};
for (const side of [1, -1]) {
  const [w, h] = PICK_SWINGS[side];
  PICK_PLANES[side] = new THREE.Vector3(w[4], w[5], w[6]).normalize().cross(new THREE.Vector3(h[4], h[5], h[6]).normalize()).normalize();
}
const PICK_EASE = [smooth01, (t) => Math.pow(t, 1.7), (t) => 1 - (1 - t) * (1 - t), smooth01, smooth01];
function pickaxePose(s, side, sprint, bob, sway, swap) {
  // at rest (running bobs it a little; sprinting holds it lower and more forward; switching to it brings it up)
  const rx = -0.2 + sway * 0.5, ry = -0.3 - 0.03 * sprint + bob - swap * 0.45, rz = 0.25;
  const ux = -0.4, uy = 0.9 - 0.08 * sprint, uz = 0.2 + 0.08 * sprint, restSep = 0.25 - 0.04 * sprint;
  pick.R.set(rx, ry, rz);
  pick.U.set(ux, uy, uz).normalize();
  pick.sep = restSep;
  pick.twist = 0;
  pick.lean = 0;
  let swingWeight = 0;
  if (s >= 0) {
    const keys = PICK_SWINGS[side];
    let i = 0;
    while (i < keys.length && s > keys[i][0]) i++;
    const a = keys[i - 1], b = keys[i];
    const t0 = a ? a[0] : 0, t1 = b ? b[0] : 1, t = (s - t0) / (t1 - t0), e = PICK_EASE[i](clamp(t, 0, 1));
    const value = (k, rest) => lerp(a ? a[k] : rest, b ? b[k] : rest, e);
    pick.R.set(value(1, rx), value(2, ry), value(3, rz));
    _pickA.set(value(4, ux), value(5, uy), value(6, uz));
    pick.U.copy(_pickA).normalize();
    // (the top hand slides back up the handle only at the very end)
    pick.sep = b ? value(7, restSep) : lerp(a[7], restSep, e * e);
    pick.twist = value(8, 0);
    pick.lean = value(9, 0);
    swingWeight = s < 0.18 ? smooth01(s / 0.18) : s < 0.46 ? 1 : 1 - smooth01((s - 0.46) / 0.54);
  }
  // the pick: forward (a little up) at rest; in a swing, the way the head travels
  pick.P.set(0, 0.25, 1).normalize();
  if (swingWeight > 0) pick.P.lerp(_pickB.crossVectors(PICK_PLANES[side], pick.U).normalize(), swingWeight);
  pick.P.addScaledVector(pick.U, -pick.P.dot(pick.U));
  if (pick.P.lengthSq() < 1e-6) pick.P.set(0, 0, 1).addScaledVector(pick.U, -pick.U.z);
  pick.P.normalize();
}

// Only the swing history belongs to the individual character.
export function posePickaxe(rig, a, s, sprint, bob, sway, swap) {
  if (s >= 0 && !(a.swingPrev >= 0 && s >= a.swingPrev - 0.05)) a.swingSide = a.swingSide === 1 ? -1 : 1;
  a.swingPrev = s;
  pickaxePose(s, a.swingSide || 1, sprint, bob, sway, swap);
  // the handle (model +y) along U, the pick (+z) along P, the right hand's grip on R
  _pickX.crossVectors(pick.U, pick.P);
  _pickM.makeBasis(_pickX, pick.U, pick.P);
  rig.mount.quaternion.setFromRotationMatrix(_pickM);
  rig.mount.position.copy(pick.R).addScaledVector(pick.U, -PICK_GRIP_Y * rig.mount.scale.y);
  rig.spine.rotation.y += pick.twist;
  rig.spine.rotation.x += pick.lean;
  rig.head.rotation.y -= pick.twist * 0.85;
  rig.head.rotation.x -= pick.lean * 0.6;
  return pick;
}
