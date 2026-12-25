import * as THREE from 'three';
import { pieceOfHit } from '../world/pieces.js';
import { buildOcc, rayBuild, buildRayHit } from '../building/structures.js';
import { occluders, broadTrunks, pineTrunks, rocks } from '../world/nature.js';
import { OCC_CELL, nextRayStamp, occKey } from './occlusionGrid.js';

/*
 * Sight lines and bullets are checked against walls, trunks and rocks. Testing every one of them for every ray
 * (thousands of tree instances, 200 buildings) was a big share of the frame with 30 players, so the occluders are
 * put on a coarse grid once: a ray only looks at what lies in the cells it crosses, box first, triangles last.
 */

let occBuiltFor = -1;
const occGrid = new Map();

function buildOccluderGrid() {
  occGrid.clear();
  const m = new THREE.Matrix4();
  const add = (item) => {
    const b = item.box;
    for (let cx = Math.floor(b.min.x / OCC_CELL); cx <= Math.floor(b.max.x / OCC_CELL); cx++) {
      for (let cz = Math.floor(b.min.z / OCC_CELL); cz <= Math.floor(b.max.z / OCC_CELL); cz++) {
        const key = occKey(cx, cz);
        if (!occGrid.has(key)) occGrid.set(key, []);
        occGrid.get(key).push(item);
      }
    }
  };
  for (const mesh of occluders) {
    mesh.updateMatrixWorld(true);
    const g = mesh.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    if (!g.boundingSphere) g.computeBoundingSphere();
    if (mesh.isInstancedMesh) {
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, m);
        const matrix = new THREE.Matrix4().multiplyMatrices(mesh.matrixWorld, m);
        add({ mesh, matrix, box: g.boundingBox.clone().applyMatrix4(matrix), stamp: 0, piece: mesh.userData.instPieces?.[i] || null });
      }
    } else add({ mesh, matrix: null, box: g.boundingBox.clone().applyMatrix4(mesh.matrixWorld), stamp: 0 });
  }
  occBuiltFor = occSignature();
}
// rebuilt if anything was added since (the world is built before the first match, so in practice once, while loading)
const occSignature = () => occluders.length * 1e6 + broadTrunks.count + pineTrunks.count * 1e3 + rocks.count * 7;
const prepareSight = () => { if (occBuiltFor !== occSignature()) buildOccluderGrid(); };
const occHits = [];
const occProbe = new THREE.Mesh();
const occPoint = new THREE.Vector3(), occEnd = new THREE.Vector3();
/**
 * First wall, trunk, rock or build along the raycaster's ray within its far distance (or, with `any`, just whether
 * there is one). The hit says which breakable piece it is (null for things that don't break, like the ground floor).
 */
function occluderHit(rc, any = false, withBuilds = true) {
  prepareSight();
  const { origin, direction } = rc.ray;
  occEnd.copy(origin).addScaledVector(direction, Math.min(rc.far, 3000)); // (a ray without a far limit: as far as the map goes)
  const x0 = Math.floor(Math.min(origin.x, occEnd.x) / OCC_CELL), x1 = Math.floor(Math.max(origin.x, occEnd.x) / OCC_CELL);
  const z0 = Math.floor(Math.min(origin.z, occEnd.z) / OCC_CELL), z1 = Math.floor(Math.max(origin.z, occEnd.z) / OCC_CELL);
  const stamp = nextRayStamp();
  let best = null;
  for (let cx = x0; cx <= x1; cx++) {
    for (let cz = z0; cz <= z1; cz++) {
      if (withBuilds && buildOcc.size) {
        const list = buildOcc.get(occKey(cx, cz));
        if (list) {
          for (const b of list) {
            if (b.stamp === stamp) continue;
            b.stamp = stamp;
            const d = rayBuild(rc.ray, b);
            if (d < 0 || d > rc.far || d < rc.near || (best && d >= best.distance)) continue;
            const hit = { distance: d, point: rc.ray.at(d, new THREE.Vector3()), piece: b };
            if (any) return hit;
            best = hit;
          }
        }
      }
      const items = occGrid.get(occKey(cx, cz));
      if (!items) continue;
      for (const item of items) {
        if (item.stamp === stamp) continue;
        item.stamp = stamp;
        if (item.piece && item.piece.broken) continue;
        let enter = 0; // (a ray starting inside the box: intersectBox would give the exit point)
        if (!item.box.containsPoint(origin)) {
          if (!rc.ray.intersectBox(item.box, occPoint)) continue;
          enter = occPoint.distanceTo(origin);
        }
        if (enter > rc.far || (best && enter >= best.distance)) continue;
        occHits.length = 0;
        if (item.matrix) {
          occProbe.geometry = item.mesh.geometry;
          occProbe.material = item.mesh.material;
          occProbe.matrixWorld.copy(item.matrix);
          occProbe.raycast(rc, occHits);
        } else item.mesh.raycast(rc, occHits);
        for (const hit of occHits) {
          if (hit.distance > rc.far || hit.distance < rc.near) continue;
          if (any) return hit;
          if (!best || hit.distance < best.distance) best = { distance: hit.distance, point: hit.point.clone(), piece: item.piece || pieceOfHit(item.mesh, hit) };
        }
      }
    }
  }
  return best;
}

const losRay = new THREE.Raycaster();
const losFrom = new THREE.Vector3(), losTo = new THREE.Vector3();
function hasLineOfSight(a, b) {
  return sightLine(a, b) === 0;
}
/** 0: clear; 1: only builds in the way (bots shoot or knock those down); 2: the map (walls, trees, rocks) in the way. */
function sightLine(a, b) {
  losFrom.set(a.x, a.y + 2.7, a.z);
  losTo.set(b.x, b.y + 2.4, b.z).sub(losFrom);
  const distance = losTo.length();
  if (distance < 1) return 0;
  losRay.set(losFrom, losTo.divideScalar(distance));
  losRay.far = distance - 0.6;
  if (occluderHit(losRay, true, false)) return 2;
  if (!buildOcc.size) return 0;
  const hit = buildRayHit(losRay.ray, losRay.far);
  sightLine.build = hit ? hit.piece : null;
  if (hit) sightLine.point.copy(hit.point);
  return hit ? 1 : 0;
}
sightLine.build = null;
sightLine.point = new THREE.Vector3();

export { prepareSight, occluderHit, hasLineOfSight, sightLine };
