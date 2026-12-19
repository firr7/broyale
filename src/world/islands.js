import * as THREE from 'three';
import { scene } from '../engine/scene.js';
import { ISLANDS, THEMES, locations, terrainY } from './terrain.js';

/* =====================================================================
   Island mesh
   ===================================================================== */
function makeIsland() {
  // one sea for both islands
  const water = new THREE.Mesh(new THREE.CircleGeometry(4400, 96), new THREE.MeshStandardMaterial({ color: '#4a7a7e', roughness: 0.3, metalness: 0.15 }));
  water.rotation.x = -Math.PI / 2;
  water.position.set(1300, -10.5, 150);
  water.receiveShadow = true;
  scene.add(water);
  buildLand(ISLANDS.main, 170, 460);
  buildLand(ISLANDS.arena, 64, 220);
}

/** Ground mesh (polar grid out to the coastline, vertex-coloured) and the beach strip of one island. */
function buildLand(isl, rings, segments) {
  const vertices = [], colors = [], indices = [];
  const grass = new THREE.Color('#617c4d'), grassDark = new THREE.Color('#4f6b40'), sandTint = new THREE.Color('#c6b67d');
  const highTint = new THREE.Color('#89905d');
  const wheat = new THREE.Color('#c9b061'), wheatDark = new THREE.Color('#a9a04f'), gravel = new THREE.Color('#8f8b80'), moss = new THREE.Color('#7fa37a');
  const plazaColors = Object.fromEntries(Object.entries(THEMES).map(([key, theme]) => [key, new THREE.Color(theme.plaza)]));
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
      for (const place of locations) {
        const d = Math.hypot(x - place.x, z - place.z);
        if (d > 95) continue;
        const theme = place.theme;
        if (theme === 'farm' && d > 40 && d < 85) {
          // striped wheat fields around the farm
          const stripe = Math.sin((x * 0.6 + z * 0.8) * 0.32) > 0 ? wheat : wheatDark;
          tint.lerp(stripe, 0.75 * (1 - THREE.MathUtils.smoothstep(d, 70, 85)));
        }
        if (theme === 'quarry' && d < 75) tint.lerp(gravel, 0.75 * (1 - THREE.MathUtils.smoothstep(d, 45, 75)));
        if (theme === 'springs' && d < 60) tint.lerp(moss, 0.5 * (1 - THREE.MathUtils.smoothstep(d, 30, 60)));
        if (theme === 'industrial' && d < 55) tint.lerp(gravel, 0.45 * (1 - THREE.MathUtils.smoothstep(d, 35, 55)));
        if (d < 22) tint.lerp(plazaColors[theme], (1 - THREE.MathUtils.smoothstep(d, 12, 22)) * 0.85);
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
  const land = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  land.receiveShadow = true;
  scene.add(land);

  const shoreVertices = [], shoreIndices = [];
  const shoreInner = 0.84, shoreOuter = 0.96;
  // enough rings that the sand follows the curve of the coast instead of floating above it
  const shoreRings = 16;
  for (let ring = 0; ring <= shoreRings; ring++) {
    const t = shoreInner + (shoreOuter - shoreInner) * (ring / shoreRings);
    for (let segment = 0; segment <= segments; segment++) {
      const angle = (segment / segments) * Math.PI * 2;
      const radius = t * isl.coast(angle);
      const x = isl.x + Math.cos(angle) * radius, z = isl.z + Math.sin(angle) * radius;
      shoreVertices.push(x, terrainY(x, z) + 0.12, z);
      if (ring < shoreRings && segment < segments) {
        const inner = ring * (segments + 1) + segment, outer = inner + segments + 1;
        shoreIndices.push(inner, inner + 1, outer, inner + 1, outer + 1, outer);
      }
    }
  }
  const shoreGeometry = new THREE.BufferGeometry();
  shoreGeometry.setAttribute('position', new THREE.Float32BufferAttribute(shoreVertices, 3));
  shoreGeometry.setIndex(shoreIndices);
  shoreGeometry.computeVertexNormals();
  const beach = new THREE.Mesh(shoreGeometry, new THREE.MeshStandardMaterial({ color: '#c4b585', side: THREE.DoubleSide, roughness: 1 }));
  scene.add(beach);
}

export { makeIsland };
