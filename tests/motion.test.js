import test from 'node:test';
import assert from 'node:assert/strict';
import { Group } from 'three';
import { moveBody, resetMotion } from '../src/character/motion.js';
import { LEG_UP, LEG_LOW } from '../src/character/body.js';

function walker() {
  const char = new Group(), group = () => new Group();
  char.userData = {
    rig: { hips: group(), spine: group(), head: group(), legs: [0, 1].map(() => ({ thigh: group(), shin: group() })) },
    anim: { yaw: 0, aim: 0, sprint: 0, crouch: 0, glide: 0, dive: 0, recoil: 0, move: 0, speed: 0, t: 0 },
  };
  resetMotion(char.userData.anim);
  return char;
}
const flat = () => 0;
const step = (char, vx, vz, o = {}, dt = 1 / 60) => {
  char.position.x += vx * dt; char.position.z += vz * dt;
  moveBody(char, dt, { facing: 0, pitch: 0, ground: flat, ...o }, 0);
};

test('a planted foot stays where it is, in every direction and at every speed', () => {
  for (const [vx, vz] of [[0, 6], [0, 11], [0, 16], [11, 0], [-11, 0], [0, -11], [8, 8], [5, -5]]) {
    const char = walker();
    let steps = 0;
    for (let i = 0; i < 240; i++) {
      const before = char.userData.anim.m?.feet.map((f) => ({ x: f.x, z: f.z, planted: f.planted }));
      step(char, vx, vz);
      char.userData.anim.m.feet.forEach((f, k) => {
        if (!before?.[k]) return;
        if (before[k].planted && f.planted) assert.ok(Math.hypot(f.x - before[k].x, f.z - before[k].z) < 1e-9);
        if (!before[k].planted && f.planted) steps++;
        // never left so far behind that the leg can't reach it
        assert.ok(Math.hypot(f.x - char.position.x, f.z - char.position.z) < LEG_UP + LEG_LOW, `foot out of reach at ${[vx, vz]}`);
      });
    }
    assert.ok(steps >= 9 && steps <= 22, `${steps} steps in 4 s at ${[vx, vz]}`);
  }
});

test('stopping brings both feet back under the body and then they rest', () => {
  const char = walker();
  for (let i = 0; i < 90; i++) step(char, 0, 11);
  for (let i = 0; i < 120; i++) step(char, 0, 0);
  const { feet } = char.userData.anim.m, at = feet.map((f) => [f.x, f.z]);
  for (let i = 0; i < 60; i++) step(char, 0, 0);
  feet.forEach((f, k) => {
    assert.ok(f.planted && Math.hypot(f.x - at[k][0], f.z - at[k][1]) < 1e-9);
    assert.ok(Math.hypot(f.x - char.position.x, f.z - char.position.z) < 0.55);
  });
});

test('low frame rates, jumps and teleports never give broken numbers', () => {
  const char = walker();
  for (let i = 0; i < 400; i++) {
    const jumping = i % 50 > 25;
    char.position.y = jumping ? 1.2 : 0;
    if (i % 97 === 0) char.position.x += 60;
    step(char, 11 * Math.sin(i), 11 * Math.cos(i * 0.3), { airborne: jumping, crouch: i % 3 === 0 }, i % 7 ? 0.1 : 0.0001);
    const { rig } = char.userData;
    for (const o of [rig.hips, rig.spine, rig.head, ...rig.legs.flatMap((l) => [l.thigh, l.shin])]) assert.ok([...o.quaternion, ...o.position].every(Number.isFinite), `frame ${i}`);
    assert.ok(rig.hips.position.y > 0.3 && rig.hips.position.y < 2.6);
  }
});
