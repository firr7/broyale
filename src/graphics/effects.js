import * as THREE from 'three';
import { scene } from '../engine/scene.js';

/* =====================================================================
   Effects: tracers, impacts
   ===================================================================== */
const tracerGeometry = new THREE.BoxGeometry(0.05, 0.05, 1).translate(0, 0, 0.5);
const tracerPool = Array.from({ length: 28 }, () => {
  const mesh = new THREE.Mesh(tracerGeometry, new THREE.MeshBasicMaterial({ color: '#ffe3a0', transparent: true, opacity: 0.85, depthWrite: false }));
  mesh.visible = false;
  mesh.userData.life = 0;
  scene.add(mesh);
  return mesh;
});
let tracerCursor = 0;
function spawnTracer(from, to, color = '#ffe3a0') {
  const mesh = tracerPool[tracerCursor++ % tracerPool.length];
  mesh.position.copy(from);
  mesh.lookAt(to);
  mesh.scale.set(1, 1, Math.max(0.1, from.distanceTo(to)));
  mesh.material.color.set(color);
  mesh.userData.life = 0.09;
  mesh.visible = true;
}
const impactGeometry = new THREE.SphereGeometry(0.35, 6, 4);
const impactPool = Array.from({ length: 14 }, () => {
  const mesh = new THREE.Mesh(impactGeometry, new THREE.MeshBasicMaterial({ color: '#ffb36a', transparent: true, opacity: 0.8, depthWrite: false }));
  mesh.visible = false;
  mesh.userData.life = 0;
  scene.add(mesh);
  return mesh;
});
let impactCursor = 0;
function spawnImpact(point, color = '#ffb36a') {
  const mesh = impactPool[impactCursor++ % impactPool.length];
  mesh.position.copy(point);
  mesh.material.color.set(color);
  mesh.userData.life = 0.18;
  mesh.scale.setScalar(0.4);
  mesh.visible = true;
}
function updateEffects(dt) {
  for (const mesh of tracerPool) {
    if (!mesh.visible) continue;
    mesh.userData.life -= dt;
    if (mesh.userData.life <= 0) mesh.visible = false;
  }
  for (const mesh of impactPool) {
    if (!mesh.visible) continue;
    mesh.userData.life -= dt;
    mesh.scale.multiplyScalar(1 + dt * 7);
    mesh.material.opacity = Math.max(0, mesh.userData.life / 0.18) * 0.8;
    if (mesh.userData.life <= 0) mesh.visible = false;
  }
}

export { tracerPool, spawnTracer, spawnImpact, updateEffects };
