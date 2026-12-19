import test from 'node:test';
import assert from 'node:assert/strict';
import { SpatialGrid } from '../src/core/spatialGrid.js';
import { findChest } from '../src/world/chestSearch.js';
import { pads, padDistance } from '../src/world/terrain.js';

test('Overlapping terrain pads retain their blending order across cell edges', () => {
  const grid = new SpatialGrid(64);
  for (const p of pads) grid.add(p, p.x, p.z, p.outer);
  for (const p of pads) {
    for (const offset of [-p.outer, -p.inner, -1, 0, 1, p.inner, p.outer]) {
      const x = p.x + offset, z = p.z + offset / 2;
      const covers = (a) => padDistance(a, x, z) < a.outer;
      assert.deepEqual(grid.at(x, z).filter(covers), pads.filter(covers));
    }
  }
});

test('Nearest chest respects exclusive range, original ordering, opened chests and height', () => {
  const grid = new SpatialGrid(4);
  const pos = { x: 0, z: 0 };
  const allowed = c => Math.abs(c.position.y) <= 2.6;
  const add = (index, x, y = 0) => {
    const chest = { index, position: { x, y, z: 0 } };
    grid.add(chest, x, 0);
    return chest;
  };
  add(0, 4);
  add(1, 0, 6);
  assert.equal(findChest(grid, pos, 4, allowed), null);
  const first = add(2, 2), second = add(3, -2);
  assert.equal(findChest(grid, pos, 4, allowed), first);
  first.opened = true;
  assert.equal(findChest(grid, pos, 4, allowed), second);
});

test('Indexed search matches a full scan for 2,000 deterministic player and bot queries', () => {
  const grid = new SpatialGrid(48);
  const chests = Array.from({ length: 380 }, (_, index) => {
    const x = (index * 239) % 1103 - 550, z = (index * 71) % 997 - 500;
    const c = { index, position: { x, z }, opened: index % 9 === 0 };
    grid.add(c, x, z);
    return c;
  });
  const allowed = c => c.index % 5 !== 0;
  let candidates = 0;
  for (let i = 0; i < 2000; i++) {
    const x = (i * 13) % 1001 - 500, z = (i * 73) % 1009 - 505;
    const radius = [4, 48, 75, 110, 130][i % 5];
    let best = null, distance = radius;
    for (const c of chests) {
      if (c.opened || !allowed(c)) continue;
      const d = Math.hypot(x - c.position.x, z - c.position.z);
      if (d < distance) { best = c; distance = d; }
    }
    assert.equal(findChest(grid, { x, z }, radius, allowed), best);
    grid.forEachNearbyPoint(x, z, radius, () => candidates++);
  }
  console.log('Chest candidates', { indexed: candidates, full: chests.length * 2000 });
  assert.ok(candidates < chests.length * 2000 / 4);
});
