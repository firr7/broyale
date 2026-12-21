import * as THREE from 'three';
import { buildGeo, editedShapes } from './shapes.js';
import { scene } from '../engine/scene.js';
import { lookKind } from '../graphics/look/materials.js';
import { clamp, lerp } from '../core/math.js';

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
const buildPanelMat = lookKind(new THREE.MeshStandardMaterial({ color: '#ffffff', map: plankTexture(), roughness: 0.82 }), 'surface');
const buildFrameMat = lookKind(new THREE.MeshStandardMaterial({ color: '#7d5230', roughness: 0.8 }), 'surface');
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

export { buildSet, addToSet, removeFromSet, tintBuild };
