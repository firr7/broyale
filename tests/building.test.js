import test from 'node:test';
import assert from 'node:assert/strict';
import { Box3, Vector3, Matrix4, Ray } from 'three';
import { BUILD_G as G, BUILD_H as H, RAMP_TURN } from '../src/config/building.js';
import { validMask, gridSize, editName } from '../src/building/patterns.js';
import { buildGeo, editedShapes, tileBoxes, tileIndex, RAMP_SLAB } from '../src/building/shapes.js';

const allowed = {
  wall: [0, 8, 16, 32, 40, 9, 18, 36, 27, 54, 448, 504, 73, 292, 64, 256, 200, 416],
  floor: [0, 1, 2, 4, 8, 3, 5, 10, 12, 7, 11, 13, 14],
  ramp: [0, 7, 448, 63, 504, 455],
};
const bounds = geo => new Box3().setFromBufferAttribute(geo.attributes.position);
const shapes = (type, mask) => mask ? editedShapes(type, mask) : buildGeo[type];
const close = (x, y) => assert.ok(Math.abs(x - y) < 1e-5, `${x} ≠ ${y}`);

test('Only listed edit patterns are accepted, including when a peer sends a mask', () => {
  for (const [type, masks] of Object.entries(allowed)) {
    for (let mask = 0; mask <= 512; mask++) assert.equal(validMask(type, mask), masks.includes(mask), type + mask);
    for (const bad of [null, undefined, true, '0', -1, 1.5, 2 ** 32, NaN]) assert.equal(validMask(type, bad), false);
    for (const mask of masks) {
      assert.ok(editName(type, mask));
      for (const geo of shapes(type, mask)) {
        assert.ok(!bounds(geo).isEmpty());
        for (const attr of Object.values(geo.attributes)) assert.ok(attr.array.every(Number.isFinite));
      }
    }
  }
});

test('Grid picking round-trips every tile, including all four rotated ramps', () => {
  for (const type of Object.keys(allowed)) {
    const n = type === 'floor' ? 2 : 3;
    assert.equal(gridSize(type), n);
    const boxes = tileBoxes(type, 0);
    assert.equal(boxes.length, n * n);
    for (const box of boxes) {
      const center = box.getCenter(new Vector3());
      assert.equal(tileIndex(type, center), box.tile);
      if (type !== 'ramp') continue;
      for (const angle of RAMP_TURN) {
        const transform = new Matrix4().makeRotationY(angle).multiply(RAMP_SLAB);
        const point = center.clone().applyMatrix4(transform);
        close(point.y, H * ((box.tile % n) + 0.5) / n + center.y);
        assert.equal(tileIndex(type, point.applyMatrix4(transform.invert())), box.tile);
      }
    }
  }
  assert.equal(tileIndex('floor', new Vector3(G/2 + 0.01, 0, 0)), -1);
});

test('Floor openings remove the same quarters from the deck and ray tests', () => {
  for (const mask of allowed.floor) {
    for (const box of tileBoxes('floor', 0)) {
      const p = box.getCenter(new Vector3());
      const solid = !(mask & (1 << box.tile));
      assert.equal(tileBoxes('floor', mask).some(b => b.containsPoint(p)), solid);
      const panel = shapes('floor', mask)[0];
      const verts = panel.attributes.position;
      let found = false;
      for (let i = 0; i < verts.count; i++) {
        if (verts.getX(i) * p.x > 0.01 && verts.getZ(i) * p.z > 0.01) found = true;
      }
      assert.equal(found, solid);
    }
  }
});

test('The ramp stays in its cell and the floor rim never rises above its foot', () => {
  const rim = bounds(buildGeo.floor[1]).max.y;
  for (const mask of allowed.ramp) {
    const [panel, frame] = shapes('ramp', mask);
    for (const tile of tileBoxes('ramp', 0)) {
      const center = tile.getCenter(new Vector3());
      assert.equal(tileBoxes('ramp', mask).some(b => b.containsPoint(center)), !(mask & (1 << tile.tile)));
    }
    for (const geo of [panel, frame]) {
      close(bounds(geo).min.x, -G/2);
      close(bounds(geo).max.x, G/2);
    }
    const verts = panel.attributes.position;
    for (const x of [-G/2, G/2]) {
      let top = -Infinity;
      for (let i = 0; i < verts.count; i++) if (Math.abs(verts.getX(i) - x) < 1e-5) top = Math.max(top, verts.getY(i));
      close(top, rim + (x < 0 ? 0 : H));
    }
  }
});

test('Rays pass through doors, windows and arches and respect mirrored cuts', () => {
  const blocked = (mask, x, y) => {
    const ray = new Ray(new Vector3(x, y, 4), new Vector3(0, 0, -1));
    return tileBoxes('wall', mask).some(box => ray.intersectsBox(box));
  };
  for (let i = 0; i < 3; i++) {
    const x = (i - 1) * G/3;
    assert.ok(!blocked(9 << i, x, 1) && !blocked(9 << i, x, 3) && blocked(9 << i, x, 5));
    assert.ok(blocked(8 << i, x, 1) && !blocked(8 << i, x, 3) && blocked(8 << i, x, 5));
  }
  for (const sign of [-1, 1]) {
    const arch = sign < 0 ? 27 : 54, cut = sign < 0 ? 200 : 416;
    assert.ok(!blocked(arch, sign * G/6, 4.1) && blocked(arch, sign * 3.3, 4.1));
    assert.ok(blocked(arch, -sign * G/3, 1));
    assert.ok(!blocked(cut, sign * G/3, 4) && blocked(cut, -sign * G/3, 4));
  }
});

test('Both arch frames end horizontally at the free edge and match their collision profile', () => {
  for (const sign of [-1, 1]) {
    const mask = sign < 0 ? 27 : 54;
    const frame = editedShapes('wall', mask)[1].attributes.position;
    const edge = sign * G / 2;
    const end = tileBoxes('wall', mask).find(b => b.min.x === edge || b.max.x === edge);
    assert.ok(end.max.x - end.min.x >= 0.3);
    for (const x of [end.min.x, end.max.x]) {
      let bottom = Infinity;
      for (let i = 0; i < frame.count; i++) {
        if (Math.abs(frame.getX(i) - x) < 1e-5) bottom = Math.min(bottom, frame.getY(i));
      }
      close(bottom, end.min.y);
    }
  }
});

test('Ramp end caps meet the side rails without gaps or coplanar overlap', () => {
  for (const mask of allowed.ramp) {
    const [panel, frame] = shapes('ramp', mask);
    const deck = bounds(panel);
    const pos = frame.attributes.position;
    for (const x of [-G / 2, G / 2]) {
      // At either end only the two longitudinal rails reach the grid line.
      const edges = new Set();
      for (let i = 0; i < pos.count; i++) {
        if (Math.abs(pos.getX(i) - x) < 1e-5) edges.add(pos.getZ(i));
      }
      assert.equal(edges.size, 4);
      const [, innerLeft, innerRight] = [...edges].sort((a, b) => a - b);
      close(deck.min.z, innerLeft);
      close(deck.max.z, innerRight);
    }
  }
});
