import { castleWall, gate } from '../src/world/monuments.js';
import { doorFrame, stairSlabEdge, parapet, roofJunction } from '../src/world/architecture.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Box3, Vector3 } from 'three';
import { addWindow } from '../src/world/windows.js';
import { getWeaponModel } from '../src/graphics/weapons.js';

test('Window trim covers the masonry reveal on both axes and every facade', () => {
  const opening = { c: 2, w: 2.6, b: 9, t: 11.6 };
  for (const style of ['house', 'classic', 'modern']) for (const axis of ['x', 'z']) for (const sign of [-1, 1]) {
    const pieces = [];
    const box = (material, w, h, d, x, y, z, options) => {
      assert.equal(options.collide, style === 'house');
      const [u, span] = axis === 'x' ? [x, w] : [z, d];
      pieces.push({ left: u - span / 2, right: u + span / 2, top: y + h / 2, bottom: y - h / 2 });
    };
    let panes = 0;
    const put = (material, geometry, solid, cameraOnly) => {
      assert.ok(!solid && cameraOnly);
      panes++;
      geometry.dispose();
    };
    addWindow(box, put, 'frame', 'glass', 0.5, axis, sign * 6, opening, sign, style);
    const [left, right, head, sill] = pieces;
    assert.ok(left.right > 0.71 && right.left < 3.29);
    assert.ok(head.bottom < opening.t - 0.01 && sill.top > opening.b + 0.01);
    assert.ok(right.left - left.right > 2.4 && head.bottom - sill.top > 2.4);
    assert.equal(panes, 1);
  }
});

test('Only the red base reaches the underside of the medkit', () => {
  const model = getWeaponModel('medkit');
  const parts = model.children.filter(p => p.isMesh).map(mesh => ({
    color: mesh.material.color.getHexString(), bounds: new Box3().setFromObject(mesh),
  }));
  const bottom = parts.filter(p => p.bounds.min.y < 0.001);
  assert.deepEqual(bottom.map(p => p.color), ['d8443c']);
  const shell = parts.find(p => p.color === 'eef0e8').bounds;
  assert.ok(Math.abs(shell.min.y - bottom[0].bounds.max.y) < 1e-6);
  assert.ok(bottom[0].bounds.getSize(new Vector3()).x > shell.getSize(new Vector3()).x);
});

test('Entrance trim covers both jambs and the lintel without overlapping corners', () => {
  const parts = [];
  doorFrame((material, w, h, d, x, y, z) => {
    parts.push({ left: x - w / 2, right: x + w / 2, bottom: y - h / 2, top: y + h / 2 });
  }, 'trim', 3.4, 5, 0.5, 9);
  const [left, right, head] = parts;
  assert.ok(left.right > -1.7 && right.left < 1.7 && head.bottom < 5);
  assert.ok(head.right - head.left > 3.3 && head.bottom > 4.9);
  assert.ok(Math.abs(left.right - head.left) < 1e-6);
  assert.ok(Math.abs(right.left - head.right) < 1e-6);
  assert.equal(left.top, head.top);
});

test('Slab edge is buried in the rear wall only for the adjacent stair lane', () => {
  const wall = -9.75;
  const edge = stairSlabEdge(wall + 1e-12, wall);
  assert.ok(edge < wall - 0.01 && edge > wall - 0.2);
  assert.equal(stairSlabEdge(wall + 3.1, wall), wall + 3.1);
});

test('Flat roof covers the upper wall and corner posts without changing gables', () => {
  for (const floors of [1, 2, 4, 6]) {
    const { lastWall, postHeight } = roofJunction(true, 6, floors);
    const top = floors * 6;
    for (const y of [postHeight, top - 6 + lastWall]) {
      assert.ok(y > top - 0.6 && y < top - 0.05);
    }
    assert.deepEqual(roofJunction(false, 6, floors), { lastWall: 6, postHeight: top + 0.2 });
  }
});

test('Parapet rails cover the rectangular rim once, including all four corners', () => {
  const rails = [];
  parapet((mat, w, h, d, x, y, z, options) => {
    assert.equal(options.collide, false);
    assert.equal(y - h / 2, 24);
    rails.push(new Box3().setFromCenterAndSize(new Vector3(x, y, z), new Vector3(w, h, d)));
  }, 'trim', 17.1, 15.1, 24);
  assert.equal(rails.length, 4);
  for (const x of [-8.4, 0, 8.4]) for (const z of [-7.4, 0, 7.4]) {
    const hits = rails.filter(r => r.containsPoint(new Vector3(x, 24.5, z)));
    assert.equal(hits.length, x || z ? 1 : 0);
  }
  for (const [i, rail] of rails.entries()) for (const other of rails.slice(i + 1)) {
    const size = rail.clone().intersect(other).getSize(new Vector3());
    assert.ok(size.x * size.z < 1e-8);
  }
});

test('Highcastle gates meet the walls and lintel without sharing exposed faces', () => {
  for (const alongX of [true, false]) for (const side of [-1, 1]) {
    const boxes = [], blocks = [];
    const kit = {
      box(mat, w, h, d, x, y, z, options) {
        const [u, span] = alongX ? [x, w] : [z, d];
        assert.equal(Math.sign(alongX ? z : x), side);
        boxes.push({ left: u - span / 2, right: u + span / 2, options });
      },
      block(...args) { blocks.push(args); },
    };
    gate(kit, side, alongX, 52, 'trim');
    const [left, right, lintel] = boxes;
    assert.ok(left.options.block && right.options.block && lintel.options.collide);
    assert.ok(Math.abs(left.right + 5) < 1e-6 && Math.abs(right.left - 5) < 1e-6);
    assert.equal(lintel.left, -5);
    assert.equal(lintel.right, 5);
    for (const half of [-1, 1]) {
      boxes.length = 0;
      castleWall(kit, side, alongX, 52, half, 'wall', 'trim');
      const end = half < 0 ? left.left : right.right;
      const near = box => half < 0 ? box.right : box.left;
      assert.ok(Math.abs(near(boxes[0]) - end) < 1e-6);
      assert.ok(boxes.slice(1).every(box => half * (near(box) - end) > 0));
      assert.deepEqual(blocks.pop(), alongX
        ? [half * 28.5, side * 52, 23.5, 1.2, -4, 8]
        : [side * 52, half * 28.5, 1.2, 23.5, -4, 8]);
    }
  }
});
