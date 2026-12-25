import { lookKind } from '../graphics/look/materials.js';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TAU } from '../core/math.js';

/* =====================================================================
   Rigged characters (hips → legs, spine → head / arms / weapon)
   ===================================================================== */
/* Body proportions follow the player model ("Adventurer", Quaternius, CC0 — public/models/adventurer.glb),
   measured from its bind pose (model units) and scaled by MODEL_SCALE to game units. The procedural rig below
   is sized like the model, animates as before, and its pose is copied onto the model's skeleton every frame. */
const MODEL_SCALE = 1.78;
const LEG_UP = 0.433 * MODEL_SCALE, LEG_LOW = 0.51 * MODEL_SCALE, FOOT = 0.023 * MODEL_SCALE, HIP_REST = LEG_UP + LEG_LOW + FOOT;
const ARM_UP = 0.181 * MODEL_SCALE, ARM_LOW = 0.234 * MODEL_SCALE; // the arm IK places the wrist; see placeSkinHands
const MODEL_HIP_Z = 0.045;
const HIP_SIDE = 0.121 * MODEL_SCALE, SPINE_UP = 0.035 * MODEL_SCALE, HEAD_UP = 0.588 * MODEL_SCALE;
const SHOULDER = new THREE.Vector3(0.153 * MODEL_SCALE, 0.433 * MODEL_SCALE, 0.015 * MODEL_SCALE);
const AIM_PIVOT_Y = 0.39 * MODEL_SCALE;
const HAND_REACH = 0.72; // weapons are held closer to the body than before: the model's arms are short
const WEAPON_HELD_SCALE = 0.82;
const GLIDER_Y = 3.38; // glider handles above the feet (hands reach up to them)
const GLIDER_AUTO_HEIGHT = 55; // skydiving: the glider opens by itself this high above the ground (or a roof)
const GLIDER_CLOSE_HEIGHT = 90; // gliding: above this (ground or roof) Space folds the glider back into skydiving
const GLIDER_FALL_SPEED = 4.6; // gliding: metres a second straight down (was 3.7)
const DOWN = new THREE.Vector3(0, -1, 0);
const cg = {
  pelvis: new THREE.BoxGeometry(0.8, 0.34, 0.5),
  thigh: new THREE.CylinderGeometry(0.235, 0.2, LEG_UP, 12).translate(0, -LEG_UP / 2, 0),
  shin: new THREE.CylinderGeometry(0.195, 0.16, LEG_LOW, 12).translate(0, -LEG_LOW / 2, 0),
  torso: new THREE.CapsuleGeometry(0.37, 0.5, 6, 14).scale(1.0, 1, 0.7),
  neck: new THREE.CylinderGeometry(0.14, 0.16, 0.22, 10),
  skull: new THREE.SphereGeometry(0.33, 18, 14).scale(1, 1.08, 1),
  upperArm: new THREE.CylinderGeometry(0.16, 0.135, ARM_UP, 12).translate(0, -ARM_UP / 2, 0),
  foreArm: new THREE.CylinderGeometry(0.13, 0.105, ARM_LOW, 10).translate(0, -ARM_LOW / 2, 0),
  hitBody: new THREE.CylinderGeometry(0.7, 0.7, 3.2, 8),
  hitHead: new THREE.SphereGeometry(0.5, 8, 6),
};
const hitMaterial = new THREE.MeshBasicMaterial({ visible: false });
// A single soft footprint shared by the player, bots and remote characters.
// Fade to zero before the edge of the quad, even with linear filtering.
function makeShadowMap() {
  const size = 64;
  const pixels = new Uint8Array(size * size * 4).fill(255);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const r = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) / (size / 2);
      const alpha = 1 - THREE.MathUtils.smoothstep(r, 0, 0.97);
      pixels[(y * size + x) * 4 + 3] = Math.round(255 * alpha);
    }
  }
  const map = new THREE.DataTexture(pixels, size, size);
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}
const blobGeometry = new THREE.PlaneGeometry(1.9, 1.9).rotateX(-Math.PI / 2);
const blobMaterial = new THREE.MeshBasicMaterial({
  color: '#0a120c', map: makeShadowMap(), transparent: true, opacity: 0.2,
  depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
});
// every character part is baked into a few vertex-coloured meshes (one per bone) sharing this material:
// lots of detail, very few draw calls
const characterMaterial = lookKind(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.04 }), 'character');
const _bakeMatrix = new THREE.Matrix4(), _bakeEuler = new THREE.Euler(), _bakeQuat = new THREE.Quaternion(), _bakeScale = new THREE.Vector3(), _bakePos = new THREE.Vector3();
/** parts: [geometry, color, x, y, z, rx, ry, rz, sx, sy, sz] → one merged, vertex-coloured geometry */
function bakeParts(parts) {
  const color = new THREE.Color();
  const geometries = parts.map(([source, hex, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1]) => {
    const geometry = (source.index ? source.toNonIndexed() : source.clone());
    geometry.deleteAttribute('uv');
    _bakeMatrix.compose(_bakePos.set(x, y, z), _bakeQuat.setFromEuler(_bakeEuler.set(rx, ry, rz)), _bakeScale.set(sx, sy, sz));
    geometry.applyMatrix4(_bakeMatrix);
    color.set(hex);
    const count = geometry.attributes.position.count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) { colors[i * 3] = color.r; colors[i * 3 + 1] = color.g; colors[i * 3 + 2] = color.b; }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geometry;
  });
  return mergeGeometries(geometries);
}
const shade = (hex, k) => `#${new THREE.Color(hex).multiplyScalar(k).getHexString()}`;
/* Everyday "default" outfits in the spirit of the early battle-royale look: tees, hoodies, jackets,
   jeans and sneakers, bare hands, real haircuts. Every outfit is just data; bakeCharacter turns it into meshes. */
const DEFAULT_SKINS = [
  { top: 'tee', topC: '#2f6db5', topC2: '#f2f2f2', legs: 'jeans', legC: '#3b4f72', shoes: 'sneakers', shoeC: '#d9433a', skin: '#e2b08a', hair: 'sidepart', hairC: '#4a2f1e' },
  { top: 'hoodie', topC: '#d0573a', topC2: '#f4e9d8', legs: 'joggers', legC: '#3a3d44', shoes: 'sneakers', shoeC: '#f0f0f0', skin: '#8d5a3b', hair: 'buzz', hairC: '#1d1410' },
  { top: 'jacket', topC: '#3e4b3a', topC2: '#d9c9a3', legs: 'cargo', legC: '#6b6b4e', shoes: 'boots', shoeC: '#5a3c26', skin: '#f0c7a2', hair: 'ponytail', hairC: '#b5793e' },
  { top: 'sweater', topC: '#7b3f6e', topC2: '#f2c94c', legs: 'jeans', legC: '#2e3b55', shoes: 'sneakers', shoeC: '#2b2b2b', skin: '#c68a5f', hair: 'curly', hairC: '#24180f', head: 'headband', headC: '#f2c94c' },
  { top: 'vest', topC: '#e0a13a', topC2: '#5b7fa6', legs: 'cargo', legC: '#4b4a3e', shoes: 'boots', shoeC: '#3d2d22', skin: '#e8bd98', hair: 'crop', hairC: '#6a4a2a', beard: true },
  { top: 'tee', topC: '#2c9a7a', topC2: '#ffd34d', legs: 'joggers', legC: '#24303a', shoes: 'sneakers', shoeC: '#ffd34d', skin: '#6e4530', hair: 'bun', hairC: '#120c08', head: 'none' },
  { top: 'hoodie', topC: '#4a4f9a', topC2: '#e9e9f5', legs: 'jeans', legC: '#33405e', shoes: 'sneakers', shoeC: '#e9e9f5', skin: '#f2cba8', hair: 'crop', hairC: '#d8b26a', head: 'beanie', headC: '#c74a3a' },
  { top: 'jacket', topC: '#8a2e2e', topC2: '#2b2b2b', legs: 'jeans', legC: '#262b35', shoes: 'boots', shoeC: '#2b211b', skin: '#b67b52', hair: 'sidepart', hairC: '#1d1410', beard: true },
  { top: 'sweater', topC: '#3f7d5a', topC2: '#efe6d0', legs: 'cargo', legC: '#806a4c', shoes: 'sneakers', shoeC: '#efe6d0', skin: '#dcaa82', hair: 'ponytail', hairC: '#2a1c12', head: 'cap', headC: '#2f6db5' },
  { top: 'tee', topC: '#e9e4d8', topC2: '#d0573a', legs: 'cargo', legC: '#4e5a3f', shoes: 'boots', shoeC: '#5a3c26', skin: '#9a6644', hair: 'buzz', hairC: '#1d1410', head: 'cap', headC: '#3e4b3a' },
  { top: 'vest', topC: '#2f3e4f', topC2: '#c9583f', legs: 'joggers', legC: '#5c5c66', shoes: 'sneakers', shoeC: '#c9583f', skin: '#f0c7a2', hair: 'bun', hairC: '#7a3b22' },
  { top: 'hoodie', topC: '#6a7a3e', topC2: '#efe6d0', legs: 'cargo', legC: '#3b3a33', shoes: 'boots', shoeC: '#3d2d22', skin: '#d6a07a', hair: 'curly', hairC: '#5a3a24', beard: true },
];
const characterParts = new Map(); // outfit → baked geometries, shared by everyone wearing it

function bakeCharacter(outfit) {
  const key = JSON.stringify(outfit);
  if (characterParts.has(key)) return characterParts.get(key);
  const o = { head: 'none', beard: false, ...outfit };
  const c = {
    top: o.topC, top2: o.topC2, topDark: shade(o.topC, 0.72), legs: o.legC, legsDark: shade(o.legC, 0.72), legsLight: shade(o.legC, 1.25),
    skin: o.skin, skinDark: shade(o.skin, 0.8), shoe: o.shoeC, sole: o.shoes === 'boots' ? '#1f1a16' : '#f4f2ea', lace: o.shoes === 'boots' ? '#c8a26a' : '#f4f2ea',
    hair: o.hairC, eye: '#fbfaf4', pupil: '#2a2420', iris: '#5a3c28', brow: shade(o.hairC, 0.85), lips: shade(o.skin, 0.62),
    belt: '#2c241e', metal: '#c9c1a4', white: '#f2f0e8',
  };
  const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const S = (r, ws = 12, hs = 9) => new THREE.SphereGeometry(r, ws, hs);
  const C = (rt, rb, h, seg = 12) => new THREE.CylinderGeometry(rt, rb, h, seg);
  const cap = (r, frac = 0.5, ws = 18) => new THREE.SphereGeometry(r, ws, 10, 0, TAU, 0, Math.PI * frac);
  const out = { style: o.head };
  const longSleeves = o.top !== 'tee' && o.top !== 'vest';

  // --- legs: jeans (belt, rolled cuffs), cargo pants (side pockets), joggers (elastic cuffs) ---
  const hips = [[B(0.78, 0.34, 0.48), c.legs]];
  if (o.legs !== 'joggers') hips.push([B(0.8, 0.09, 0.5), c.belt, 0, 0.13, 0], [B(0.13, 0.09, 0.03), c.metal, 0, 0.13, 0.255]);
  else hips.push([B(0.8, 0.08, 0.5), c.legsDark, 0, 0.14, 0]);
  out.hips = bakeParts(hips);
  out.thigh = [-1, 1].map((side) => {
    const parts = [[new THREE.CylinderGeometry(0.225, o.legs === 'joggers' ? 0.17 : 0.19, LEG_UP, 12).translate(0, -LEG_UP / 2, 0), c.legs]];
    if (o.legs === 'cargo') parts.push([B(0.08, 0.26, 0.24), c.legsDark, side * 0.2, -0.44, 0.01], [B(0.09, 0.05, 0.25), c.legsDark, side * 0.2, -0.3, 0.01]);
    if (o.legs === 'jeans') parts.push([B(0.02, LEG_UP * 0.9, 0.02), c.legsLight, side * 0.205, -LEG_UP / 2, 0]); // outer seam
    return bakeParts(parts);
  });
  const shin = [[new THREE.CylinderGeometry(o.legs === 'joggers' ? 0.17 : 0.19, o.legs === 'joggers' ? 0.13 : 0.165, LEG_LOW, 12).translate(0, -LEG_LOW / 2, 0), c.legs]];
  if (o.legs === 'jeans') shin.push([C(0.18, 0.18, 0.1, 12), c.legsLight, 0, -LEG_LOW + 0.12, 0]); // rolled cuff
  if (o.legs === 'joggers') shin.push([C(0.14, 0.14, 0.1, 12), c.legsDark, 0, -LEG_LOW + 0.1, 0]);
  if (o.shoes === 'boots') {
    shin.push(
      [C(0.19, 0.2, 0.28, 12), c.shoe, 0, -LEG_LOW + 0.05, 0.02],
      [B(0.34, 0.26, 0.56), c.shoe, 0, -LEG_LOW - 0.04, 0.1],
      [B(0.36, 0.08, 0.6), c.sole, 0, -LEG_LOW - 0.17, 0.1],
      [B(0.05, 0.22, 0.03), c.lace, 0, -LEG_LOW + 0.04, 0.2],
    );
  } else {
    shin.push(
      [B(0.32, 0.22, 0.52), c.shoe, 0, -LEG_LOW - 0.05, 0.1],
      [S(0.16, 12, 8), c.shoe, 0, -LEG_LOW - 0.06, 0.33, 0, 0, 0, 1, 0.7, 1],
      [B(0.34, 0.09, 0.62), c.sole, 0, -LEG_LOW - 0.17, 0.11],
      [B(0.14, 0.04, 0.2), c.lace, 0, -LEG_LOW + 0.07, 0.2, 0.35],
      [B(0.33, 0.05, 0.06), c.sole, 0, -LEG_LOW - 0.04, -0.16], // heel tab
    );
  }
  out.shin = bakeParts(shin);

  // --- upper body ---
  const spine = [
    [new THREE.CapsuleGeometry(0.36, 0.48, 6, 16).scale(1, 1, 0.66), c.top, 0, 0.6, 0],
    [cg.neck, c.skin, 0, 1.12, 0],
    [S(0.165, 12, 8), longSleeves ? c.top : c.top, -0.5, 1.03, 0, 0, 0, 0, 1.05, 0.85, 1.05],
    [S(0.165, 12, 8), longSleeves ? c.top : c.top, 0.5, 1.03, 0, 0, 0, 0, 1.05, 0.85, 1.05],
  ];
  if (o.top === 'tee') {
    spine.push(
      [C(0.17, 0.2, 0.06, 14), c.topDark, 0, 1.03, 0.01], // crew neck
      [B(0.42, 0.2, 0.04), c.top2, 0, 0.78, 0.245], // chest print
      [B(0.2, 0.08, 0.042), c.topDark, 0, 0.78, 0.25],
      [B(0.74, 0.07, 0.5), c.topDark, 0, 0.18, 0], // hem
    );
  } else if (o.top === 'hoodie') {
    spine.push(
      [new THREE.TorusGeometry(0.22, 0.09, 8, 16).rotateX(Math.PI / 2 - 0.4), c.topDark, 0, 1.05, -0.09], // hood down
      [B(0.46, 0.22, 0.05), c.topDark, 0, 0.36, 0.24], // pouch pocket
      [B(0.025, 0.2, 0.025), c.top2, -0.07, 0.9, 0.25], // drawstrings
      [B(0.025, 0.2, 0.025), c.top2, 0.07, 0.9, 0.25],
      [B(0.22, 0.1, 0.04), c.top2, 0, 0.7, 0.25], // small logo
      [B(0.75, 0.09, 0.51), c.topDark, 0, 0.18, 0],
    );
  } else if (o.top === 'jacket') {
    spine.push(
      [B(0.2, 0.62, 0.05), c.top2, 0, 0.66, 0.235], // shirt under the open jacket
      [B(0.05, 0.62, 0.05), c.topDark, -0.11, 0.66, 0.245],
      [B(0.05, 0.62, 0.05), c.topDark, 0.11, 0.66, 0.245],
      [B(0.16, 0.2, 0.05), c.topDark, -0.17, 1.0, 0.2, 0.3, 0, -0.35], // collar flaps
      [B(0.16, 0.2, 0.05), c.topDark, 0.17, 1.0, 0.2, 0.3, 0, 0.35],
      [B(0.14, 0.1, 0.05), c.topDark, -0.24, 0.4, 0.23], // pockets
      [B(0.14, 0.1, 0.05), c.topDark, 0.24, 0.4, 0.23],
    );
  } else if (o.top === 'sweater') {
    spine.push(
      [C(0.18, 0.21, 0.09, 14), c.topDark, 0, 1.03, 0.01],
      [B(0.75, 0.12, 0.51), c.top2, 0, 0.82, 0], // chest band
      [B(0.75, 0.04, 0.51), c.topDark, 0, 0.74, 0],
      [B(0.75, 0.1, 0.51), c.topDark, 0, 0.19, 0], // ribbed hem
    );
  } else {
    // puffer vest over a long-sleeve top (top2)
    spine.push(
      [C(0.19, 0.22, 0.14, 14), c.top, 0, 1.02, 0.0],
      [B(0.035, 0.66, 0.03), c.metal, 0, 0.64, 0.255],
      [new THREE.CapsuleGeometry(0.375, 0.02, 4, 16).scale(1, 0.18, 0.69), c.topDark, 0, 0.42, 0], // quilting
      [new THREE.CapsuleGeometry(0.375, 0.02, 4, 16).scale(1, 0.18, 0.69), c.topDark, 0, 0.66, 0],
      [new THREE.CapsuleGeometry(0.375, 0.02, 4, 16).scale(1, 0.18, 0.69), c.topDark, 0, 0.9, 0],
    );
  }
  out.spine = bakeParts(spine);

  // --- head: face, ears, hair, beard, headwear ---
  const head = [
    [cg.skull, c.skin, 0, 0.28, 0],
    [S(0.07, 8, 6), c.skin, -0.32, 0.27, 0, 0, 0, 0, 0.6, 1, 1],
    [S(0.07, 8, 6), c.skin, 0.32, 0.27, 0, 0, 0, 0, 0.6, 1, 1],
    [S(0.064, 10, 8), c.eye, -0.115, 0.31, 0.272, 0, 0, 0, 1, 0.95, 0.7],
    [S(0.064, 10, 8), c.eye, 0.115, 0.31, 0.272, 0, 0, 0, 1, 0.95, 0.7],
    [S(0.038, 8, 6), c.iris, -0.112, 0.307, 0.31],
    [S(0.038, 8, 6), c.iris, 0.112, 0.307, 0.31],
    [S(0.02, 6, 4), c.pupil, -0.112, 0.307, 0.343],
    [S(0.02, 6, 4), c.pupil, 0.112, 0.307, 0.343],
    [B(0.14, 0.035, 0.04), c.brow, -0.12, 0.395, 0.3, 0, 0, -0.1],
    [B(0.14, 0.035, 0.04), c.brow, 0.12, 0.395, 0.3, 0, 0, 0.1],
    [B(0.075, 0.12, 0.08), c.skinDark, 0, 0.245, 0.325, -0.15],
    [B(0.15, 0.03, 0.03), c.lips, 0, 0.15, 0.305],
  ];
  if (o.beard) head.push([B(0.5, 0.2, 0.2), c.hair, 0, 0.11, 0.17], [B(0.2, 0.05, 0.05), c.hair, 0, 0.19, 0.31]);
  const hairCap = (frac, r = 0.355) => [cap(r, frac), c.hair, 0, 0.3, -0.015];
  if (o.hair === 'buzz') head.push([cap(0.338, 0.42), c.hair, 0, 0.3, 0]);
  else if (o.hair === 'crop') head.push(hairCap(0.47), [B(0.46, 0.09, 0.14), c.hair, 0, 0.5, 0.25, 0.4]);
  else if (o.hair === 'sidepart') head.push(hairCap(0.5), [B(0.42, 0.13, 0.18), c.hair, 0.06, 0.52, 0.24, 0.45, 0, -0.18], [B(0.6, 0.26, 0.3), c.hair, 0, 0.26, -0.17]);
  else if (o.hair === 'bun') head.push(hairCap(0.5), [S(0.14, 10, 8), c.hair, 0, 0.62, -0.18], [B(0.6, 0.28, 0.3), c.hair, 0, 0.24, -0.16]);
  else if (o.hair === 'ponytail') head.push(hairCap(0.52), [C(0.07, 0.04, 0.5, 8), c.hair, 0, 0.18, -0.36, 0.35], [B(0.6, 0.28, 0.28), c.hair, 0, 0.25, -0.17]);
  else if (o.hair === 'curly') {
    head.push(hairCap(0.5, 0.37));
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * TAU;
      head.push([S(0.12, 8, 6), c.hair, Math.cos(a) * 0.24, 0.55 + Math.sin(i * 2.1) * 0.04, Math.sin(a) * 0.22 - 0.03]);
    }
  }
  if (o.head === 'cap') head.push([cap(0.37, 0.5), o.headC, 0, 0.33, 0], [B(0.42, 0.04, 0.32), shade(o.headC, 0.8), 0, 0.37, 0.4, -0.1], [S(0.04, 6, 4), shade(o.headC, 0.8), 0, 0.7, 0]);
  if (o.head === 'beanie') head.push([cap(0.37, 0.5), o.headC, 0, 0.37, 0, 0, 0, 0, 1, 1.12, 1], [C(0.375, 0.375, 0.13, 16), shade(o.headC, 0.78), 0, 0.43, 0]);
  if (o.head === 'headband') head.push([C(0.345, 0.345, 0.08, 18), o.headC, 0, 0.47, 0]);
  out.head = bakeParts(head);

  // --- arms: long sleeves, or short sleeves and bare forearms; bare hands ---
  out.upperArm = bakeParts(longSleeves
    ? [[cg.upperArm, c.top]]
    : o.top === 'vest'
      ? [[cg.upperArm, c.top2]]
      : [[new THREE.CylinderGeometry(0.165, 0.15, 0.3, 12).translate(0, -0.15, 0), c.top], [new THREE.CylinderGeometry(0.14, 0.13, ARM_UP - 0.25, 10).translate(0, -0.25 - (ARM_UP - 0.25) / 2, 0), c.skin]]);
  out.lowerArm = [-1, 1].map((side) => {
    const sleeve = longSleeves ? c.top : o.top === 'vest' ? c.top2 : c.skin;
    const parts = [[cg.foreArm, sleeve]];
    if (sleeve !== c.skin) parts.push([C(0.12, 0.125, 0.09, 10), shade(sleeve, 0.78), 0, -ARM_LOW + 0.06, 0]);
    parts.push(
      [S(0.105, 10, 8), c.skin, 0, -ARM_LOW - 0.06, 0.02, 0, 0, 0, 0.95, 1.15, 0.8],
      [B(0.17, 0.1, 0.17), c.skin, 0, -ARM_LOW - 0.15, 0.04, 0.3], // fingers
      [B(0.06, 0.11, 0.06), c.skin, -side * 0.1, -ARM_LOW - 0.07, 0.08], // thumb
    );
    return bakeParts(parts);
  });
  characterParts.set(key, out);
  return out;
}

export { MODEL_SCALE, LEG_UP, LEG_LOW, FOOT, HIP_REST, ARM_UP, ARM_LOW, MODEL_HIP_Z, HIP_SIDE, SPINE_UP, HEAD_UP, SHOULDER, AIM_PIVOT_Y, HAND_REACH, WEAPON_HELD_SCALE, GLIDER_Y, GLIDER_AUTO_HEIGHT, GLIDER_CLOSE_HEIGHT, GLIDER_FALL_SPEED, DOWN, cg, hitMaterial, blobGeometry, blobMaterial, characterMaterial, bakeParts, shade, DEFAULT_SKINS, bakeCharacter };
