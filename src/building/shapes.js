import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BUILD_G, BUILD_H, RAMP_L } from '../config/building.js';
import { gridSize, tileGone, wallCut } from './patterns.js';
import { cutWall, cutBoxes } from './wallCuts.js';

// A slab with vertical end faces. Rotating a thick box pushed its lower
// corners beyond the grid line, leaving the floor rim across the next ramp.
// Keep the ramp deck level with the top of the floor beam at the joint.
const FLOOR_TOP = 0.1;
const RAMP_SLAB = new THREE.Matrix4().set(
  BUILD_G / RAMP_L, 0, 0, 0,
  BUILD_H / RAMP_L, 1, 0, BUILD_H / 2,
  0, 0, 1, 0,
  0, 0, 0, 1,
);
const TILE_PANEL = { wall: [-0.14, 0.14], floor: [-0.24, 0.06], ramp: [-0.26, FLOOR_TOP] };
const EDIT_SURFACE = { wall: 0, floor: TILE_PANEL.floor[1], ramp: TILE_PANEL.ramp[1] };
const TILE_FRAME = { wall: [-0.21, 0.21], floor: [-0.3, FLOOR_TOP], ramp: [-0.3, FLOOR_TOP + 0.04] };
const TREAD = [0.07, 0.18];
const rampTilt = g => g.applyMatrix4(RAMP_SLAB);
const joinGeo = (list) => mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)));
/** Shapes of the three whole pieces, in their own frame: the origin is the middle of the cell (or edge) at the bottom. */
function buildShapes() {
  const G = BUILD_G, H = BUILD_H, beam = 0.34;
  const bx = (sx, sy, sz, x, y, z) => new THREE.BoxGeometry(sx, sy, sz).translate(x, y, z);
  // wall: in the x-y plane
  const wallPanel = uvScale(bx(G - 0.2, H - 0.2, 0.28, 0, H / 2, 0), 2, 1.6);
  const wallFrame = joinGeo([
    bx(G, beam, 0.42, 0, beam / 2, 0), bx(G, beam, 0.42, 0, H - beam / 2, 0),
    bx(beam, H, 0.42, -G / 2 + beam / 2, H / 2, 0), bx(beam, H, 0.42, G / 2 - beam / 2, H / 2, 0),
    bx(G - 0.4, 0.24, 0.36, 0, H / 2, 0),
  ]);
  // Use the same dimensions for complete and edited horizontal pieces.
  const floorPanel = uvScale(tileBox('floor', -G/2 + 0.1, G/2 - 0.1, -G/2 + 0.1, G/2 - 0.1, ...TILE_PANEL.floor), 2, 2);
  const floorFrame = joinGeo([-G/2, G/2 - beam].flatMap(p => [
    tileBox('floor', -G/2, G/2, p, p + beam, ...TILE_FRAME.floor),
    tileBox('floor', p, p + beam, -G/2, G/2, ...TILE_FRAME.floor),
  ]));
  return { wall: [wallPanel, wallFrame], floor: [floorPanel, floorFrame], ramp: rampShapes(-G / 2, G / 2) };
}

const uvScale = (g, su, sv) => { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv); return g; };

// All ramp patterns leave a contiguous strip. Only its width changes.
// Both ends meet the cell boundary, including the first and last panel.
function rampShapes(left, right) {
  const L = RAMP_L, beam = 0.34;
  // Share the rails' inner edges so each vertical end cap is drawn only once.
  const panel = tileBox('ramp', -L/2, L/2, left + beam, right - beam, ...TILE_PANEL.ramp);
  uvScale(panel, 2.4, 2 * (right - left) / BUILD_G);
  const rails = [left, right - beam].map(p => tileBox('ramp', -L/2, L/2, p, p + beam, ...TILE_FRAME.ramp));
  for (let i = 1; i < 7; i++) {
    const p = -L/2 + L * i / 7;
    rails.push(tileBox('ramp', p - 0.11, p + 0.11, left + 0.3, right - 0.3, ...TREAD));
  }
  return [rampTilt(panel), rampTilt(joinGeo(rails))];
}
const buildGeo = buildShapes();
/** A piece's edit grid in its own 2-D plane: columns along a, rows along b (wall: x/y; floor: x/z; ramp: along the slope/across). */
function tileSpan(type) {
  if (type === 'wall') return { a0: -BUILD_G / 2, A: BUILD_G, b0: 0, B: BUILD_H };
  if (type === 'floor') return { a0: -BUILD_G / 2, A: BUILD_G, b0: -BUILD_G / 2, B: BUILD_G };
  return { a0: -RAMP_L / 2, A: RAMP_L, b0: -BUILD_G / 2, B: BUILD_G };
}
/** A box in a piece's tile plane ([a1,a2] × [b1,b2], thickness [c1,c2]) as geometry in its frame (a ramp's before the tilt). */
function tileBox(type, a1, a2, b1, b2, c1, c2) {
  const g = type === 'wall'
    ? new THREE.BoxGeometry(a2 - a1, b2 - b1, c2 - c1).translate((a1 + a2) / 2, (b1 + b2) / 2, (c1 + c2) / 2)
    : new THREE.BoxGeometry(a2 - a1, c2 - c1, b2 - b1).translate((a1 + a2) / 2, (c1 + c2) / 2, (b1 + b2) / 2);
  return g.toNonIndexed();
}
/** An edited piece: the tiles left, with a beam along every edge that has no tile next to it (outline and holes). */
function editedShapes(type, mask) {
  if (type === 'ramp') {
    const [strip] = tileBoxes(type, mask);
    return rampShapes(strip.min.z, strip.max.z);
  }
  if (type === 'wall' && wallCut(mask)) return cutWall(wallCut(mask));
  const n = gridSize(type);
  const { a0, A, b0, B } = tileSpan(type), ta = A / n, tb = B / n, beam = 0.34;
  const panels = [], frames = [];
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      if (tileGone(mask, i, j, n)) continue;
      const x1 = a0 + i * ta, x2 = x1 + ta, y1 = b0 + j * tb, y2 = y1 + tb;
      panels.push(tileBox(type, x1 + (i === 0 ? 0.1 : 0), x2 - (i === n - 1 ? 0.1 : 0), y1 + (j === 0 ? 0.1 : 0), y2 - (j === n - 1 ? 0.1 : 0), ...TILE_PANEL[type]));
      if (tileGone(mask, i - 1, j, n)) frames.push(tileBox(type, x1, x1 + beam, y1, y2, ...TILE_FRAME[type]));
      if (tileGone(mask, i + 1, j, n)) frames.push(tileBox(type, x2 - beam, x2, y1, y2, ...TILE_FRAME[type]));
      if (tileGone(mask, i, j - 1, n)) frames.push(tileBox(type, x1, x2, y1, y1 + beam, ...TILE_FRAME[type]));
      if (tileGone(mask, i, j + 1, n)) frames.push(tileBox(type, x1, x2, y2 - beam, y2, ...TILE_FRAME[type]));
    }
  }
  // planks continue from tile to tile: texture coordinates from the position in the plane
  const panel = joinGeo(panels), pos = panel.attributes.position, uv = panel.attributes.uv;
  for (let v = 0; v < pos.count; v++) {
    const a = pos.getX(v), b = type === 'wall' ? pos.getY(v) : pos.getZ(v);
    uv.setXY(v, ((a - a0) / A) * 2, ((b - b0) / B) * (type === 'wall' ? 1.6 : 2));
  }
  const frame = frames.length ? joinGeo(frames) : new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([], 3));
  return [panel, frame];
}

/* ---------- where pieces go ---------- */
/** Local boxes for ray tests (in each piece's frame; a ramp's in the frame of its tilted slab). */
const BUILD_BOX = {
  wall: new THREE.Box3(new THREE.Vector3(-BUILD_G / 2, 0, -0.22), new THREE.Vector3(BUILD_G / 2, BUILD_H, 0.22)),
  floor: new THREE.Box3(new THREE.Vector3(-BUILD_G / 2, TILE_FRAME.floor[0], -BUILD_G / 2), new THREE.Vector3(BUILD_G / 2, FLOOR_TOP, BUILD_G / 2)),
  ramp: new THREE.Box3(new THREE.Vector3(-RAMP_L / 2, TILE_FRAME.ramp[0], -BUILD_G / 2), new THREE.Vector3(RAMP_L / 2, TILE_FRAME.ramp[1], BUILD_G / 2)),
};
/** The same, one box per tile left (edited pieces). */
const tileBoxCache = new Map();
function tileBoxes(type, mask) {
  const key = `${type}:${mask}`;
  let list = tileBoxCache.get(key);
  if (list) return list;
  if (type === 'wall' && wallCut(mask)) {
    list = cutBoxes(wallCut(mask));
    tileBoxCache.set(key, list);
    return list;
  }
  const n = gridSize(type);
  const { a0, A, b0, B } = tileSpan(type), ta = A / n, tb = B / n, full = BUILD_BOX[type];
  list = [];
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      if (tileGone(mask, i, j, n)) continue;
      const box = full.clone();
      box.min.x = a0 + i * ta; box.max.x = box.min.x + ta;
      if (type === 'wall') { box.min.y = b0 + j * tb; box.max.y = box.min.y + tb; } else { box.min.z = b0 + j * tb; box.max.z = box.min.z + tb; }
      box.tile = j * n + i;
      list.push(box);
    }
  }
  if (type === 'ramp' && mask) {
    // All valid cuts leave one rectangle. Avoid internal edges in the
    // movement solver and test just one box per shot, as for a full ramp.
    const strip = full.clone();
    strip.min.z = list[0].min.z;
    strip.max.z = list.at(-1).max.z;
    list = [strip];
  }
  tileBoxCache.set(key, list);
  return list;
}

function tileIndex(type, point) {
  const { a0, A, b0, B } = tileSpan(type), n = gridSize(type);
  const a = (point.x - a0) / A, b = ((type === 'wall' ? point.y : point.z) - b0) / B;
  if (a < 0 || b < 0 || a > 1 || b > 1) return -1;
  return Math.min(n - 1, Math.floor(b * n)) * n + Math.min(n - 1, Math.floor(a * n));
}

export { buildGeo, editedShapes, EDIT_SURFACE, BUILD_BOX, tileBoxes, tileIndex, RAMP_SLAB };
