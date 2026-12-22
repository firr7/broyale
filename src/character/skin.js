import { loadBinary } from '../core/assets.js';
import * as THREE from 'three';
import { lookKind } from '../graphics/look/materials.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { MODEL_SCALE, HIP_REST, MODEL_HIP_Z, DOWN } from './body.js';

/* =====================================================================
   Player model: "Adventurer" by Quaternius (CC0), public/models/adventurer.glb.
   Each character gets its own copy; every frame the pose of the procedural rig (hips, legs, spine, head, arms)
   is copied onto the model's skeleton, so all the existing animation — running, aiming, reloading, pickaxe,
   gliding, crouching — drives the model.
   ===================================================================== */
const allCharacters = [];
let playerModel = null, playerModelFailed = false;
const PLAYER_MODEL_URL = './models/adventurer.glb';
const UP = new THREE.Vector3(0, 1, 0);
// rig part → model bone. side 0 is the right side (the rig's arms[0] / legs[0] sit at -x)
// (three.js drops the dots from node names: "UpperArm.R" arrives as "UpperArmR")
const SKIN_ROLES = {
  Body: 'hips', Abdomen: 'spine', Head: 'head',
  UpperArmR: 'upper0', LowerArmR: 'lower0', UpperArmL: 'upper1', LowerArmL: 'lower1',
  UpperLegR: 'thigh0', LowerLegR: 'shin0', UpperLegL: 'thigh1', LowerLegL: 'shin1',
  FootR: 'foot0', FootL: 'foot1', WristR: 'wrist0', WristL: 'wrist1',
};
const boneKey = (name) => name.replace(/[.\s]/g, '');
// a few outfit colours so twenty copies of the same figure can be told apart (variant 0 = the original)
const OUTFIT_VARIANTS = [
  null,
  { Green: '#3f6fb3', LightGreen: '#79a6e0', Brown: '#4a4f5c' },
  { Green: '#b0493a', LightGreen: '#e08a6a', Brown: '#5a4636' },
  { Green: '#7a4fb0', LightGreen: '#b18be0', Brown: '#3c3a48' },
  { Green: '#c9962e', LightGreen: '#ecc66a', Brown: '#5b4a33' },
  { Green: '#2f8f86', LightGreen: '#69c9be', Brown: '#3f4a48' },
  { Green: '#5d6b3a', LightGreen: '#97a85e', Brown: '#4b3b2a' },
  { Green: '#a33f78', LightGreen: '#df7fb4', Brown: '#463848' },
];
const variantMaterials = new Map();

function preparePlayerModel(scene, animations = []) {
  let skinned = null;
  scene.traverse((o) => { if (o.isSkinnedMesh && !skinned) skinned = o; });
  if (!skinned) throw new Error('no skinned mesh in the player model');
  scene.updateMatrixWorld(true);
  const bones = skinned.skeleton.bones;
  // bind pose (T-pose) of every bone in model space
  const bind = bones.map((bone, i) => new THREE.Matrix4().copy(skinned.bindMatrix).multiply(skinned.skeleton.boneInverses[i].clone().invert()));
  const index = new Map(bones.map((b, i) => [b, i]));
  const depth = (b) => { let d = 0; while (b.parent && index.has(b.parent)) { d++; b = b.parent; } return d; };
  // parents first; the feet last of all: they hang from the root in this model but sit at the end of the shins, so they
  // need this frame's shins (before, they followed a frame behind and slipped)
  const late = (b) => depth(b) + (/^Foot/.test(b.name) ? 100 : 0);
  const order = bones.map((b, i) => i).sort((a, b) => late(bones[a]) - late(bones[b]));
  const meta = bones.map((bone, i) => {
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
    bind[i].decompose(p, q, sc);
    const parent = index.has(bone.parent) ? index.get(bone.parent) : -1;
    const key = boneKey(bone.name);
    // how far each finger bone bends for a fist (radians). The first bone of each finger is the whole palm in this
    // model (12 of its 19 cm), so it barely bends; the two phalanges close round the grip.
    const finger = /^(Index|Middle|Ring|Pinky)([123])[LR]$/.exec(key), thumb = /^Thumb([123])[LR]$/.exec(key);
    const curl = finger ? [0.18, 1.5, 1.3][finger[2] - 1] : thumb ? [0.3, 0.55, 0.5][thumb[1] - 1] : 0;
    const fingerBone = /^(Index|Middle|Ring|Pinky|Thumb)\d[LR]$/.test(key);
    return { name: key, parent, restP: p, restQ: q, role: SKIN_ROLES[key] || null, curl, finger: fingerBone, side: key.endsWith('L') ? 1 : 0 };
  });
  // what lies above the root bone (the armature node), in model space
  const rootBone = bones[order[0]];
  const above = new THREE.Matrix4();
  if (rootBone.parent) above.copy(rootBone.parent.matrixWorld).premultiply(new THREE.Matrix4().copy(scene.matrixWorld).invert());
  const abovePos = new THREE.Vector3(), aboveQuat = new THREE.Quaternion();
  above.decompose(abovePos, aboveQuat, new THREE.Vector3());
  for (const m of meta) {
    const restDir = UP.clone().applyQuaternion(m.restQ);
    // rotation that brings the bone from the T-pose to the rig's rest pose (limbs hanging down, spine and head up)
    const target = /^(upper|lower|thigh|shin)/.test(m.role || '') ? DOWN : UP;
    m.align = m.role && m.role !== 'hips' && !m.role.startsWith('foot') && !m.role.startsWith('wrist') ? new THREE.Quaternion().setFromUnitVectors(restDir, target) : new THREE.Quaternion();
    if (m.parent >= 0) {
      const pm = meta[m.parent];
      m.localQ = pm.restQ.clone().invert().multiply(m.restQ);
      m.localP = m.restP.clone().sub(pm.restP).applyQuaternion(pm.restQ.clone().invert());
    }
    if (m.curl) m.handSide = m.name.endsWith('R') ? 0 : 1; // fingers: curled at run time, depending on what the hand does
  }
  // ankle offset from the shin bone (the feet are not children of the legs in this rig)
  for (const side of ['L', 'R']) {
    const shin = meta.find((m) => m.name === `LowerLeg${side}`), foot = meta.find((m) => m.name === `Foot${side}`);
    if (shin && foot) foot.fromShin = foot.restP.clone().sub(shin.restP).applyQuaternion(shin.restQ.clone().invert()), foot.shin = meta.indexOf(shin);
  }
  scene.traverse((o) => {
    if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; for (const m of [o.material].flat()) lookKind(m, 'character'); }
  });
  // Hand poses made by the model's artist: the closed fist of its "Idle_Sword" animation (right hand round a handle,
  // mirrored for the left) and the relaxed hands of "Idle". Fingers are posed from these instead of being bent by code.
  const gripCenter = [new THREE.Vector3(0, 0.118, -0.036), new THREE.Vector3(0, 0.118, -0.036)];
  const swordClip = THREE.AnimationClip.findByName(animations, 'Idle_Sword'), idleClip = THREE.AnimationClip.findByName(animations, 'Idle');
  if (swordClip && idleClip) {
    const mixer = new THREE.AnimationMixer(scene);
    const sample = (clip, t) => {
      mixer.stopAllAction();
      mixer.clipAction(clip).reset().play();
      mixer.setTime(t);
      return bones.map((b) => b.quaternion.clone());
    };
    const fist = sample(swordClip, 0.5), relax = sample(idleClip, 0.5);
    mixer.stopAllAction();
    meta.forEach((m, i) => {
      if (!m.finger) return;
      m.relax = relax[i];
      if (m.side === 0) m.fist = fist[i];
      else {
        // mirror the right fist: this rig's left/right bones mirror as (x, -y, -z, w)
        const r = meta.findIndex((x) => x.name === m.name.slice(0, -1) + 'R');
        const q = fist[r];
        m.fist = new THREE.Quaternion(q.x, -q.y, -q.z, q.w);
      }
    });
    // where a handle sits in that fist: middle of the loop the curled fingers make (wrist space, model units)
    for (let side = 0; side < 2; side++) {
      const S = side ? 'L' : 'R';
      const pts = [];
      for (const f of ['Index', 'Middle', 'Ring', 'Pinky']) {
        const pos = new THREE.Vector3(), rot = new THREE.Quaternion();
        for (let k = 1; k <= 4; k++) {
          const i = meta.findIndex((x) => x.name === `${f}${k}${S}`);
          if (i < 0) break;
          pos.add(meta[i].localP.clone().applyQuaternion(rot));
          if (k >= 2) pts.push(pos.clone());
          if (k === 2) pts.push(pos.clone().multiplyScalar(0.7)); // the palm side of the loop
          if (meta[i].fist) rot.multiply(meta[i].fist);
        }
      }
      if (pts.length) gripCenter[side].set(0, 0, 0).add(pts.reduce((a, b) => a.add(b), new THREE.Vector3()).divideScalar(pts.length));
    }
  }
  // forearm: rig orientation → bone orientation (align · rest), per side
  const forearmAlign = ['LowerArmR', 'LowerArmL'].map((n) => { const m = meta.find((x) => x.name === n); return m.align.clone().multiply(m.restQ); });
  // Measure the actual bind pose once. The baked fallback has slightly
  // different proportions, which matters when both fists share one shaft.
  const rest = name => meta.find(m => m.name === name).restP;
  const hip = rest('Body').clone().multiplyScalar(MODEL_SCALE);
  const abdomen = rest('Abdomen').clone().sub(rest('Body')).multiplyScalar(MODEL_SCALE);
  const spineAlign = meta.find(m => m.role === 'spine').align;
  const arms = ['R', 'L'].map(side => {
    const shoulder = rest('UpperArm' + side), elbow = rest('LowerArm' + side);
    return {
      shoulder: shoulder.clone().sub(rest('Abdomen')).applyQuaternion(spineAlign).multiplyScalar(MODEL_SCALE),
      upper: shoulder.distanceTo(elbow) * MODEL_SCALE,
      lower: elbow.distanceTo(rest('Wrist' + side)) * MODEL_SCALE,
    };
  });
  return { scene, meta, order, aboveQuat, abovePos, boneNames: bones.map(b => b.name), align: forearmAlign, gripCenter, hip, abdomen, arms };
}

function variantMaterial(material, variant) {
  const colors = OUTFIT_VARIANTS[variant];
  if (!colors || !colors[material.name]) return material;
  const key = `${material.name}:${variant}`;
  if (!variantMaterials.has(key)) {
    const m = material.clone();
    m.color.set(colors[material.name]);
    variantMaterials.set(key, m);
  }
  return variantMaterials.get(key);
}

function dressCharacter(char) {
  if (char.userData.skin) return;
  const model = cloneSkinned(playerModel.scene);
  model.scale.setScalar(MODEL_SCALE);
  model.position.z = -MODEL_HIP_Z * MODEL_SCALE; // the model's hips and spine sit 4.5 cm forward of its origin: line them up with the rig
  const variant = char.userData.variant % OUTFIT_VARIANTS.length;
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.material = Array.isArray(o.material) ? o.material.map((m) => variantMaterial(m, variant)) : variantMaterial(o.material, variant);
  });
  const byName = new Map();
  model.traverse((o) => { if (o.isBone) byName.set(o.name, o); });
  char.add(model);
  char.userData.skin = { model, bones: playerModel.boneNames.map((n) => byName.get(n)), pos: playerModel.meta.map(() => new THREE.Vector3()), quat: playerModel.meta.map(() => new THREE.Quaternion()) };
  for (const part of char.userData.bakedParts) part.visible = false;
  driveSkin(char);
}

/** Shadows only for characters close to the camera (50 players). */
function setCharacterShadow(char, on) {
  const skin = char.userData.skin;
  if (!skin || skin.shadow === on) return;
  skin.shadow = on;
  skin.model.traverse((o) => { if (o.isMesh) o.castShadow = on; });
}

function showBakedFigure(char) {
  for (const part of char.userData.bakedParts) part.visible = true;
}

const skQ = {};
for (const k of ['hips', 'spine', 'head', 'upper0', 'lower0', 'upper1', 'lower1', 'thigh0', 'shin0', 'thigh1', 'shin1']) skQ[k] = new THREE.Quaternion();
const skTmpQ = new THREE.Quaternion(), skInvQ = new THREE.Quaternion(), skTmpV = new THREE.Vector3();
const skMount = new THREE.Quaternion(), skFwd = new THREE.Vector3(), skUp = new THREE.Vector3(), skSide = new THREE.Vector3();
const skFinger = new THREE.Vector3(), skPalm = new THREE.Vector3(), skX = new THREE.Vector3(), skZ = new THREE.Vector3(), skBasis = new THREE.Matrix4();
const skWrist = [new THREE.Quaternion(), new THREE.Quaternion()];
const skAxis = new THREE.Vector3(), skA = new THREE.Vector3(), skB = new THREE.Vector3(), skTwist = new THREE.Quaternion();
const AXIS_X = new THREE.Vector3(1, 0, 0), AXIS_Z = new THREE.Vector3(0, 0, 1);
let fingerCurlSign = 1;
function setFingerCurl(sign) { fingerCurlSign = sign; }
const fingerAxis = new THREE.Vector3(1, 0, 0);
/**
 * Orientation of a hand (character space) from where its fingers point and which way its palm faces.
 * The model's hand bones run wrist → fingers along +Y with the palm on -Z (palms down in its T-pose: the artist's own
 * fist closes the fingers towards -Z).
 */
function handQuat(out, finger, palm) {
  skFinger.copy(finger).normalize();
  skZ.copy(palm).multiplyScalar(-1);
  skZ.addScaledVector(skFinger, -skZ.dot(skFinger));
  if (skZ.lengthSq() < 1e-6) skZ.set(0, 0, 1).addScaledVector(skFinger, -skFinger.z);
  skZ.normalize();
  skX.crossVectors(skFinger, skZ);
  skBasis.makeBasis(skX, skFinger, skZ);
  return out.setFromRotationMatrix(skBasis);
}
/** Where each hand's fingers point and its palm faces, for what it is doing. side 0 = right hand, 1 = left. */
function handTarget(rig, side, forearm, out, grip) {
  const mode = side ? rig.handL : rig.handR;
  const s = side ? 1 : -1; // the left hand is on the character's +x side
  if (mode === 'glide') {
    // fists round the glider's upright handles, palms towards each other
    skA.set(s * 0.25, 0.15, 1);
    skPalm.set(-s, 0, 0);
    return handQuat(out, skA, skPalm);
  }
  if (mode === 'grip') {
    // a fist round the grip or handle: knuckles forward (square to the grip, whatever way the weapon is turned on it),
    // palm against its right side
    skB.set(0, 0, 1).addScaledVector(skUp, -skUp.z); // forward, at right angles to the grip axis
    if (skB.lengthSq() < 1e-4) skB.copy(skFwd);
    skB.normalize();
    skPalm.crossVectors(skUp, skB);
    return handQuat(out, skB, skPalm);
  }
  // On the first frame after the model loads the IK goals may not exist yet.
  if (mode === 'pick' && grip) {
    // Roll each fist around the shaft independently of the blade. Use the
    // direction from a bent elbow to the grip as the wrist's neutral angle.
    skB.copy(grip).sub(rig.arms[side].shoulder);
    skB.x -= s * 0.24;
    skB.y += side ? 0.19 : 0.25;
    skB.z += 0.08;
    skB.applyQuaternion(skQ.spine);
    skB.addScaledVector(skUp, -0.84 * skB.dot(skUp));
    if (skB.lengthSq() < 1e-6) skB.copy(skFwd);
    skB.normalize();
    skPalm.crossVectors(skUp, skB).multiplyScalar(-s);
    return handQuat(out, skB, skPalm);
  }
  if (mode === 'fore') {
    // under the barrel, palm up, fingers wrapping round towards the right side
    skA.copy(skSide).multiplyScalar(-0.85).addScaledVector(skFwd, 0.55);
    skPalm.copy(skUp);
    return handQuat(out, skA, skPalm);
  }
  if (mode === 'side') {
    // holding an item from both sides, palms towards it
    skA.copy(skFwd).addScaledVector(skUp, -0.2);
    skPalm.copy(skSide).multiplyScalar(-s);
    return handQuat(out, skA, skPalm);
  }
  // relaxed: hand follows the forearm, palm towards the thigh
  skA.set(0, 1, 0).applyQuaternion(forearm);
  skPalm.set(-s, 0, -0.15);
  return handQuat(out, skA, skPalm);
}

function skinFrames(rig) {
  skQ.hips.copy(rig.hips.quaternion);
  skQ.spine.copy(skQ.hips).multiply(rig.spine.quaternion);
  // the held weapon's frame, in character space
  skMount.copy(skQ.spine).multiply(rig.aimPivot.quaternion).multiply(rig.mount.quaternion);
  skFwd.copy(AXIS_Z).applyQuaternion(skMount);
  skUp.set(0, 1, 0).applyQuaternion(skMount);
  skSide.copy(AXIS_X).applyQuaternion(skMount);
}
const skSpineInv = new THREE.Quaternion(), skOffset = new THREE.Vector3(), spineOffset = new THREE.Vector3();
/**
 * Before the arm IK: decide each holding hand's orientation, then move the IK target from the grip to where the wrist
 * must be so that the middle of the palm — not the wrist — closes round the grip.
 */
function placeSkinHands(char, targetR, targetL) {
  const { rig } = char.userData;
  skinFrames(rig);
  rig.handGoal ||= [new THREE.Quaternion(), new THREE.Quaternion()];
  skSpineInv.copy(skQ.spine).invert();
  if (rig.handR === 'pick') {
    // Locate the model's shoulder frame relative to the weapon's spine pivot.
    spineOffset.copy(playerModel.abdomen).sub(rig.spine.position).applyQuaternion(rig.hips.quaternion)
      .add(playerModel.hip).add(char.userData.skin.model.position);
    if (!rig.follow) spineOffset.x -= rig.hips.position.x;
    spineOffset.y -= HIP_REST;
    spineOffset.applyQuaternion(skSpineInv);
  }
  for (let side = 0; side < 2; side++) {
    const mode = side ? rig.handL : rig.handR;
    if (mode === 'relaxed') continue;
    const target = side ? targetL : targetR;
    handTarget(rig, side, null, rig.handGoal[side], target);
    skOffset.copy(playerModel.gripCenter[side]).multiplyScalar(MODEL_SCALE).applyQuaternion(rig.handGoal[side]).applyQuaternion(skSpineInv);
    target.sub(skOffset);
    if (mode === 'pick') {
      target.sub(spineOffset).sub(playerModel.arms[side].shoulder).add(rig.arms[side].shoulder);
    }
  }
}

/** Copy the rig's pose onto the model's skeleton (all in the character's own space, model units). */
function driveSkin(char, dt = 1 / 60) {
  const { rig } = char.userData;
  const { meta, order, aboveQuat, abovePos } = playerModel;
  const { bones, pos, quat } = char.userData.skin;
  skQ.hips.copy(rig.hips.quaternion);
  skQ.spine.copy(skQ.hips).multiply(rig.spine.quaternion);
  skQ.head.copy(skQ.spine).multiply(rig.head.quaternion);
  for (let i = 0; i < 2; i++) {
    skQ[`thigh${i}`].copy(skQ.hips).multiply(rig.legs[i].thigh.quaternion);
    skQ[`shin${i}`].copy(skQ[`thigh${i}`]).multiply(rig.legs[i].shin.quaternion);
    skQ[`upper${i}`].copy(skQ.spine).multiply(rig.arms[i].upper.quaternion);
    skQ[`lower${i}`].copy(skQ[`upper${i}`]).multiply(rig.arms[i].lower.quaternion);
  }
  const lift = (rig.hips.position.y - HIP_REST) / MODEL_SCALE;
  skinFrames(rig);
  const skin = char.userData.skin;
  const blend = 1 - Math.exp(-22 * dt);
  for (let side = 0; side < 2; side++) {
    const mode = side ? rig.handL : rig.handR;
    if (mode !== 'relaxed' && rig.handGoal) skWrist[side].copy(rig.handGoal[side]);
    else {
      // a free hand follows its forearm (same direction as the model's forearm will get)
      skTmpQ.copy(skQ[`lower${side}`]).multiply(playerModel.align[side]);
      handTarget(rig, side, skTmpQ, skWrist[side]);
    }
    if (!skin.hand) skin.hand = [skWrist[0].clone(), skWrist[1].clone()];
    // The IK offset already uses this frame's pick rotation. Blending it again opens the grip.
    skin.hand[side].slerp(skWrist[side], skin.handInit && mode !== 'pick' ? blend : 1);
  }
  skin.handInit = true;
  for (const i of order) {
    const m = meta[i];
    const p = pos[i], q = quat[i];
    if (m.parent < 0) {
      // root bone: back to its bind pose
      q.copy(m.restQ);
      p.copy(m.restP);
      skInvQ.copy(aboveQuat).invert();
      bones[i].quaternion.copy(skInvQ).multiply(q);
      bones[i].position.copy(skTmpV.copy(p).sub(abovePos).applyQuaternion(skInvQ));
      continue;
    }
    const pp = pos[m.parent], pq = quat[m.parent];
    if (m.role === 'hips') {
      q.copy(skQ.hips).multiply(m.restQ);
      p.copy(m.restP);
      p.y += lift;
      if (rig.follow) { p.x += rig.hips.position.x / MODEL_SCALE; p.z += rig.hips.position.z / MODEL_SCALE; }
    } else if (m.role && m.role.startsWith('foot')) {
      // the ankle sits at the end of the shin; the foot stays level
      const shin = m.shin;
      p.copy(m.fromShin).applyQuaternion(quat[shin]).add(pos[shin]);
      if (rig.legs[m.side].footQ) q.copy(rig.legs[m.side].footQ).multiply(m.restQ);
      else q.copy(skQ.hips).multiply(skTwist.setFromAxisAngle(AXIS_X, rig.legs[m.side].foot || 0)).multiply(m.restQ);
    } else if (m.finger && m.fist) {
      // fingers: the artist's fist round a grip, or the artist's relaxed hand when free
      const mode = m.side ? rig.handL : rig.handR;
      q.copy(pq).multiply(mode === 'relaxed' ? m.relax : m.fist);
      p.copy(m.localP).applyQuaternion(pq).add(pp);
    } else if (m.curl) {
      const mode = m.handSide ? rig.handL : rig.handR;
      skTwist.setFromAxisAngle(fingerAxis, m.curl * (mode === 'relaxed' ? 0.4 : 1) * fingerCurlSign);
      q.copy(pq).multiply(m.localQ).multiply(skTwist);
      p.copy(m.localP).applyQuaternion(pq).add(pp);
    } else if (m.role === 'wrist0' || m.role === 'wrist1') {
      const side = m.role === 'wrist0' ? 0 : 1;
      q.copy(skin.hand[side]);
      p.copy(m.localP).applyQuaternion(pq).add(pp);
    } else if (m.role) {
      q.copy(skQ[m.role]).multiply(m.align).multiply(m.restQ);
      if (m.role === 'lower0' || m.role === 'lower1') {
        // twist the forearm half-way towards the hand so the wrist doesn't wring
        const hand = skin.hand[m.role === 'lower0' ? 0 : 1];
        skAxis.set(0, 1, 0).applyQuaternion(q);
        skA.set(0, 0, 1).applyQuaternion(q);
        skB.set(0, 0, 1).applyQuaternion(hand);
        skA.addScaledVector(skAxis, -skA.dot(skAxis));
        skB.addScaledVector(skAxis, -skB.dot(skAxis));
        if (skA.lengthSq() > 1e-6 && skB.lengthSq() > 1e-6) {
          const angle = Math.atan2(skAxis.dot(skX.crossVectors(skA, skB)), skA.dot(skB));
          // Keep the forearm roll continuous when a chop crosses the ±π boundary.
          const pick = (m.role === 'lower0' ? rig.handR : rig.handL) === 'pick';
          q.premultiply(skTwist.setFromAxisAngle(skAxis, pick ? 0.65 * Math.sin(angle) : angle * 0.5));
        }
      }
      p.copy(m.localP).applyQuaternion(pq).add(pp);
    } else {
      q.copy(pq).multiply(m.localQ);
      p.copy(m.localP).applyQuaternion(pq).add(pp);
    }
    // to the bone's local space
    const bone = bones[i];
    skInvQ.copy(pq).invert();
    bone.quaternion.copy(skInvQ).multiply(q);
    bone.position.copy(skTmpV.copy(p).sub(pp).applyQuaternion(skInvQ));
  }
}

function playerModelFallback(error) {
  console.warn('Player model could not be loaded, using the built-in figure', error);
  playerModelFailed = true;
  for (const char of allCharacters) showBakedFigure(char);
}
function loadPlayerModel() {
  let url;
  try { url = new URL(PLAYER_MODEL_URL, document.baseURI).href; } catch (error) { playerModelFallback(error); return; }
  try { loadPlayerModelFrom(url); } catch (error) { playerModelFallback(error); }
}
function loadPlayerModelFrom(url) {
  loadBinary(url).then((data) => new Promise((resolve, reject) => new GLTFLoader().parse(data, '', resolve, reject))).then((gltf) => {
    try {
      playerModel = preparePlayerModel(gltf.scene, gltf.animations || []);
    } catch (error) {
      console.warn('Player model unusable, using the built-in figure', error);
      playerModelFailed = true;
      for (const char of allCharacters) showBakedFigure(char);
      return;
    }
    for (const char of allCharacters) dressCharacter(char);
  }).catch(playerModelFallback);
}

export { allCharacters, playerModel, playerModelFailed, UP, OUTFIT_VARIANTS, dressCharacter, setCharacterShadow, showBakedFigure, setFingerCurl, fingerAxis, placeSkinHands, driveSkin, loadPlayerModel };
