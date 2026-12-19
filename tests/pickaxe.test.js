import test from 'node:test';
import assert from 'node:assert/strict';
import { Group, Vector3 } from 'three';
import { posePickaxe } from '../src/character/pickaxe.js';
import { PICK_GRIP_Y } from '../src/config/pickaxe.js';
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
  assert.ok(player.pose(0.3).sep < 0.2);
  player.pose(0.97);
  assert.ok(player.pose(0.18).twist > 0);
  assert.ok(bot.pose(0.18).twist < 0);
  player.pose(-1);
  assert.ok(player.pose(0.18).twist < 0);
  assert.equal(player.pose(-1).sep, 0.3); // (at rest the right hand is 0.3 up the handle from the left one)
});

test('The shaft stays aligned with both grips throughout swings and locomotion', () => {
  const { pose, rig } = character();
  for (const sprint of [0, 1]) {
    for (let frame = 0; frame <= 100; frame++) {
      const t = frame / 100;
      const { R, U, P, sep } = pose(t, sprint, Math.sin(t * 12) * 0.035, Math.cos(t * 6) * 0.03);
      rig.mount.updateMatrix();
      const grip = new Vector3(0, PICK_GRIP_Y, 0).applyMatrix4(rig.mount.matrix);
      const axis = new Vector3(0, 1, 0).applyQuaternion(rig.mount.quaternion);
      assert.ok(grip.distanceTo(R) < 1e-8);
      assert.ok(Math.abs(P.dot(U)) < 1e-8);
      assert.ok(axis.distanceTo(U) < 1e-8);
      assert.ok(sep >= 0.17 && sep <= 0.41);
      assert.ok(grip.addScaledVector(axis, sep).distanceTo(R.clone().addScaledVector(U, sep)) < 1e-8);
    }
  }
});
