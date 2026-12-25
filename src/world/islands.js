import * as THREE from 'three';
import { scene } from '../engine/scene.js';
import { districts } from '../config/districts.js';
import { ISLANDS, locations, terrainY } from './terrain.js';
import { lookKind } from '../graphics/look/materials.js';

const landMeshes = new Map(); // island id → its ground

/* =====================================================================
   Island mesh
   ===================================================================== */
function makeIsland() {
  // one sea for both islands
  const sea = new THREE.CircleGeometry(4400, 96);
  sea.setAttribute('aShore', new THREE.Float32BufferAttribute(new Float32Array(sea.attributes.position.count).fill(80), 1));
  const water = new THREE.Mesh(sea, lookKind(new THREE.MeshStandardMaterial({ color: '#258ba1', roughness: 0.3, metalness: 0.15 }), 'sea'));
  water.rotation.x = -Math.PI / 2;
  water.position.set(1300, -10.5, 150);
  water.receiveShadow = true;
  // Drawing order: houses, trees and people, then the ground they hide, then the sea, then the sky. Every pixel of
  // ground and sea is costly, and the sea lies under the whole island: drawn first, it was all painted for nothing.
  water.renderOrder = 2;
  scene.add(water);
  buildLand(ISLANDS.main, 170, 460);
  buildLand(ISLANDS.arena, 64, 220);
}

/** Ground mesh (polar grid out to the coastline, vertex-coloured) and the beach strip of one island. */
function buildLand(isl, rings, segments) {
  const vertices = [], colors = [], indices = [];
  const grass = new THREE.Color('#659046'), grassDark = new THREE.Color('#477739'), sandTint = new THREE.Color('#e1b976');
  const highTint = new THREE.Color('#9eaa57');
  const beach = new THREE.Color('#d6b77c');
  const paints = locations.filter(p => p.island === isl.id).map(p => ({
    ...p, soil: new THREE.Color(districts[p.name].soil), plaza: new THREE.Color(districts[p.name].path),
  }));
  const tint = new THREE.Color();
  for (let ring = 0; ring <= rings; ring++) {
    const t = ring / rings;
    for (let segment = 0; segment <= segments; segment++) {
      const angle = (segment / segments) * Math.PI * 2;
      const radius = t * isl.coast(angle);
      const x = isl.x + Math.cos(angle) * radius;
      const z = isl.z + Math.sin(angle) * radius;
      const y = terrainY(x, z);
      vertices.push(x, y, z);
      const patch = 0.5 + 0.5 * Math.sin(x * 0.11 + Math.cos(z * 0.07) * 2) * Math.cos(z * 0.09 - x * 0.02);
      tint.copy(grass).lerp(grassDark, patch * 0.6);
      tint.lerp(sandTint, THREE.MathUtils.clamp((t - 0.78) * 3, 0, 0.72));
      tint.lerp(highTint, THREE.MathUtils.clamp((y - 7) / 16, 0, 0.28));
      // Sand is part of the ground, so a second beach mesh cannot cover
      // roads or float above the actual terrain near coastal buildings.
      tint.lerp(beach, THREE.MathUtils.smoothstep(t, 0.81, 0.86));
      for (const place of paints) {
        const d = Math.hypot(x - place.x, z - place.z);
        if (d > 100) continue;
        const fade = 1 - THREE.MathUtils.smoothstep(d, place.padInner || 46, 98);
        const stripe = place.theme === 'farm' ? 0.12 * Math.sin((x * 0.6 + z * 0.8) * 0.42) : 0;
        tint.lerp(place.soil, fade * (0.73 + stripe + patch * 0.12));
        if (d < 23) tint.lerp(place.plaza, (1 - THREE.MathUtils.smoothstep(d, 9, 23)) * 0.65);
      }
      colors.push(tint.r, tint.g, tint.b);
      if (ring < rings && segment < segments) {
        const a = ring * (segments + 1) + segment;
        const b = a + segments + 1;
        indices.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const land = new THREE.Mesh(geometry, lookKind(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }), 'terrain'));
  landMeshes.set(isl.id, land);
  land.receiveShadow = true;
  land.renderOrder = 1;
  scene.add(land);

  makeReef(isl, segments);
}

// Find the waterline on each radial slice, including near the flattened
// villages. Blend a shallow lagoon back into the open sea, in one draw.
function reefGeometry(isl, segments) {
  const pos = [], colors = [], indices = [], shore = []; // shore: metres from the waterline
  const bands = [-9, 0, 1, 2.4, 5, 14, 34, 52];
  const palette = ['#89e9cd', '#83e7d2', '#effff3', '#80e7d9', '#44ccbc', '#17acae', '#238da4', '#258ba1'].map(hex => new THREE.Color(hex));
  const color = new THREE.Color();
  for (let i = 0; i <= segments; i++) {
    const a = i / segments * Math.PI * 2, dx = Math.cos(a), dz = Math.sin(a);
    const coast = isl.coast(a);
    let lo = coast * 0.84, hi = coast;
    for (let n = 0; n < 10; n++) {
      const r = (lo + hi) / 2;
      if (terrainY(isl.x + r * dx, isl.z + r * dz) > -10.5) lo = r;
      else hi = r;
    }
    const swell = 1 + 0.28 * Math.sin(a * 23) + 0.12 * Math.cos(a * 37);
    for (const [j, width] of bands.entries()) {
      const radius = hi + width * swell, v = pos.length / 3;
      pos.push(isl.x + radius * dx, -10.39, isl.z + radius * dz);
      color.copy(palette[j]);
      if (j === 2) color.lerp(palette[3], 0.5 + 0.5 * Math.sin(53 * a));
      colors.push(color.r, color.g, color.b);
      shore.push(j === bands.length - 1 ? 80 : width * swell);
      if (i < segments && j + 1 < bands.length) {
        const next = v + bands.length;
        indices.push(v, next, v + 1, next, next + 1, v + 1);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('aShore', new THREE.Float32BufferAttribute(shore, 1));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function makeReef(isl, segments) {
  const reef = new THREE.Mesh(reefGeometry(isl, segments),
    lookKind(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.15 }), 'sea'));
  reef.receiveShadow = true;
  reef.renderOrder = 2;
  scene.add(reef);
  // Basalt stacks beyond the playable beach. No global random draws.
  const groups = isl.id === 'main' ? 17 : 5;
  const stacks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.61, 1, 1, 6),
    lookKind(new THREE.MeshStandardMaterial({ flatShading: true }), 'surface'), groups * 5);
  const node = new THREE.Object3D();
  for (let i = 0; i < groups; i++) {
    const a = (i + 0.3 * Math.cos(i * 42)) * Math.PI * 2 / groups;
    for (let j = 0; j < 5; j++) {
      const theta = a + (j - 2) * 9 / isl.max;
      const r = isl.coast(theta) + 31 + 18 * Math.sin(i * 77) + 5 * Math.sin(4 * j);
      const h = (1 + 0.35 * Math.sin(i * 15)) * [7, 14, 26, 10, 4][j];
      const w = 3 + h * 0.33;
      node.position.set(isl.x + r * Math.cos(theta), -12 + h * 0.5, isl.z + r * Math.sin(theta));
      node.scale.set(w, h, w);
      node.rotation.set(0.18 * Math.sin(i + j), theta + j, 0.14);
      node.updateMatrix();
      stacks.setMatrixAt(i * 5 + j, node.matrix);
      stacks.setColorAt(i * 5 + j, new THREE.Color(j % 2 ? '#526577' : '#35485c'));
    }
  }
  stacks.castShadow = true;
  scene.add(stacks);
}

export { makeIsland, landMeshes };
