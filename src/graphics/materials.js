import * as THREE from 'three';
import { lookKind } from './look/materials.js';

const mat = (color, roughness = 0.85) => lookKind(new THREE.MeshStandardMaterial({ color, roughness }), 'surface');
const flatMat = (color, roughness = 0.9, kind = 'surface') => lookKind(new THREE.MeshStandardMaterial({ color, roughness, flatShading: true }), kind);
/**
 * A built-in model (see tools/prep-model.mjs): its parts as geometries with the colours baked into the vertices,
 * each part "metal" or "matte". Decoded once; callers clone what they change.
 */
const decodedModels = new Map();
function builtInModel(base64) {
  if (decodedModels.has(base64)) return decodedModels.get(base64);
  const text = atob(base64), bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  const dv = new DataView(bytes.buffer), pad = (n) => (4 - (n % 4)) % 4, parts = [];
  let o = 8;
  for (let part = 0, count = dv.getUint32(4, true); part < count; part++) {
    const metal = dv.getUint8(o) === 1, metalness = dv.getFloat32(o + 4, true), roughness = dv.getFloat32(o + 8, true);
    const v = dv.getUint32(o + 12, true), n = dv.getUint32(o + 16, true);
    o += 20;
    const position = new Float32Array(v * 3), normal = new Float32Array(v * 3), color = new Float32Array(v * 3);
    for (let i = 0; i < v * 3; i++, o += 4) position[i] = dv.getFloat32(o, true);
    for (let i = 0; i < v * 3; i++, o++) normal[i] = dv.getInt8(o) / 127;
    o += pad(v * 3);
    for (let i = 0; i < v * 3; i++, o++) { const c = dv.getUint8(o) / 255; color[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
    o += pad(v * 3);
    const big = v > 65535, index = big ? new Uint32Array(n) : new Uint16Array(n);
    for (let i = 0; i < n; i++, o += big ? 4 : 2) index[i] = big ? dv.getUint32(o, true) : dv.getUint16(o, true);
    o += pad(n * (big ? 4 : 2));
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    parts.push({ metal, metalness, roughness, geometry });
  }
  decodedModels.set(base64, parts);
  return parts;
}

const mats = {
  drum: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.27 }), // oil drums (built-in model)
  bark: mat('#6b4c35'), rock: flatMat('#ffffff'), stone: flatMat('#8b8a7f'), sand: mat('#d4c394'),
  wood: mat('#947453'), darkWood: mat('#4d3a2c'), metal: mat('#414b43'),
  interiorWood: mat('#8a6343'), linen: mat('#e4dcc6'), pillow: mat('#f2ecdc'), rug: mat('#8a5a46'), rugTrim: mat('#d4b06a'),
  cushion: mat('#5f7d8c'), ceiling: mat('#e2d6bb'), soot: mat('#1d1a17'),
  floorboards: mat('#9a7a56', 0.92),
  glass: new THREE.MeshStandardMaterial({ color: '#bfe6e6', roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.28, depthWrite: false }),
  lamp: new THREE.MeshStandardMaterial({ color: '#ffd08a', emissive: '#ffb257', emissiveIntensity: 2.2, roughness: 0.4 }),
  gold: new THREE.MeshStandardMaterial({ color: '#e8b857', emissive: '#d18128', emissiveIntensity: 0.35, roughness: 0.4 }),
  leaf: flatMat('#ffffff', 0.95, 'leaf'), needles: flatMat('#ffffff', 0.95, 'leaf'), bush: flatMat('#ffffff', 1, 'leaf'),
};

const doubleMats = new Map();
const doubleMat = (hex) => {
  if (!doubleMats.has(hex)) doubleMats.set(hex, lookKind(new THREE.MeshStandardMaterial({ color: hex, roughness: 0.85, side: THREE.DoubleSide }), 'surface'));
  return doubleMats.get(hex);
};
const glowMats = new Map();
const glowMat = (hex, emissive, intensity = 1.2) => {
  const key = `${hex}|${emissive}|${intensity}`;
  if (!glowMats.has(key)) glowMats.set(key, new THREE.MeshStandardMaterial({ color: hex, emissive, emissiveIntensity: intensity, roughness: 0.25, metalness: 0.1, flatShading: true }));
  return glowMats.get(key);
};

const matCache = new Map();
const stdMat = (color, roughness = 0.75, metalness = 0) => {
  const key = `${color}|${roughness}|${metalness}`;
  if (!matCache.has(key)) matCache.set(key, lookKind(new THREE.MeshStandardMaterial({ color, roughness, metalness }), metalness > 0.2 ? '' : 'surface'));
  return matCache.get(key);
};

export { mat, builtInModel, mats, doubleMat, glowMat, stdMat };
