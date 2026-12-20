import * as THREE from 'three';
import { scene } from '../engine/scene.js';
import { TAU, rand } from '../core/math.js';
import { sharedVertices } from './sharedVertices.js';

/* =====================================================================
   Clouds (give the bus flight a strong sense of speed)
   ===================================================================== */
const cloudCount = 150;
const clouds = new THREE.InstancedMesh(
  sharedVertices(new THREE.IcosahedronGeometry(1, 1)),
  new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, transparent: true, opacity: 0.8, flatShading: true, depthWrite: false }),
  cloudCount,
);
(() => {
  const node = new THREE.Object3D();
  let index = 0;
  while (index < cloudCount) {
    const angle = Math.random() * TAU, radius = 60 + Math.sqrt(Math.random()) * 560;
    const cx = Math.cos(angle) * radius, cz = Math.sin(angle) * radius;
    const high = Math.random() < 0.45;
    const cy = high ? rand(74, 96) : rand(30, 46);
    const puffs = 3 + Math.floor(Math.random() * 3);
    for (let p = 0; p < puffs && index < cloudCount; p++, index++) {
      node.position.set(cx + rand(-10, 10), cy + rand(-1.5, 1.5), cz + rand(-8, 8));
      node.scale.set(rand(7, 14), rand(2.2, 4), rand(6, 11));
      node.rotation.set(0, Math.random() * TAU, 0);
      node.updateMatrix();
      clouds.setMatrixAt(index, node.matrix);
    }
  }
  clouds.instanceMatrix.needsUpdate = true;
})();
scene.add(clouds);

export { clouds };
