import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { sharedVertices } from '../src/graphics/sharedVertices.js';

test('a tree crown shares its corners and keeps its triangles, positions and normals', () => {
  const original = new THREE.IcosahedronGeometry(1, 1);
  const crown = sharedVertices(new THREE.IcosahedronGeometry(1, 1));
  assert.equal(original.attributes.position.count, 240);
  assert.equal(crown.attributes.position.count, 42);
  assert.equal(crown.index.count, 240);
  const p = original.attributes.position, n = original.attributes.normal;
  const sp = crown.attributes.position, sn = crown.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    const j = crown.index.getX(i);
    for (const [a, b] of [[p, sp], [n, sn]]) {
      assert.ok(Math.abs(a.getX(i) - b.getX(j)) + Math.abs(a.getY(i) - b.getY(j)) + Math.abs(a.getZ(i) - b.getZ(j)) < 1e-6);
    }
  }
});
