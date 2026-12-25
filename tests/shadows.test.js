import test from 'node:test';
import assert from 'node:assert/strict';
import { invalidateShadows, shadowDirtyNear, takeShadowWork, pendingShadowSpots } from '../src/building/shadows.js';

const camera = { x: 0, z: 0 };
test('far changes wait, the list never grows, and near ones are redrawn on their own', () => {
  for (let i = 0; i < 90; i++) shadowDirtyNear(1000 + i, 2000 + i);
  assert.equal(pendingShadowSpots(), 64);
  assert.equal(takeShadowWork(camera), null);
  shadowDirtyNear(5, 5, 12); // a wall broken right by the camera…
  shadowDirtyNear(20, -10, 3); // …and another close to it
  shadowDirtyNear(200, 0, 0); // in sight, but somewhere else
  const box = takeShadowWork(camera);
  assert.ok(box.x0 < 5 && box.x1 > 20 && box.z0 < -10 && box.z1 > 5 && box.y0 < 3 && box.y1 > 40);
  assert.ok(box.x1 < 60);
  assert.ok(takeShadowWork(camera).x0 > 150);
  assert.equal(takeShadowWork(camera), null);
});
test('a new match redraws everything once', () => {
  shadowDirtyNear(5, 5);
  invalidateShadows();
  assert.equal(takeShadowWork(camera), 'all');
  assert.equal(takeShadowWork(camera), null);
  assert.equal(pendingShadowSpots(), 0);
});
