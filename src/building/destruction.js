import * as THREE from 'three';
import { terrainY } from '../world/terrain.js';
import { pieces, ZERO_MATRIX, restorePiece } from '../world/pieces.js';
import { invalidateShadows, shadowDirtyNear } from './shadows.js';
import { builds, destroyBuild, clearBuilds, collapseQueue, queueCollapse, regroundBuilds } from './structures.js';
import { rand } from '../core/math.js';
import { spawnImpact } from '../graphics/effects.js';
import { playTone } from '../engine/audio.js';
import { player } from '../match/player.js';
import { match } from '../match/session.js';
import { isClient, isOnlineHost } from '../network/session.js';
import { broadcast } from '../network/transport.js';

/** Make a piece vanish (its triangles collapse, its colliders stop, its instances shrink to nothing). */
export let stairsBroken = false;
const brokenPieces = [];
function breakPiece(p) {
  if (p.broken) return;
  p.broken = true;
  p.hp = 0;
  brokenPieces.push(p);
  if (p.kind === 'STAIRS') stairsBroken = true;
  for (const r of p.ranges) {
    const attr = r.geometry.attributes.position;
    if (!r.saved) r.saved = attr.array.slice(r.start * 3, (r.start + r.count) * 3);
    attr.array.fill(0, r.start * 3, (r.start + r.count) * 3);
    attr.addUpdateRange(r.start * 3, r.count * 3);
    attr.needsUpdate = true;
  }
  for (const c of p.colliders) c.dead = true;
  for (const it of p.inst) {
    it.mesh.setMatrixAt(it.index, ZERO_MATRIX);
    it.mesh.instanceMatrix.addUpdateRange(it.index * 16, 16);
    it.mesh.instanceMatrix.needsUpdate = true;
  }
  if (p.onBreak) p.onBreak();
  const box = pieceBounds(p);
  shadowDirtyNear((box.min.x + box.max.x) / 2, (box.min.z + box.max.z) / 2, box.min.y);
  // what stood on it: the rest of a house (online, the host works that out), builds
  if (!isClient()) {
    if (p.house) settleHouse(p.house);
    regroundBuilds(box);
  }
}
/** Where a map piece is (worked out once, from its triangles or its instances). */
function pieceBounds(p) {
  if (p.bounds) return p.bounds;
  const box = new THREE.Box3(), v = new THREE.Vector3();
  for (const r of p.ranges) {
    const a = r.saved || r.geometry.attributes.position.array.subarray(r.start * 3, (r.start + r.count) * 3);
    for (let i = 0; i < a.length; i += 3) box.expandByPoint(v.set(a[i], a[i + 1], a[i + 2]));
  }
  for (const it of p.inst) box.expandByPoint(v.setFromMatrixPosition(it.matrix)).expandByScalar(4);
  for (const c of p.colliders) box.expandByPoint(v.set(c.x, c.y0 > -1e8 ? c.y0 : terrainY(c.x, c.z), c.z));
  if (box.isEmpty()) box.setFromCenterAndSize(v.set(p.x || 0, p.y || 0, p.z || 0), v.clone().setScalar(2));
  return (p.bounds = box);
}
/** The parts of a house or tall building that stood on what's gone come down (the host / offline decides). */
function settleHouse(h) {
  const S = h.storeys, out = [];
  const gone = (p) => !p || p.broken || p.falling;
  if (!S) {
    // a house: the roof stays up while one of the outside walls does
    if (h.support && h.support.walls.every(gone)) out.push([h.roofPiece, 0]);
  } else {
    // a storey whose four walls are all gone brings down everything above it; a floor that's gone brings down
    // what stood on it (the next flight of stairs, the furniture, the stair housing on the roof)
    let s0 = S.n;
    for (let s = 0; s < S.n; s++) if (S.wallPieces[s].every(gone)) { s0 = s; break; }
    for (let k = 1; k <= S.n; k++) {
      const lvl = Math.max(0, k - s0);
      if (k > s0) {
        out.push([S.slabPieces[k], lvl]);
        if (k < S.n) for (const w of S.wallPieces[k]) out.push([w, lvl]);
      }
      if (k > s0 || gone(S.slabPieces[k])) {
        if (k < S.flights) out.push([S.flightPieces[k], lvl]);
        for (const f of S.furniture[k] || []) out.push([f, lvl]);
        if (k === S.n && S.bulkPiece) out.push([S.bulkPiece, lvl]);
      }
    }
  }
  for (const [p, lvl] of out) if (!gone(p)) queueCollapse(p, 0.25 + lvl * 0.18);
}
/** Pieces whose time to come down has come (each frame). */
function updateCollapses() {
  if (!collapseQueue.length) return;
  const now = match.time;
  for (let i = collapseQueue.length - 1; i >= 0; i--) {
    const { p, at } = collapseQueue[i];
    if (at > now) continue;
    collapseQueue.splice(i, 1);
    if (p.build) {
      if (!builds.has(p.id)) continue;
      destroyBuild(p);
    } else {
      if (p.broken) continue;
      const box = pieceBounds(p), c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
      for (let k = 0; k < 5; k++) spawnImpact(c.clone().add(new THREE.Vector3(rand(-0.5, 0.5) * size.x, rand(-0.5, 0.5) * size.y, rand(-0.5, 0.5) * size.z)), '#cdbb93');
      const d = Math.hypot(c.x - player.pos.x, c.z - player.pos.z);
      if (d < 120) playTone(70, 0.22, 0.18 * (1 - d / 120), 'sawtooth');
      breakPiece(p);
    }
    if (isOnlineHost()) broadcast({ t: 'ph', i: p.id, hp: 0 });
  }
}
/** Every map piece back as it was, all builds gone (a new match). */
function resetDestruction() {
  for (const p of brokenPieces) restorePiece(p);
  brokenPieces.length = 0;
  stairsBroken = false;
  for (const p of pieces) { p.hp = p.maxHp; p.falling = false; }
  clearBuilds();
  invalidateShadows();
}

export { brokenPieces, breakPiece, updateCollapses, resetDestruction };
