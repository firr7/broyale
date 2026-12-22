import test from 'node:test';
import assert from 'node:assert/strict';
import { shadowDirtyNear, shadowsWanted, pendingShadowSpots } from '../src/building/shadows.js';

test('shadow redraw spots stay in x, z pairs when the list is full', () => {
  const camera = { x: 0, z: 0 };
  for (let i = 0; i < 40; i++) shadowDirtyNear(1000 + i, 2000 + i); // far away: no redraw yet
  assert.equal(pendingShadowSpots(), 32);
  assert.equal(shadowsWanted(camera), false);
  shadowDirtyNear(5, 5); // a wall broken right by the camera
  assert.equal(pendingShadowSpots(), 32);
  assert.equal(shadowsWanted(camera), true);
  assert.equal(pendingShadowSpots(), 0);
});
