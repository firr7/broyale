import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { districts } from '../src/config/districts.js';
import { square } from '../src/world/streets.js';

// Count upward-facing surfaces including those hidden by another layer.
// An aerial view can expose even invisible overlaps as the camera moves.
function paving(name, theme, angle) {
  const tiles = [];
  function geo(color, geometry, x, y, z, options) {
    assert.equal(options.collide, false);
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color }));
    mesh.position.set(x, y, z);
    if (options.rot) mesh.rotation.set(...options.rot, 'YXZ');
    mesh.updateMatrixWorld();
    tiles.push(mesh);
  }
  const kit = {
    geo,
    box(color, w, h, d, x, y, z, options) {
      geo(color, new THREE.BoxGeometry(w, h, d), x, y, z, options);
    },
    cyl(color, upper, lower, h, x, y, z, options) {
      geo(color, new THREE.CylinderGeometry(upper, lower, h, options.seg, 1, options.open), x, y, z, options);
    },
  };
  const sin = Math.sin(angle), cos = Math.cos(angle);
  const house = { district: name, x: sin * 32, z: cos * 32, sin: -sin, cos: -cos, d: 14 };
  square({ name, theme, x: 0, z: 0 }, kit, [house]);
  return (distance, side = 0, yaw = angle) => {
    const x = Math.sin(yaw) * distance + Math.cos(yaw) * side;
    const z = Math.cos(yaw) * distance - Math.sin(yaw) * side;
    const ray = new THREE.Raycaster(new THREE.Vector3(x, 2, z), new THREE.Vector3(0, -1, 0));
    return [...new Set(ray.intersectObjects(tiles, false).map(hit => hit.object))]
      .map(mesh => '#' + mesh.material.color.getHexString());
  };
}

test('Highcastle has one paving surface across each avenue and its borders', () => {
  const at = paving('HIGHCASTLE', 'castle', Math.PI / 4);
  const { path } = districts.HIGHCASTLE;
  for (let i = 0; i < 4; i++) {
    for (const side of [-1, 1]) {
      const yaw = i * Math.PI / 2;
      for (const distance of [13, 30, 55]) {
        assert.deepEqual(at(distance, side * 3.9, yaw), [path]);
        assert.deepEqual(at(distance, side * 4.25, yaw), ['#7a7068']);
        assert.deepEqual(at(distance, side * 4.6, yaw), []);
      }
    }
  }
  assert.deepEqual(at(5), [path]);
  assert.deepEqual(at(11.8, 0, 0), ['#7a7068']);
});

test('Rotated footpaths and boardwalks have adjacent trim and planks', () => {
  for (const [name, theme] of [['HIGHCASTLE', 'castle'], ['CRYSTAL SPRINGS', 'springs'], ['COVE POINT', 'harbor']]) {
    const at = paving(name, theme, Math.PI / 4);
    for (const side of [-1, 1]) {
      for (let i = 0; i < 100; i++) assert.equal(at(13.037 + i * 0.1, side * 1.8).length, 1, name);
    }
    assert.deepEqual(at(4.5), [districts[name].path]);
  }
});

test('Off-axis paths meet the polygonal plaza without gaps or double faces', () => {
  for (const [name, theme, radius] of [['COVE POINT', 'harbor', 10], ['CRYSTAL SPRINGS', 'springs', 12], ['PINEWATCH', 'pines', 7]]) {
    for (const yaw of [0.19, -1.92, 3.09]) {
      const at = paving(name, theme, yaw);
      for (const side of [-1.85, 0.15, 1.65]) {
        for (let i = 0; i < 50; i++) {
          const d = radius - 1.13 + i * 0.035;
          assert.equal(at(d, side).length, 1, name + ' at ' + d);
        }
      }
    }
  }
});
