import test from 'node:test';
import assert from 'node:assert/strict';
import { Group, Vector3 } from 'three';
import { posePickaxe } from '../src/character/pickaxe.js';
import { PICK_GRIP_Y, PICK_IMPACT } from '../src/config/pickaxe.js';
import { WEAPON_HELD_SCALE } from '../src/character/body.js';

function character() {
  const rig = { mount: new Group(), spine: new Group(), head: new Group() };
  rig.mount.scale.setScalar(WEAPON_HELD_SCALE);
  const anim = {};
  return {
    anim, rig,
    pose(s, sprint = 0, bob = 0, sway = 0) {
      rig.spine.rotation.set(0, 0, 0);
      rig.head.rotation.set(0, 0, 0);
      return posePickaxe(rig, anim, s, sprint, bob, sway, 0);
    },
  };
}

test('Pickaxe swings alternate independently for each character, even during held fire', () => {
  const player = character(), bot = character();
  player.pose(-1);
  assert.ok(player.pose(0.18).twist < 0);
  assert.ok(player.pose(PICK_IMPACT).sep < 0.25);
  player.pose(0.97);
  assert.ok(player.pose(0.18).twist > 0);
  assert.ok(bot.pose(0.18).twist < 0);
  player.pose(-1);
  assert.ok(player.pose(0.18).twist < 0);
});

test('The left hand anchors the low end and the right leads across the waist', () => {
  const { pose } = character();
  for (const sprint of [0, 1]) {
    const { anchor, shaft, sep } = pose(-1, sprint);
    const right = anchor.clone().addScaledVector(shaft, sep);
    assert.ok(anchor.x > 0.3 && right.x < -0.3);
    assert.ok(anchor.y < -0.35 && right.y > anchor.y && right.y < 0);
    assert.ok(shaft.x < -0.85 && shaft.y > 0.15 && shaft.y < 0.35);
    assert.ok(Math.min(anchor.z, right.z) > 0.3);
  }
});

test('The shaft stays aligned with both grips throughout swings and locomotion', () => {
  const { pose, rig } = character();
  for (const sprint of [0, 1]) {
    const carry = pose(-1, sprint).anchor.clone();
    let previous;
    for (let frame = 0; frame <= 100; frame++) {
      const t = frame / 100;
      const { anchor, shaft, tip, sep } = pose(t, sprint, Math.sin(t * 12) * 0.035, Math.cos(t * 6) * 0.03);
      rig.mount.updateMatrix();
      if (previous) assert.ok(previous.angleTo(rig.mount.quaternion) < 0.25);
      previous = rig.mount.quaternion.clone();
      if (t === PICK_IMPACT) assert.ok(shaft.z > 0.95 && tip.y < -0.8);
      if (frame === 100) assert.ok(anchor.distanceTo(carry) < 0.05);
      const grip = new Vector3(0, PICK_GRIP_Y, 0).applyMatrix4(rig.mount.matrix);
      const axis = new Vector3(0, 1, 0).applyQuaternion(rig.mount.quaternion);
      assert.ok(grip.distanceTo(anchor) < 1e-8);
      assert.ok(Math.abs(tip.dot(shaft)) < 1e-8);
      assert.ok(axis.distanceTo(shaft) < 1e-8);
      assert.ok(sep >= 0.2 && sep <= 0.95);
      assert.ok(grip.addScaledVector(axis, sep).distanceTo(anchor.clone().addScaledVector(shaft, sep)) < 1e-8);
    }
  }
});

test('Pickaxe rotation stays continuous through wind-up, contact and recovery', () => {
  const { pose, rig } = character();
  for (let side = 0; side < 2; side++) {
    let previous;
    for (let i = 0; i <= 30; i++) {
      pose(i / 30);
      if (previous) assert.ok(previous.angleTo(rig.mount.quaternion) < 0.45);
      previous = rig.mount.quaternion.clone();
    }
  }
});
