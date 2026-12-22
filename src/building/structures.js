import * as THREE from 'three';
import { addBoxCollider, removeCollider } from '../physics/colliders.js';
import { BUILD_G, BUILD_H, BUILD_HP, RAMP_STEP, BUILD_LIMIT, RAMP_L, BUILD_KINDS, BUILD_LABELS, RAMP_TURN, DIRS } from '../config/building.js';
import { buildSet, addToSet, removeFromSet } from './geometry.js';
import { BUILD_BOX, tileBoxes, RAMP_SLAB } from './shapes.js';
import { validMask } from './patterns.js';
import { shadowDirtyNear } from './shadows.js';
import { mapGround } from '../world/floors.js';
import { clamp, rand } from '../core/math.js';
import { spawnImpact } from '../graphics/effects.js';
import { playTone } from '../engine/audio.js';
import { player } from '../match/player.js';
import { match } from '../match/session.js';
import { OCC_CELL, nextRayStamp, occKey } from '../physics/occlusionGrid.js';
import { isClient } from '../network/session.js';

const builds = new Map();     // id → build
const buildKeys = new Map();  // grid slot → build
const buildCols = new Map();  // grid cell → builds in it (walls: the cell on their +x / +z side)
const buildNear = new Map();  // coarse cell (4×4 grid cells) → builds within a cell of it: quick "nothing here"
const colKey = (ix, iz) => (ix + 4096) * 8192 + (iz + 4096);
const nearKey = (ix, iz) => colKey(Math.floor(ix / 4), Math.floor(iz / 4));
/** Any build close to (x, z)? (one map lookup; most of the island has none) */
const buildsNear = (x, z) => buildNear.has(nearKey(Math.floor(x / BUILD_G), Math.floor(z / BUILD_G)));
let nextBuildId = 1e6;
function allocateBuildId() { return nextBuildId++; }

const buildKey = (spec) => `${spec.k}:${spec.x}:${spec.z}:${Math.round(spec.y * 10)}${spec.k === 0 ? `:${spec.d}` : ''}`;
function buildFrame(spec) {
  const G = BUILD_G, kind = BUILD_KINDS[spec.k];
  const m = new THREE.Matrix4();
  if (kind === 'wall') {
    // d 0: along x on the line z = cell z; d 1: along z on the line x = cell x (its own x runs along −z)
    if (spec.d === 0) m.makeTranslation(spec.x * G + G / 2, spec.y, spec.z * G);
    else m.makeRotationY(Math.PI / 2).setPosition(spec.x * G, spec.y, spec.z * G + G / 2);
  } else if (kind === 'floor') m.makeTranslation(spec.x * G + G / 2, spec.y, spec.z * G + G / 2);
  else m.makeRotationY(RAMP_TURN[spec.d]).setPosition(spec.x * G + G / 2, spec.y, spec.z * G + G / 2);
  return m;
}
const validSpec = (spec) => spec && Number.isInteger(spec.k) && spec.k >= 0 && spec.k < 3 && Number.isInteger(spec.x) && Number.isInteger(spec.z)
  && Math.abs(spec.x) < 2000 && Math.abs(spec.z) < 2000 && Number.isFinite(spec.y) && Math.abs(spec.y) < 1000
  && Number.isInteger(spec.d) && spec.d >= 0 && spec.d < [2, 1, 4][spec.k];

/** Derive movement from the same local boxes as bullets and line of sight.
 * Merge vertically adjacent wall cells so their internal edges aren't ledges. */
function buildParts(b) {
  b.tiles = [];
  b.runs = [];
  if (!b.mask) return;
  if (b.type === 'wall') {
    const columns = new Map();
    for (const { min, max } of tileBoxes(b.type, b.mask)) {
      const prev = columns.get(min.x);
      if (prev && prev.y2 === b.y0 + min.y) prev.y2 = b.y0 + max.y;
      else {
        const run = { a1: min.x, a2: max.x, y1: b.y0 + min.y, y2: b.y0 + max.y };
        b.runs.push(run);
        columns.set(min.x, run);
      }
    }
  } else {
    const scale = b.type === 'ramp' ? BUILD_G / RAMP_L : 1;
    for (const { min, max } of tileBoxes(b.type, b.mask)) {
      b.tiles.push({ u1: min.x * scale + BUILD_G / 2, u2: max.x * scale + BUILD_G / 2, v1: min.z, v2: max.z });
    }
  }
}

function onTile(b, u, v, margin = 0) {
  if (!b.mask) return true;
  for (const t of b.tiles) {
    if (u >= t.u1 - margin && u <= t.u2 + margin && v >= t.v1 - margin && v <= t.v2 + margin) return true;
  }
  return false;
}
function buildColliders(b) {
  const G = BUILD_G, H = BUILD_H, spec = b.spec;
  for (const c of b.colliders) removeCollider(c);
  b.colliders = [];
  if (b.type === 'wall') {
    // whole: one box; edited: one per solid run of each column. Their tops are ledges you step over from a ramp ("/|")
    const runs = b.mask ? b.runs : [{ a1: -G / 2, a2: G / 2, y1: b.y0, y2: b.y0 + H }];
    for (const r of runs) {
      const mid = (r.a1 + r.a2) / 2, half = (r.a2 - r.a1) / 2;
      const c = spec.d === 0 ? addBoxCollider(b.cx + mid, b.cz, 0, half, 0.2, r.y1, r.y2) : addBoxCollider(b.cx, b.cz - mid, 0, 0.2, half, r.y1, r.y2);
      c.step = RAMP_STEP;
      b.colliders.push(c);
    }
  } else if (b.type === 'floor') {
    // (heads don't poke through)
    if (!b.mask) b.colliders.push(addBoxCollider(b.cx, b.cz, 0, G / 2, G / 2, spec.y - 0.9, spec.y - 0.5));
    else for (const t of b.tiles) b.colliders.push(addBoxCollider(b.cx - G / 2 + (t.u1 + t.u2) / 2, b.cz + (t.v1 + t.v2) / 2, 0, (t.u2 - t.u1) / 2, (t.v2 - t.v1) / 2, spec.y - 0.9, spec.y - 0.5));
  }
}
function markNear(b, add) {
  const keys = new Set();
  for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) keys.add(nearKey(b.spec.x + ox, b.spec.z + oz));
  for (const k of keys) {
    const n = (buildNear.get(k) || 0) + (add ? 1 : -1);
    if (n > 0) buildNear.set(k, n); else buildNear.delete(k);
  }
}

/** Put a piece up (everyone does this for every piece; ids come from whoever hosts the match). */
function createBuild(spec, id, owner = '', mask = 0) {
  if (!validSpec(spec) || !validMask(BUILD_KINDS[spec.k], mask)) return null;
  const key = buildKey(spec);
  if (buildKeys.has(key) || builds.size >= BUILD_LIMIT) return null;
  const kind = BUILD_KINDS[spec.k], G = BUILD_G;
  const matrix = buildFrame(spec);
  const b = {
    id, build: true, kind: 'BUILD', type: kind, label: BUILD_LABELS[kind], spec, key, owner, hp: BUILD_HP, maxHp: BUILD_HP, broken: false,
    matrix, y0: spec.y, colliders: [], set: null, slot: -1, mask, born: match.time,
  };
  // for ray tests: the piece's frame (a ramp's slab frame) and its inverse, and its world box
  const test = kind === 'ramp' ? matrix.clone().multiply(RAMP_SLAB) : matrix;
  b.test = test;
  b.inv = test.clone().invert();
  b.box = BUILD_BOX[kind].clone().applyMatrix4(test);
  if (kind === 'wall') {
    b.cx = spec.d === 0 ? spec.x * G + G / 2 : spec.x * G;
    b.cz = spec.d === 0 ? spec.z * G : spec.z * G + G / 2;
  } else {
    b.cx = spec.x * G + G / 2;
    b.cz = spec.z * G + G / 2;
    if (kind === 'ramp') { b.ux = DIRS[spec.d][0]; b.uz = DIRS[spec.d][1]; }
  }
  buildParts(b);
  buildColliders(b);
  addToSet(b, buildSet(kind, b.mask));
  builds.set(id, b);
  buildKeys.set(key, b);
  const ck = colKey(spec.x, spec.z);
  if (!buildCols.has(ck)) buildCols.set(ck, []);
  buildCols.get(ck).push(b);
  markNear(b, true);
  addBuildToOccGrid(b);
  b.grounded = buildGrounded(b);
  shadowDirtyNear(b.cx, b.cz, b.y0);
  return b;
}
/** Edit a piece: the tiles in the mask are knocked out (0: whole again). */
function editBuild(b, mask) {
  if (!builds.has(b.id) || b.mask === mask || !validMask(b.type, mask)) return false;
  removeFromSet(b);
  b.mask = mask;
  buildParts(b);
  buildColliders(b);
  addToSet(b, buildSet(b.type, mask));
  shadowDirtyNear(b.cx, b.cz, b.y0);
  return true;
}

function destroyBuild(b, fx = true) {
  if (!builds.has(b.id)) return;
  b.broken = true;
  b.hp = 0;
  builds.delete(b.id);
  buildKeys.delete(b.key);
  const ck = colKey(b.spec.x, b.spec.z), col = buildCols.get(ck);
  if (col) { col.splice(col.indexOf(b), 1); if (!col.length) buildCols.delete(ck); }
  markNear(b, false);
  for (const c of b.colliders) removeCollider(c);
  removeBuildFromOccGrid(b);
  removeFromSet(b);
  if (fx) {
    const c = b.box.getCenter(new THREE.Vector3());
    for (let i = 0; i < 4; i++) spawnImpact(c.clone().add(new THREE.Vector3(rand(-2, 2), rand(-1.5, 1.5), rand(-2, 2))), '#c99a63');
    const d = Math.hypot(c.x - player.pos.x, c.z - player.pos.z);
    if (d < 90) playTone(95, 0.16, 0.16 * (1 - d / 90), 'sawtooth');
  }
  shadowDirtyNear(b.cx, b.cz, b.y0);
}
function clearBuilds() {
  for (const b of [...builds.values()]) destroyBuild(b, false);
  nextBuildId = 1e6;
  collapseQueue.length = 0;
}

/* ---------- builds in the ray grid (bullets, sight lines, the camera) ---------- */
const buildOcc = new Map();
function buildOccCells(b, fn) {
  for (let cx = Math.floor(b.box.min.x / OCC_CELL); cx <= Math.floor(b.box.max.x / OCC_CELL); cx++) {
    for (let cz = Math.floor(b.box.min.z / OCC_CELL); cz <= Math.floor(b.box.max.z / OCC_CELL); cz++) fn(occKey(cx, cz));
  }
}
function addBuildToOccGrid(b) {
  b.stamp = 0;
  buildOccCells(b, (key) => { if (!buildOcc.has(key)) buildOcc.set(key, []); buildOcc.get(key).push(b); });
}
function removeBuildFromOccGrid(b) {
  buildOccCells(b, (key) => {
    const list = buildOcc.get(key);
    const at = list ? list.indexOf(b) : -1;
    if (at >= 0) list.splice(at, 1);
    if (list && !list.length) buildOcc.delete(key);
  });
}
const _bRay = new THREE.Ray(), _bPoint = new THREE.Vector3();
/** Distance along the ray to this piece (or -1); through the holes of an edited one. */
function rayBuild(ray, b, whole = false) {
  if (!b.box.containsPoint(ray.origin) && !ray.intersectsBox(b.box)) return -1;
  _bRay.copy(ray).applyMatrix4(b.inv);
  if (!b.mask || whole) {
    if (!_bRay.intersectBox(BUILD_BOX[b.type], _bPoint)) return -1;
    return _bPoint.applyMatrix4(b.test).distanceTo(ray.origin);
  }
  let best = -1;
  for (const box of tileBoxes(b.type, b.mask)) {
    if (!_bRay.intersectBox(box, _bPoint)) continue;
    const d = _bPoint.applyMatrix4(b.test).distanceTo(ray.origin);
    if (best < 0 || d < best) best = d;
  }
  return best;
}
/** Nearest build along a ray (only builds: the map was already checked, or doesn't matter), or null. */
function buildRayHit(ray, far, whole = false) {
  let best = null;
  const o = ray.origin, e = tmpBuildEnd.copy(ray.direction).multiplyScalar(far).add(o);
  const cx0 = Math.floor(Math.min(o.x, e.x) / OCC_CELL), cx1 = Math.floor(Math.max(o.x, e.x) / OCC_CELL);
  const cz0 = Math.floor(Math.min(o.z, e.z) / OCC_CELL), cz1 = Math.floor(Math.max(o.z, e.z) / OCC_CELL);
  const stamp = nextRayStamp();
  for (let cx = cx0; cx <= cx1; cx++) {
    for (let cz = cz0; cz <= cz1; cz++) {
      const list = buildOcc.get(occKey(cx, cz));
      if (!list) continue;
      for (const b of list) {
        if (b.stamp === stamp) continue;
        b.stamp = stamp;
        const d = rayBuild(ray, b, whole);
        if (d >= 0 && d <= far && (!best || d < best.distance)) best = { distance: d, piece: b };
      }
    }
  }
  if (best) best.point = ray.at(best.distance, new THREE.Vector3());
  return best;
}
const tmpBuildEnd = new THREE.Vector3();

/* ---------- walking on them ---------- */
/** Highest floor, ramp or wall top under (x, z) that something at height fromY can stand on (or -Infinity). */
function buildGround(x, z, fromY) {
  const G = BUILD_G, ix = Math.floor(x / G), iz = Math.floor(z / G);
  let best = -Infinity;
  for (let ox = -1; ox <= 1; ox++) {
    for (let oz = -1; oz <= 1; oz++) {
      const list = buildCols.get(colKey(ix + ox, iz + oz));
      if (!list) continue;
      for (const b of list) {
        const dx = x - b.cx, dz = z - b.cz;
        if (b.type === 'wall') {
          // the top of a wall (of each solid run, when edited): walked over from the ramp that leans on it
          const along = b.spec.d === 0 ? dx : -dz, across = b.spec.d === 0 ? dz : dx;
          if (Math.abs(across) > 0.7) continue;
          if (!b.mask) {
            const y = b.y0 + BUILD_H;
            if (Math.abs(along) <= G / 2 + 0.1 && y <= fromY + RAMP_STEP && y > best) best = y;
          } else {
            for (const r of b.runs) if (along >= r.a1 - 0.1 && along <= r.a2 + 0.1 && r.y2 <= fromY + RAMP_STEP && r.y2 > best) best = r.y2;
          }
          continue;
        }
        if (Math.abs(dx) > G / 2 + 0.35 || Math.abs(dz) > G / 2 + 0.35) continue; // (feet on the edge still count)
        let u, v;
        if (b.type === 'floor') { u = dx + G / 2; v = dz; } else { u = dx * b.ux + dz * b.uz + G / 2; v = -dx * b.uz + dz * b.ux; }
        if (!onTile(b, u, v, 0.35)) continue;
        let y, tol = 0.7;
        if (b.type === 'floor') y = b.y0;
        else {
          y = b.y0 + (BUILD_H * clamp(u, 0, G)) / G;
          tol = RAMP_STEP;
        }
        if (y <= fromY + tol && y > best) best = y;
      }
    }
  }
  return best;
}
/** The ramp under someone's feet (for building the next one up), or null. */
function rampUnder(x, z, y) {
  const G = BUILD_G, list = buildCols.get(colKey(Math.floor(x / G), Math.floor(z / G)));
  if (!list) return null;
  for (const b of list) {
    if (b.type !== 'ramp') continue;
    const u = clamp((x - b.cx) * b.ux + (z - b.cz) * b.uz + G / 2, 0, G);
    const v = -(x - b.cx) * b.uz + (z - b.cz) * b.ux;
    if (onTile(b, u, v, 0.35) && Math.abs(b.y0 + (BUILD_H * u) / G - y) < 0.5) return b;
  }
  return null;
}
const WHOLE_RAMP = [{ u1: 0, u2: BUILD_G, v1: -BUILD_G / 2, v2: BUILD_G / 2 }];
/** Ramps are solid where their surface is between your knees and the top of your head (you walk up them or under them). */
function resolveRamps(pos, radius, height) {
  const G = BUILD_G, ix = Math.floor(pos.x / G), iz = Math.floor(pos.z / G);
  let hit = false;
  for (let ox = -1; ox <= 1; ox++) {
    for (let oz = -1; oz <= 1; oz++) {
      const list = buildCols.get(colKey(ix + ox, iz + oz));
      if (!list) continue;
      for (const b of list) {
        if (b.type !== 'ramp') continue;
        const dx = pos.x - b.cx, dz = pos.z - b.cz;
        const u = dx * b.ux + dz * b.uz + G / 2, v = -dx * b.uz + dz * b.ux;
        if (u < -radius || u > G + radius || Math.abs(v) > G / 2 + radius) continue;
        const ua = Math.max(0, ((pos.y + RAMP_STEP - b.y0) * G) / BUILD_H);
        const ub = Math.min(G, ((pos.y + height + 0.3 - b.y0) * G) / BUILD_H);
        if (ua >= ub) continue;
        for (const t of b.mask ? b.tiles : WHOLE_RAMP) {
          const r1 = Math.max(ua, t.u1), r2 = Math.min(ub, t.u2);
          if (r1 >= r2) continue;
          const pu0 = dx * b.ux + dz * b.uz + G / 2, pv0 = -dx * b.uz + dz * b.ux; // (pos moves as we push)
          const eu = pu0 - clamp(pu0, r1, r2), ev = pv0 - clamp(pv0, t.v1, t.v2);
          const d2 = eu * eu + ev * ev;
          if (d2 >= radius * radius) continue;
          if (d2 <= 1e-8) {
            // inside it (it was just built around you): up onto it
            pos.y = b.y0 + (BUILD_H * clamp(pu0, 0, G)) / G;
            hit = true;
            break;
          }
          const d = Math.sqrt(d2), k = (radius - d) / d, pu = eu * k, pv = ev * k;
          pos.x += pu * b.ux - pv * b.uz;
          pos.z += pu * b.uz + pv * b.ux;
          hit = true;
        }
      }
    }
  }
  return hit;
}

/** Does this piece rest on the map (somewhere along its foot)? */
function buildGrounded(b) {
  const G = BUILD_G, H = BUILD_H, pts = [];
  if (b.type === 'wall') {
    for (const a of [-G / 2 + 0.4, -G / 4, 0, G / 4, G / 2 - 0.4]) pts.push(b.spec.d === 0 ? b.cx + a : b.cx, b.spec.d === 0 ? b.cz : b.cz - a, b.y0);
  } else if (b.type === 'floor') {
    for (const [a, c] of [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]]) pts.push(b.cx + a * (G / 2 - 0.5), b.cz + c * (G / 2 - 0.5), b.y0);
  } else {
    for (const u of [0.4, G / 2, G - 0.4]) {
      for (const v of [-G / 2 + 0.5, 0, G / 2 - 0.5]) {
        const lu = u - G / 2;
        pts.push(b.cx + lu * b.ux - v * b.uz, b.cz + lu * b.uz + v * b.ux, b.y0 + (H * u) / G - 0.3);
      }
    }
  }
  // (a piece whose foot is less than a metre above the ground somewhere rests on it: slopes)
  for (let i = 0; i < pts.length; i += 3) if (mapGround(pts[i], pts[i + 1], pts[i + 2] + 0.3) >= pts[i + 2] - 1) return true;
  return false;
}
/** Pieces touching this one (sharing an edge or a corner on the grid). */
function buildNeighbors(b, out = []) {
  const t = 0.25, A = b.box;
  for (let ox = -1; ox <= 1; ox++) {
    for (let oz = -1; oz <= 1; oz++) {
      const list = buildCols.get(colKey(b.spec.x + ox, b.spec.z + oz));
      if (!list) continue;
      for (const o of list) {
        if (o === b || o.falling) continue;
        const B = o.box;
        if (A.min.x <= B.max.x + t && B.min.x <= A.max.x + t && A.min.y <= B.max.y + t && B.min.y <= A.max.y + t && A.min.z <= B.max.z + t && B.min.z <= A.max.z + t) out.push(o);
      }
    }
  }
  return out;
}
/** Pieces (map or builds) waiting to come down, with when. */
const collapseQueue = [];
function queueCollapse(p, delay) {
  if (p.broken || p.falling) return;
  p.falling = true;
  collapseQueue.push({ p, at: match.time + delay });
}
/** After something broke: every group of builds around it that doesn't reach the ground any more comes down. */
function settleBuilds(seeds) {
  if (isClient() || !seeds.length) return; // (online, the host decides and tells everyone)
  const verdict = new Map(); // build → true (standing) / false (coming down)
  for (const s of seeds) {
    if (!builds.has(s.id) || s.falling || verdict.has(s)) continue;
    const group = [s], depth = new Map([[s, 0]]);
    let grounded = false;
    for (let k = 0; k < group.length && !grounded; k++) {
      const b = group[k];
      if (b.grounded) { grounded = true; break; }
      for (const o of buildNeighbors(b)) {
        if (verdict.get(o) === true) { grounded = true; break; }
        if (!depth.has(o)) { depth.set(o, depth.get(b) + 1); group.push(o); }
      }
    }
    for (const b of group) verdict.set(b, grounded);
    if (!grounded) for (const b of group) queueCollapse(b, 0.15 + Math.min(1.8, depth.get(b) * 0.12)); // (piece after piece, like dominoes)
  }
}
/** A map piece broke: the builds that stood on it may not stand any more. */
function regroundBuilds(box) {
  if (!buildCols.size || isClient()) return;
  const G = BUILD_G, near = [];
  for (let ix = Math.floor(box.min.x / G) - 1; ix <= Math.floor(box.max.x / G) + 1; ix++) {
    for (let iz = Math.floor(box.min.z / G) - 1; iz <= Math.floor(box.max.z / G) + 1; iz++) {
      for (const b of buildCols.get(colKey(ix, iz)) || []) {
        if (b.box.max.y < box.min.y - 1 || b.box.min.y > box.max.y + 1) continue;
        const was = b.grounded;
        b.grounded = buildGrounded(b);
        if (was && !b.grounded) near.push(b);
      }
    }
  }
  settleBuilds(near);
}

export { builds, buildKeys, buildCols, colKey, buildsNear, allocateBuildId, buildKey, buildFrame, validSpec, createBuild, editBuild, destroyBuild, clearBuilds, buildOcc, _bRay, _bPoint, rayBuild, buildRayHit, buildGround, rampUnder, resolveRamps, buildNeighbors, collapseQueue, queueCollapse, settleBuilds, regroundBuilds };
