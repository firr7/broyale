import { PICK_MODEL_SCALE } from '../config/pickaxe.js';
import { posePickaxe } from './pickaxe.js';
import * as THREE from 'three';
import { scene } from '../engine/scene.js';
import { groundAt } from '../world/ground.js';
import { TAU, clamp, lerp, smooth01, angleDiff, approach } from '../core/math.js';
import { WEAPONS } from '../config/items.js';
import { weaponGrips, getWeaponModel } from '../graphics/weapons.js';
import { LEG_UP, LEG_LOW, FOOT, HIP_REST, ARM_UP, ARM_LOW, HIP_SIDE, SPINE_UP, HEAD_UP, SHOULDER, AIM_PIVOT_Y, HAND_REACH, WEAPON_HELD_SCALE, DOWN, cg, hitMaterial, blobGeometry, blobMaterial, characterMaterial, bakeCharacter } from './body.js';
import { allCharacters, playerModel, playerModelFailed, dressCharacter, showBakedFigure, placeSkinHands, driveSkin } from './skin.js';
import { motion, moveBody, resetMotion, flinch, knockOut } from './motion.js';
import { skipWhenHidden } from '../graphics/visibility.js';

function makeCharacter(outfit, weaponNames = ['SIDEARM'], variant = 0) {
  const root = new THREE.Group();
  const baked = bakeCharacter(outfit);
  const bakedParts = [];
  // the old built-in figure: kept hidden as a fallback in case the model can't be loaded
  const mesh = (geometry, parent, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geometry, characterMaterial);
    m.position.set(x, y, z);
    m.visible = false;
    parent.add(m);
    bakedParts.push(m);
    return m;
  };
  const hips = new THREE.Group();
  hips.position.y = HIP_REST;
  root.add(hips);
  mesh(baked.hips, hips);

  const legs = [];
  [-1, 1].forEach((side, i) => {
    const thigh = new THREE.Group();
    thigh.position.set(side * HIP_SIDE, 0, 0);
    hips.add(thigh);
    mesh(baked.thigh[i], thigh);
    const shin = new THREE.Group();
    shin.position.y = -LEG_UP;
    thigh.add(shin);
    mesh(baked.shin, shin);
    legs.push({ thigh, shin });
  });

  const spine = new THREE.Group();
  spine.position.y = SPINE_UP;
  spine.rotation.order = 'YXZ';
  hips.add(spine);
  mesh(baked.spine, spine);

  const head = new THREE.Group();
  head.position.set(0, HEAD_UP, 0);
  head.rotation.order = 'YXZ';
  spine.add(head);
  mesh(baked.head, head);

  const arms = [];
  [-1, 1].forEach((side, i) => {
    const upper = new THREE.Group();
    upper.position.set(side * SHOULDER.x, SHOULDER.y, SHOULDER.z);
    spine.add(upper);
    mesh(baked.upperArm, upper);
    const lower = new THREE.Group();
    lower.position.y = -ARM_UP;
    upper.add(lower);
    mesh(baked.lowerArm[i], lower);
    arms.push({ upper, lower, shoulder: upper.position, pole: new THREE.Vector3(side * 0.7, -1, -0.45) });
  });

  const aimPivot = new THREE.Group();
  aimPivot.position.set(0, AIM_PIVOT_Y, 0.05);
  aimPivot.rotation.order = 'YXZ';
  spine.add(aimPivot);
  const mount = new THREE.Group();
  mount.scale.setScalar(WEAPON_HELD_SCALE);
  aimPivot.add(mount);
  const weapons = {}, muzzles = {}, flashes = {};
  for (const name of weaponNames) {
    const model = getWeaponModel(WEAPONS[name].model);
    if (WEAPONS[name].melee) model.scale.multiplyScalar(PICK_MODEL_SCALE); // sized for the model's build
    model.visible = false;
    skipWhenHidden(model);
    mount.add(model);
    weapons[name] = model;
    muzzles[name] = model.getObjectByName('muzzle');
    flashes[name] = model.getObjectByName('flash');
  }

  const bodyBox = new THREE.Mesh(cg.hitBody, hitMaterial);
  bodyBox.position.y = 1.6;
  root.add(bodyBox);
  const headBox = new THREE.Mesh(cg.hitHead, hitMaterial);
  headBox.position.set(0, 0.16, 0);
  head.add(headBox);
  bodyBox.userData.zone = 'body';
  headBox.userData.zone = 'head';

  const blob = new THREE.Mesh(blobGeometry, blobMaterial);
  blob.renderOrder = 1;
  scene.add(blob);

  root.userData = {
    rig: { hips, spine, head, legs, arms: [arms[0], arms[1]], aimPivot, mount, weapons, muzzles, flashes },
    anim: { yaw: 0, px: 0, pz: 0, speed: 0, phase: 0, aim: 0, sprint: 0, air: 0, glide: 0, move: 0, recoil: 0, flash: 0, turning: false, t: Math.random() * 20 },
    blob,
    hitBoxes: [bodyBox, headBox],
    bakedParts,
    variant,
    skin: null,
  };
  allCharacters.push(root);
  skipWhenHidden(root);
  if (playerModel) dressCharacter(root);
  else if (playerModelFailed) showBakedFigure(root);
  return root;
}

function setCharacterVisible(char, visible) {
  char.visible = visible;
  if (char.userData.anim.dead != null) stopFalling(char);
  char.userData.blob.visible = visible;
}

function resetRig(char, x, z, facing) {
  const a = char.userData.anim;
  Object.assign(a, { yaw: facing, px: x, pz: z, swingPrev: -1, swingSide: 0, speed: 0, phase: 0, aim: 0, sprint: 0, air: 0, glide: 0, move: 0, recoil: 0, flash: 0, turning: false });
  char.rotation.y = facing;
  resetMotion(a);
}

function placeBlob(char, x, z, feetY) {
  const ground = groundAt(x, z, feetY + 0.1);
  const height = Math.max(0, feetY - ground);
  const blob = char.userData.blob;
  blob.position.set(x, ground + 0.07, z);
  blob.scale.setScalar(1 + Math.min(height, 40) * 0.02);
}

function fireFx(char, strength = 1) {
  const a = char.userData.anim;
  a.recoil = strength;
  a.flash = 0.06;
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _e = new THREE.Vector3();
const _q = new THREE.Quaternion();
const gripTargetR = new THREE.Vector3(), gripTargetL = new THREE.Vector3();
const _diveHand = new THREE.Vector3();
const glideHandR = new THREE.Vector3(-0.36, 1.58, 0.05), glideHandL = new THREE.Vector3(0.36, 1.58, 0.05);
const magPouch = new THREE.Vector3(0.1, 0.35, 0.3);

const pickPoles = [new THREE.Vector3(-0.22, -1, -0.08), new THREE.Vector3(0.65, -1, -0.8)];
function solveArm(arm, target, pickSide) {
  const holdingPick = pickSide !== undefined;
  const pole = holdingPick ? pickPoles[pickSide] : arm.pole;
  const lengths = holdingPick && playerModel?.arms[pickSide];
  const upper = lengths?.upper ?? ARM_UP, lower = lengths?.lower ?? ARM_LOW;
  _a.copy(target).sub(arm.shoulder);
  let d = _a.length();
  if (d < 1e-4) { _a.set(0, 0, 1); d = 1e-4; } else _a.divideScalar(d);
  d = clamp(d, holdingPick ? 0.16 : 0.25, (upper + lower) * 0.999);
  const along = (upper * upper - lower * lower + d * d) / (2 * d);
  const height = Math.sqrt(Math.max(0, upper * upper - along * along));
  _b.copy(pole).addScaledVector(_a, -pole.dot(_a));
  if (_b.lengthSq() < 1e-6) _b.set(0, -1, 0);
  _b.normalize();
  _c.copy(_a).multiplyScalar(along).addScaledVector(_b, height);
  arm.upper.quaternion.setFromUnitVectors(DOWN, _d.copy(_c).normalize());
  _e.copy(_a).multiplyScalar(d).sub(_c).normalize();
  _q.copy(arm.upper.quaternion).invert();
  _e.applyQuaternion(_q);
  arm.lower.quaternion.setFromUnitVectors(DOWN, _e);
}

function placeGrip(rig, grip, out) {
  return out.copy(grip).applyMatrix4(rig.mount.matrix).applyMatrix4(rig.aimPivot.matrix);
}

/**
 * o = { facing, pitch, aim(0|1), sprint, gliding, airborne, weapon (name|null), reload (-1 | 0..1) }
 * `facing` is the world angle the character should look/aim at (direction = (sin, cos)).
 */
function animateCharacter(char, dt, o) {
  const { rig, anim: a } = char.userData;
  a.t += dt;
  const mvx = char.position.x - a.px, mvz = char.position.z - a.pz;
  a.px = char.position.x;
  a.pz = char.position.z;
  const invDt = dt > 1e-5 ? 1 / dt : 0;
  a.speed = approach(a.speed, Math.min(Math.hypot(mvx, mvz) * invDt, 24), 14, dt);
  const sy = Math.sin(a.yaw), cy = Math.cos(a.yaw);
  const vf = (mvx * sy + mvz * cy) * invDt;
  const vs = (mvx * cy - mvz * sy) * invDt;
  const gliding = !!o.gliding;
  const skydive = gliding && !!o.skydive; // (falling free, before the glider opens)
  const moving = !gliding && a.speed > 0.9;
  const engaged = o.aim > 0.5 || o.firing;

  // --- body yaw: head turns first, body follows (Fortnite-style turn in place) ---
  const diff = angleDiff(a.yaw, o.facing);
  if (gliding || moving || engaged || o.snap) {
    a.yaw += diff * (1 - Math.exp(-(gliding ? 6 : 16) * dt));
    a.turning = false;
  } else {
    if (Math.abs(diff) > 0.85) a.turning = true;
    if (a.turning) {
      a.yaw += diff * (1 - Math.exp(-9 * dt));
      if (Math.abs(angleDiff(a.yaw, o.facing)) < 0.1) a.turning = false;
    }
  }
  char.rotation.y = a.yaw;
  const rel = angleDiff(a.yaw, o.facing);

  // --- blends ---
  a.aim = approach(a.aim, o.aim ? 1 : 0, 12, dt);
  a.sprint = approach(a.sprint, o.sprint ? 1 : 0, 8, dt);
  a.air = approach(a.air, o.airborne ? 1 : 0, 10, dt);
  a.glide = approach(a.glide, gliding && !skydive ? 1 : 0, 6, dt);
  a.dive = approach(a.dive || 0, skydive ? 1 : 0, 5, dt);
  a.recoil *= Math.exp(-16 * dt);
  a.crouch = approach(a.crouch || 0, o.crouch ? 1 : 0, 12, dt);
  const fresh = motion.on && !char.userData.oldMotion;
  rig.follow = fresh; // (the model's hips also move sideways and forward)
  let run, spineYaw, sprint;
  if (fresh !== a.fresh) {
    // (switched while playing: start clean)
    a.fresh = fresh; resetMotion(a); rig.hips.position.z = 0;
    for (const leg of rig.legs) { leg.thigh.rotation.set(0, 0, 0); leg.shin.rotation.set(0, 0, 0); }
  }
  if (fresh) {
    ({ spineYaw, sprint } = moveBody(char, dt, o, rel));
    run = a.run;
  } else {
  rig.legs[0].footQ = rig.legs[1].footQ = null;
  a.move = approach(a.move, moving || a.turning ? (moving ? 1 : 0.4) : 0, 10, dt);
  // landing: a quick dip in the knees (deeper after a longer fall)
  if (a.wasAir && !o.airborne && !gliding) a.land = Math.min(1, 0.35 + (a.airTime || 0) * 0.55);
  a.airTime = o.airborne && !gliding ? (a.airTime || 0) + dt : 0;
  a.wasAir = !!o.airborne && !gliding;
  a.land = Math.max(0, (a.land || 0) - dt * 3.4);

  // --- the lower body turns towards where it's going (running diagonally or sideways), backpedals when going
  //     backwards; the upper body keeps facing where it looks / aims ---
  const moveAng = moving ? Math.atan2(vs, vf) : 0;
  const back = moving && Math.abs(moveAng) > 1.8;
  const legYawGoal = clamp(back ? angleDiff(0, moveAng - Math.PI) : moveAng, -0.8, 0.8) * (1 - a.crouch * 0.4);
  a.legYaw = approach(a.legYaw || 0, moving ? legYawGoal : 0, 9, dt);
  // steps: cadence grows with speed (≈2 steps a second walking, ≈3 sprinting); one cycle = two steps
  const sp = a.speed;
  const cadence = 1.55 + 0.13 * sp - 0.0025 * sp * sp;
  a.phase += dt * Math.PI * cadence * (back ? -1 : 1) * (moving ? 1 : a.turning ? 0.6 : 0);
  run = smooth01((sp - 4.5) / 5) * (1 - a.crouch); // 0 walking … 1 running

  // --- legs: thigh swing, knee bend through the swing (heels kick up when running), a little give in the stance,
  //     feet rolling heel → toe; hips at the height the standing leg gives them, plus a bounce when running ---
  const amp = lerp(0.52, 0.8, run) * a.move;
  const kneeStance = lerp(0.08, 0.3, run), kneeSwing = lerp(0.85, 1.8, run);
  let drop0 = 0, drop1 = 0;
  for (let i = 0; i < 2; i++) {
    const ph = a.phase + i * Math.PI, sn = Math.sin(ph);
    let thigh = -sn * amp - run * 0.1 * a.move;
    const swing = Math.pow(Math.max(0, Math.cos(ph - run * 0.5)), 1.3);
    let knee = (kneeStance + (kneeSwing - kneeStance) * swing) * a.move + 0.04;
    let foot = -lerp(0.3, 0.5, run) * Math.sin(ph - 0.35) * a.move;
    // crouch: deep knee bend, short steps
    thigh = lerp(thigh, -0.95 - sn * amp * 0.45, a.crouch);
    knee = lerp(knee, 1.75 + Math.max(0, Math.cos(ph)) * 0.35 * a.move, a.crouch);
    foot = lerp(foot, 0.1 * sn * a.move, a.crouch);
    // landing dip
    thigh -= a.land * 0.45;
    knee += a.land * 0.9;
    // in the air: one knee up, the other trailing
    thigh = lerp(thigh, i ? -0.3 : -0.55, a.air);
    knee = lerp(knee, i ? 0.7 : 1.0, a.air);
    foot = lerp(foot, 0.35, a.air);
    const sway = Math.sin(a.t * 2.2 + i * 1.7);
    thigh = lerp(thigh, 0.1 + sway * 0.06, a.glide);
    knee = lerp(knee, 0.3 + sway * 0.05, a.glide);
    foot = lerp(foot, 0.5, a.glide);
    // skydiving: lying on the air, knees bent
    thigh = lerp(thigh, 0.05 + sway * 0.06, a.dive);
    knee = lerp(knee, 0.95 + sway * 0.08, a.dive);
    foot = lerp(foot, 0.45, a.dive);
    rig.legs[i].thigh.rotation.x = thigh;
    rig.legs[i].shin.rotation.x = knee;
    rig.legs[i].foot = foot;
    const drop = LEG_UP * Math.cos(thigh) + LEG_LOW * Math.cos(thigh + knee);
    if (i) drop1 = drop; else drop0 = drop;
  }
  const bounce = run * a.move * 0.11 * (0.5 - 0.5 * Math.cos(2 * (a.phase - 0.3)));
  rig.hips.position.y = lerp(Math.max(drop0, drop1) + FOOT + bounce, HIP_REST, Math.max(a.air, a.glide, a.dive));
  // pelvis: turns with the leg that swings forward, dips on the side of the swinging leg; weight shifts when idle
  const pelvisTwist = Math.sin(a.phase) * lerp(0.1, 0.17, run) * a.move * (1 - a.crouch * 0.6);
  const pelvisRoll = Math.cos(a.phase) * 0.05 * a.move * (1 - run * 0.4) * (1 - a.crouch);
  rig.hips.rotation.order = 'YXZ';
  // (skydiving: the whole body tips forward, belly down)
  rig.hips.rotation.set(run * 0.05 * a.move + a.dive * 1.3, a.legYaw + pelvisTwist, pelvisRoll + a.dive * Math.sin(a.t * 1.7) * 0.06);
  rig.hips.position.x = Math.sin(a.phase) * 0.045 * a.move * (1 - run) + Math.sin(a.t * 0.8) * 0.02 * (1 - a.move) * (1 - a.air);

  // --- spine / head (the spine undoes the pelvis' turn so the chest faces the aim; free arms let the shoulders
  //     swing against the hips a little) ---
  sprint = a.sprint * (1 - a.aim);
  spineYaw = clamp(rel * 0.45, -0.65, 0.65);
  const headYaw = clamp(rel - spineYaw, -1.1, 1.1);
  const lookPitch = clamp(o.pitch, -0.8, 0.8);
  const breathe = Math.sin(a.t * 1.9) * 0.012 * (1 - a.move * 0.5);
  const spineLean = -lookPitch * 0.22 + lerp(0.06, 0.16, run) * a.move + a.crouch * 0.3 + sprint * 0.2 + a.glide * 0.12 + breathe + a.recoil * 0.04 + a.land * 0.25;
  const shoulders = -pelvisTwist * 0.7 * (1 - a.aim);
  rig.spine.rotation.set(spineLean - run * 0.05 * a.move, spineYaw - a.legYaw - pelvisTwist + shoulders, clamp(-vs * 0.008 * a.move, -0.1, 0.1) - pelvisRoll * 0.8);
  rig.head.rotation.set(-lookPitch * 0.75 - spineLean * 0.5 + Math.sin(a.phase * 2) * 0.02 * run * a.move - a.dive * 0.95, headYaw - shoulders * 0.8, 0);
  }

  // --- weapon pose ---
  const down = fresh && a.dead != null; // knocked out: nothing in the hands
  const armed = !!o.weapon && a.glide < 0.55 && a.dive < 0.5 && !down;
  for (const name in rig.weapons) {
    const show = armed && name === o.weapon;
    rig.weapons[name].visible = show;
    rig.flashes[name].visible = show && a.flash > 0;
    if (show && a.flash > 0) rig.flashes[name].rotation.z = Math.random() * TAU;
  }
  a.flash = Math.max(0, a.flash - dt);
  let px = lerp(-0.4, -0.3, a.aim), py = lerp(-0.3, 0.2, a.aim), pz = lerp(0.45, 0.55, a.aim);
  px = lerp(px, -0.32, sprint); py = lerp(py, -0.62, sprint); pz = lerp(pz, 0.3, sprint);
  const bob = Math.sin(a.phase * 2) * lerp(0.02, 0.035, run) * a.move * (1 - a.aim * 0.7);
  const sway = Math.sin(a.phase) * lerp(0.015, 0.03, run) * a.move;
  const reload = o.reload ?? -1;
  const rlk = reload >= 0 ? Math.sin(reload * Math.PI) : 0;
  const swap = clamp(o.swap ?? 0, 0, 1);
  const melee = !!(WEAPONS[o.weapon] && WEAPONS[o.weapon].melee);
  const item = WEAPONS[o.weapon] && WEAPONS[o.weapon].consumable ? WEAPONS[o.weapon] : null;
  const use = item ? o.use ?? -1 : -1;
  const drinking = use >= 0 && item.kind === 'shield';
  let pick;
  if (item) {
    // heals and shields: carried in front of the chest; potions go up to the mouth, kits get worked on with both hands
    if (drinking) {
      const lift = Math.min(1, use * 6);
      const tip = lift * (1.15 + Math.sin(a.t * 7) * 0.08);
      rig.mount.position.set(lerp(-0.26, -0.1, lift), lerp(-0.24, 0.34, lift), lerp(0.46, 0.3, lift));
      rig.mount.rotation.set(-tip, 0, 0);
    } else if (use >= 0) {
      rig.mount.position.set(-0.04, -0.14 + Math.sin(a.t * 9) * 0.025, 0.52);
      rig.mount.rotation.set(0.3, Math.sin(a.t * 4) * 0.12, 0);
    } else {
      rig.mount.position.set(-0.28 + sway, -0.3 + bob - swap * 0.4, 0.44);
      rig.mount.rotation.set(0.12 + sprint * 0.5 + swap * 0.9, 0, 0);
    }
  } else if (melee) {
    pick = posePickaxe(rig, a, o.swing ?? -1, sprint, bob, sway, swap);
  } else if (fresh) {
    // two hands on the gun: it swings across the chest with the shoulders, kicks back and up, and is lowered to reload
    const kick = a.recoil, m = a.m, beat = Math.cos(a.phase * 2) * run * a.move;
    const carryX = Math.sin(a.phase) * lerp(0.02, 0.06, sprint) * a.move * (1 - a.aim * 0.75);
    a.jolt = kick > (a.kicked || 0) + 0.2 ? (Math.random() - 0.5) * 0.12 : (a.jolt || 0) * Math.exp(-12 * dt);
    a.kicked = kick;
    rig.mount.position.set(px + carryX + m.lagX.x * 0.35, py - 0.02 + beat * lerp(0.022, 0.035, sprint) * (1 - a.aim * 0.7) - rlk * 0.26 - smooth01(swap) * 0.5 + Math.max(0, -m.hip.x) * -0.1, pz - kick * 0.3);
    rig.mount.rotation.set(sprint * 0.72 + rlk * 0.42 - kick * 0.2 + smooth01(swap) * 1.0, sprint * 0.3 + carryX * 1.6 + rlk * 0.22, rlk * 0.55 + sprint * 0.18 + a.jolt + carryX * 0.9);
  } else {
    rig.mount.position.set(px + sway, py + bob - rlk * 0.28 - swap * 0.45, pz - a.recoil * 0.18);
    rig.mount.rotation.set(sprint * 0.75 + rlk * 0.55 - a.recoil * 0.08 + swap * 0.9, 0, rlk * 0.35);
  }
  if (!melee) rig.mount.position.multiplyScalar(HAND_REACH);
  // (the pickaxe only follows the look up and down a little: tilted much further, the hands would lose the handle)
  const aimYaw = rel - spineYaw;
  rig.aimPivot.rotation.set(
    melee ? -clamp(o.pitch, -0.6, 0.6) * 0.3 : -o.pitch * (1 - sprint * 0.6),
    melee ? clamp(aimYaw * 0.35, -0.14, 0.14) : aimYaw, 0,
  );
  if (fresh && !melee) { rig.aimPivot.rotation.x += a.m.lagY.x; rig.aimPivot.rotation.y += a.m.lagX.x; }
  rig.aimPivot.updateMatrix();
  rig.mount.updateMatrix();

  const grips = weaponGrips[(WEAPONS[o.weapon] || WEAPONS.SIDEARM).model] || weaponGrips.pistol;
  if (melee) {
    // The upper hand slides independently along the shaft as the swing progresses.
    gripTargetL.copy(pick.anchor).applyMatrix4(rig.aimPivot.matrix);
    gripTargetR.copy(pick.anchor).addScaledVector(pick.shaft, pick.sep).applyMatrix4(rig.aimPivot.matrix);
  } else {
    placeGrip(rig, grips.r, gripTargetR);
    if (grips.l) placeGrip(rig, grips.l, gripTargetL);
    else {
      // the free arm swings against the left leg (forward with the right one), more forward than back and never behind
      // the back; running, the elbow bends, the hand comes up and crosses a little towards the middle in front
      const sn = Math.sin(a.phase), fw = Math.max(0, sn), bk = Math.min(0, sn);
      const fwdAmp = lerp(0.17, 0.32, run) * a.move, backAmp = lerp(0.12, 0.17, run) * a.move;
      gripTargetL.set(0.38 - fw * run * 0.1 * a.move - bk * 0.1 * a.move, SHOULDER.y - (ARM_UP + ARM_LOW) * 0.95 + run * 0.3 * a.move + fw * fwdAmp * 0.5 - bk * backAmp * 0.25,
        0.05 + fw * fwdAmp + bk * backAmp);
    }
  }
  if (rlk > 0 && fresh) {
    // magazine out, down to the pouch, a new one up and in, then a tap
    const t = reload, go = t < 0.42 ? smooth01((t - 0.12) / 0.3) : 1 - smooth01((t - 0.5) / 0.26);
    gripTargetL.lerp(magPouch, go);
    if (t > 0.76) gripTargetL.y -= Math.sin(clamp((t - 0.76) / 0.16, 0, 1) * Math.PI) * 0.13;
  } else if (rlk > 0) gripTargetL.lerp(magPouch, rlk * 0.85);
  if (use >= 0 && !drinking) { gripTargetL.x += Math.sin(a.t * 11) * 0.06; gripTargetL.y += Math.cos(a.t * 11) * 0.04; }
  if (a.glide > 0.01) {
    gripTargetR.lerp(glideHandR, a.glide);
    gripTargetL.lerp(glideHandL, a.glide);
  }
  if (a.dive > 0.01) {
    // skydiving: arms spread out to the sides, fluttering in the wind
    const flutter = Math.sin(a.t * 9) * 0.03;
    gripTargetR.lerp(_diveHand.set(-0.78, SHOULDER.y + 0.08 + flutter, -0.16), a.dive);
    gripTargetL.lerp(_diveHand.set(0.78, SHOULDER.y + 0.08 - flutter, -0.16), a.dive);
  }
  if (down) {
    const limp = smooth01(a.dead / 0.35), fling = smooth01((a.dead - 0.1) / 0.5);
    gripTargetR.lerp(_diveHand.set(lerp(-0.5, -0.98, fling), lerp(0.45, SHOULDER.y + 0.22, fling), lerp(0.3, -0.12, fling)), limp);
    gripTargetL.lerp(_diveHand.set(lerp(0.5, 0.92, fling), lerp(0.4, SHOULDER.y - 0.3, fling), lerp(0.3, -0.12, fling)), limp);
  }
  // how each hand holds what it holds (used to orient the model's hands)
  if (down) { rig.handR = 'relaxed'; rig.handL = 'relaxed'; }
  else if (a.glide > 0.5) { rig.handR = 'glide'; rig.handL = 'glide'; }
  else if (a.dive > 0.5) { rig.handR = 'relaxed'; rig.handL = 'relaxed'; }
  else if (item && grips.l) { rig.handR = 'side'; rig.handL = drinking ? 'relaxed' : 'side'; }
  else if (melee) { rig.handR = 'pick'; rig.handL = 'pick'; }
  else { rig.handR = 'grip'; rig.handL = grips.l ? ((fresh ? reload > 0.14 && reload < 0.7 : rlk > 0.3) ? 'relaxed' : 'fore') : 'relaxed'; }
  if (char.userData.skin) placeSkinHands(char, gripTargetR, gripTargetL);
  solveArm(rig.arms[0], gripTargetR, rig.handR === 'pick' ? 0 : undefined);
  solveArm(rig.arms[1], gripTargetL, rig.handL === 'pick' ? 1 : undefined);
  if (char.userData.skin) driveSkin(char, dt);
}

/* ---------- knocked out characters: nobody updates them any more, so they finish falling here, then fade into the ground ---------- */
const falling = new Set();
const FALL_LASTS = 2.1, SINK_LASTS = 0.7;
/** Fall down instead of disappearing. `push`: where the blow sends them (world x, z). False if there is nothing to show. */
function collapse(char, push, ground) {
  if (!knockOut(char, push)) return false;
  char.userData.fallGround = ground;
  char.userData.fallY = char.position.y;
  char.userData.fallV = 0;
  falling.add(char);
  return true;
}
function stopFalling(char) {
  char.userData.anim.dead = null;
  falling.delete(char);
}
const isFalling = (char) => falling.has(char);
function updateFalling(dt) {
  for (const char of falling) {
    const a = char.userData.anim, u = char.userData;
    // hit in mid-air, or the floor went: keep dropping
    const floor = u.fallGround ? u.fallGround(char.position.x, char.position.z, u.fallY + 0.3) : u.fallY;
    if (a.dead < FALL_LASTS && u.fallY > floor + 0.02) {
      u.fallV += 24 * dt;
      u.fallY = Math.max(floor, u.fallY - u.fallV * dt);
      const drop = char.position.y - u.fallY;
      char.position.y = u.fallY;
      a.m.py -= drop;
      for (const f of a.m.feet) f.y -= drop;
    } else u.fallV = 0;
    if (a.dead < FALL_LASTS) animateCharacter(char, dt, { facing: a.yaw, pitch: 0, aim: 0, weapon: null, reload: -1, ground: char.userData.fallGround });
    else {
      a.dead += dt;
      char.position.y = char.userData.fallY - ((a.dead - FALL_LASTS) / SINK_LASTS) ** 2 * 0.6;
      char.userData.blob.visible = false;
      if (a.dead > FALL_LASTS + SINK_LASTS) { char.position.y = char.userData.fallY; setCharacterVisible(char, false); }
    }
  }
}

function muzzleWorld(char, weapon, out) {
  const muzzle = char.userData.rig.muzzles[weapon] || char.userData.rig.muzzles[Object.keys(char.userData.rig.muzzles)[0]];
  return muzzle.getWorldPosition(out);
}

export { makeCharacter, setCharacterVisible, resetRig, placeBlob, fireFx, animateCharacter, muzzleWorld, flinch, collapse, isFalling, updateFalling, motion };
