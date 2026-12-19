import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { scene } from '../engine/scene.js';
import { BUILD_G, BUILD_H, RAMP_L } from '../config/building.js';
import { clamp, lerp } from '../core/math.js';

const tileGone = (mask, i, j) => i < 0 || j < 0 || i > 2 || j > 2 || ((mask >> (j * 3 + i)) & 1) === 1;

/** Planks for the build pieces (drawn once on a canvas). */
function plankTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const g = canvas.getContext && canvas.getContext('2d');
  if (!g) return null;
  g.fillStyle = '#d9b07a';
  g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 4; i++) {
    g.fillStyle = ['#d4a970', '#dcb684', '#cfa266', '#d8ad76'][i];
    g.fillRect(i * 32 + 1, 0, 30, 128);
    g.fillStyle = 'rgba(90, 56, 26, .55)';
    g.fillRect(i * 32, 0, 2, 128);
    g.fillStyle = 'rgba(120, 80, 40, .18)';
    for (let k = 0; k < 5; k++) g.fillRect(i * 32 + 6 + ((k * 7 + i * 5) % 20), (k * 37 + i * 23) % 128, 1, 18);
    g.fillStyle = 'rgba(70, 45, 20, .6)';
    g.fillRect(i * 32 + 14, ((i * 53) % 96) + 10, 3, 3);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}
const buildPanelMat = new THREE.MeshStandardMaterial({ color: '#ffffff', map: plankTexture(), roughness: 0.82 });
const buildFrameMat = new THREE.MeshStandardMaterial({ color: '#7d5230', roughness: 0.8 });
const joinGeo = (list) => mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)));
const rampTilt = (g) => g.rotateZ(Math.atan2(BUILD_H, BUILD_G)).translate(0, BUILD_H / 2, 0);
/** Shapes of the three whole pieces, in their own frame: the origin is the middle of the cell (or edge) at the bottom. */
function buildShapes() {
  const G = BUILD_G, H = BUILD_H, beam = 0.34;
  const bx = (sx, sy, sz, x, y, z) => new THREE.BoxGeometry(sx, sy, sz).translate(x, y, z);
  const uvScale = (g, su, sv) => { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv); return g; };
  // wall: in the x-y plane
  const wallPanel = uvScale(bx(G - 0.2, H - 0.2, 0.28, 0, H / 2, 0), 2, 1.6);
  const wallFrame = joinGeo([
    bx(G, beam, 0.42, 0, beam / 2, 0), bx(G, beam, 0.42, 0, H - beam / 2, 0),
    bx(beam, H, 0.42, -G / 2 + beam / 2, H / 2, 0), bx(beam, H, 0.42, G / 2 - beam / 2, H / 2, 0),
    bx(G - 0.4, 0.24, 0.36, 0, H / 2, 0),
  ]);
  // floor: you walk at y = 0 (it sticks out a few cm, so one built on flat ground still shows)
  const floorPanel = uvScale(bx(G - 0.2, 0.3, G - 0.2, 0, -0.09, 0), 2, 2);
  const floorFrame = joinGeo([
    bx(G, 0.4, beam, 0, -0.1, -G / 2 + beam / 2), bx(G, 0.4, beam, 0, -0.1, G / 2 - beam / 2),
    bx(beam, 0.4, G, -G / 2 + beam / 2, -0.1, 0), bx(beam, 0.4, G, G / 2 - beam / 2, -0.1, 0),
  ]);
  // ramp: climbs along +x from (−G/2, 0) to (G/2, H)
  const L = RAMP_L;
  const rampPanel = rampTilt(uvScale(bx(L, 0.26, G - 0.2, 0, -0.15, 0), 2.4, 2));
  const treads = [];
  for (let i = 1; i < 7; i++) treads.push(bx(0.22, 0.12, G - 0.6, -L / 2 + (L * i) / 7, 0.02, 0));
  const rampFrame = joinGeo([rampTilt(bx(L, 0.4, beam, 0, -0.18, -G / 2 + beam / 2)), rampTilt(bx(L, 0.4, beam, 0, -0.18, G / 2 - beam / 2)), ...treads.map(rampTilt)]);
  return { wall: [wallPanel, wallFrame], floor: [floorPanel, floorFrame], ramp: [rampPanel, rampFrame] };
}
const buildGeo = buildShapes();
/** A piece's 3×3 grid in its own 2-D plane: columns along a, rows along b (wall: x/y; floor: x/z; ramp: along the slope/across). */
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
const TILE_PANEL = { wall: [-0.14, 0.14], floor: [-0.24, 0.06], ramp: [-0.28, -0.02] };
const TILE_FRAME = { wall: [-0.21, 0.21], floor: [-0.3, 0.1], ramp: [-0.38, 0.02] };
/** An edited piece: the tiles left, with a beam along every edge that has no tile next to it (outline and holes). */
function editedShapes(type, mask) {
  const { a0, A, b0, B } = tileSpan(type), ta = A / 3, tb = B / 3, beam = 0.34;
  const panels = [], frames = [];
  for (let j = 0; j < 3; j++) {
    for (let i = 0; i < 3; i++) {
      if (tileGone(mask, i, j)) continue;
      const x1 = a0 + i * ta, x2 = x1 + ta, y1 = b0 + j * tb, y2 = y1 + tb;
      panels.push(tileBox(type, x1 + (i === 0 ? 0.1 : 0), x2 - (i === 2 ? 0.1 : 0), y1 + (j === 0 ? 0.1 : 0), y2 - (j === 2 ? 0.1 : 0), ...TILE_PANEL[type]));
      if (tileGone(mask, i - 1, j)) frames.push(tileBox(type, x1, x1 + beam, y1, y2, ...TILE_FRAME[type]));
      if (tileGone(mask, i + 1, j)) frames.push(tileBox(type, x2 - beam, x2, y1, y2, ...TILE_FRAME[type]));
      if (tileGone(mask, i, j - 1)) frames.push(tileBox(type, x1, x2, y1, y1 + beam, ...TILE_FRAME[type]));
      if (tileGone(mask, i, j + 1)) frames.push(tileBox(type, x1, x2, y2 - beam, y2, ...TILE_FRAME[type]));
      if (type === 'ramp') {
        // the treads that cross this tile
        for (let k = 1; k < 7; k++) {
          const p = -RAMP_L / 2 + (RAMP_L * k) / 7;
          if (p > x1 + 0.2 && p < x2 - 0.2) frames.push(tileBox(type, p - 0.11, p + 0.11, y1 + 0.3, y2 - 0.3, -0.04, 0.08));
        }
      }
    }
  }
  // planks continue from tile to tile: texture coordinates from the position in the plane
  const panel = joinGeo(panels), pos = panel.attributes.position, uv = panel.attributes.uv;
  for (let v = 0; v < pos.count; v++) {
    const a = pos.getX(v), b = type === 'wall' ? pos.getY(v) : pos.getZ(v);
    uv.setXY(v, ((a - a0) / A) * (type === 'ramp' ? 2.4 : 2), ((b - b0) / B) * (type === 'wall' ? 1.6 : 2));
  }
  const frame = frames.length ? joinGeo(frames) : new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([], 3));
  if (type === 'ramp') { rampTilt(panel); rampTilt(frame); }
  return [panel, frame];
}

/* ---------- instanced drawing: one pair of instanced meshes per kind and edit (they grow as needed) ---------- */
const buildSets = new Map(); // `${type}:${mask}` → { panel, frame, list, cap }
const _buildTint = new THREE.Color();
function buildSet(type, mask) {
  const key = `${type}:${mask}`;
  let set = buildSets.get(key);
  if (set) return set;
  const [panelGeo, frameGeo] = mask ? editedShapes(type, mask) : buildGeo[type];
  set = { key, type, mask, panelGeo, frameGeo, list: [], cap: 0, panel: null, frame: null };
  growSet(set, mask ? 16 : 256);
  buildSets.set(key, set);
  return set;
}
function growSet(set, cap) {
  const old = [set.panel, set.frame];
  set.panel = new THREE.InstancedMesh(set.panelGeo, buildPanelMat, cap);
  set.frame = new THREE.InstancedMesh(set.frameGeo, buildFrameMat, cap);
  set.cap = cap;
  for (const m of [set.panel, set.frame]) {
    m.frustumCulled = false; // (instances anywhere on the island)
    m.castShadow = m.receiveShadow = true;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(m);
  }
  set.panel.setColorAt(0, _buildTint.set('#ffffff'));
  set.list.forEach((b, i) => {
    set.panel.setMatrixAt(i, b.matrix);
    set.frame.setMatrixAt(i, b.matrix);
    set.panel.setColorAt(i, buildTint(b));
  });
  syncSet(set);
  for (const m of old) if (m) { scene.remove(m); m.dispose(); }
}
function syncSet(set) {
  const n = set.list.length;
  for (const m of [set.panel, set.frame]) {
    m.count = n;
    m.visible = n > 0;
    m.instanceMatrix.needsUpdate = true;
  }
  set.panel.instanceColor.needsUpdate = true;
}
/** Cracked look as it takes damage. */
function buildTint(b) {
  const f = clamp(b.hp / b.maxHp, 0, 1);
  return _buildTint.setRGB(lerp(0.62, 1, f), lerp(0.48, 1, f), lerp(0.42, 1, f));
}
function addToSet(b, set) {
  if (set.list.length >= set.cap) growSet(set, set.cap * 2);
  b.set = set;
  b.slot = set.list.length;
  set.list.push(b);
  set.panel.setMatrixAt(b.slot, b.matrix);
  set.frame.setMatrixAt(b.slot, b.matrix);
  set.panel.setColorAt(b.slot, buildTint(b));
  syncSet(set);
}
function removeFromSet(b) {
  const set = b.set, last = set.list.pop();
  if (last !== b) {
    // the last piece of the set takes its slot
    set.list[b.slot] = last;
    last.slot = b.slot;
    set.panel.setMatrixAt(last.slot, last.matrix);
    set.frame.setMatrixAt(last.slot, last.matrix);
    set.panel.setColorAt(last.slot, buildTint(last));
  }
  syncSet(set);
  b.set = null;
}
function tintBuild(b) {
  if (!b.set) return;
  b.set.panel.setColorAt(b.slot, buildTint(b));
  b.set.panel.instanceColor.needsUpdate = true;
}

/* ---------- where pieces go ---------- */
/** Local boxes for ray tests (in each piece's frame; a ramp's in the frame of its tilted slab). */
const BUILD_BOX = {
  wall: new THREE.Box3(new THREE.Vector3(-BUILD_G / 2, 0, -0.22), new THREE.Vector3(BUILD_G / 2, BUILD_H, 0.22)),
  floor: new THREE.Box3(new THREE.Vector3(-BUILD_G / 2, -0.36, -BUILD_G / 2), new THREE.Vector3(BUILD_G / 2, 0.1, BUILD_G / 2)),
  ramp: new THREE.Box3(new THREE.Vector3(-RAMP_L / 2, -0.36, -BUILD_G / 2), new THREE.Vector3(RAMP_L / 2, 0.06, BUILD_G / 2)),
};
/** The same, one box per tile left (edited pieces). */
const tileBoxCache = new Map();
function tileBoxes(type, mask) {
  const key = `${type}:${mask}`;
  let list = tileBoxCache.get(key);
  if (list) return list;
  const { a0, A, b0, B } = tileSpan(type), ta = A / 3, tb = B / 3, full = BUILD_BOX[type];
  list = [];
  for (let j = 0; j < 3; j++) {
    for (let i = 0; i < 3; i++) {
      if (tileGone(mask, i, j)) continue;
      const box = full.clone();
      box.min.x = a0 + i * ta; box.max.x = box.min.x + ta;
      if (type === 'wall') { box.min.y = b0 + j * tb; box.max.y = box.min.y + tb; } else { box.min.z = b0 + j * tb; box.max.z = box.min.z + tb; }
      box.tile = j * 3 + i;
      list.push(box);
    }
  }
  tileBoxCache.set(key, list);
  return list;
}
const RAMP_SLAB = new THREE.Matrix4().makeRotationZ(Math.atan2(BUILD_H, BUILD_G)).premultiply(new THREE.Matrix4().makeTranslation(0, BUILD_H / 2, 0));

/** Grid slot of a piece: kind, cell, level (in decimetres) and, for walls, which edge. */

export { tileGone, buildGeo, tileSpan, buildSet, addToSet, removeFromSet, tintBuild, BUILD_BOX, tileBoxes, RAMP_SLAB };
