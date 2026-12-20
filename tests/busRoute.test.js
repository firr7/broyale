import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { ISLANDS, landEdge, PLAY_EDGE } from '../src/world/terrain.js';
import { configureRoute } from '../src/match/busRoute.js';

test('Main bus reaches land at 5s and keeps the safe drop window on replicated routes', () => {
  const isl = ISLANDS.main, duration = 66;
  const route = { start: new Vector3(), end: new Vector3(), dir: new Vector3() };
  const rounded = v => v.clone().fromArray(v.toArray().map(x => Math.round(x * 100) / 100));
  const pos = new Vector3();
  for (let degree = 0; degree < 360; degree++) for (const offset of [-70, -35, 0, 35, 70]) {
    configureRoute(route, isl, duration, degree * Math.PI / 180, offset);
    const { start, end, dropIn, dropOut, autoDrop } = route;
    assert.equal(dropIn, 5);
    assert.ok(Math.abs(start.distanceTo(end) / (2 * (isl.max + 40)) - 1.15) < 1e-8);
    assert.ok(dropIn + 4 <= autoDrop && autoDrop < dropOut && dropOut < duration);
    const a = rounded(start), b = rounded(end);
    for (let i = 0; i <= 50; i++) {
      const t = (dropIn + (autoDrop - dropIn) * i / 50) / duration;
      pos.lerpVectors(start, end, t);
      assert.ok(landEdge(pos.x, pos.z) < PLAY_EDGE);
      assert.ok(pos.distanceTo(new Vector3().lerpVectors(a, b, t)) < 0.01);
    }
  }
});

test('Versus van retains the original coastline-based flight', () => {
  const isl = ISLANDS.arena;
  const route = { start: new Vector3(), end: new Vector3(), dir: new Vector3() };
  configureRoute(route, isl, 26, 0, 0);
  assert.equal(route.start.x, isl.x - isl.max - 40);
  assert.equal(route.end.x, isl.x + isl.max + 40);
  assert.ok(route.dropIn < route.autoDrop && route.dropOut < 26);
});
