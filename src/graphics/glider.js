import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { UP } from '../character/skin.js';
import { skipWhenHidden } from './visibility.js';

/* =====================================================================
   Glider
   ===================================================================== */

/* Glider in the style of Fortnite's default one: a blue sail stretched over a metal frame with two side engines,
   small swept wings, hoses underneath and hazard-striped ropes. The rider hangs from two handles.
   Local origin = the handles (where the hands go); the front is -z (it is turned like the player's yaw). */
const gliderParts = {};
function gliderStripes() {
  if (gliderParts.stripes) return gliderParts.stripes;
  const canvas = document.createElement('canvas');
  canvas.width = 8;
  canvas.height = 32;
  const ctx = canvas.getContext('2d');
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 ? '#1d1f22' : '#f2c230';
    ctx.fillRect(0, i * 4, 8, 4);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(1, 6);
  texture.colorSpace = THREE.SRGBColorSpace;
  gliderParts.stripes = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.7 });
  return gliderParts.stripes;
}
function sailMaterial(color) {
  const key = `sail${color}`;
  if (gliderParts[key]) return gliderParts[key];
  // woven fabric: fine cross-hatch over the base colour
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const base = new THREE.Color(color);
  ctx.fillStyle = `#${base.getHexString()}`;
  ctx.fillRect(0, 0, 64, 64);
  ctx.strokeStyle = `#${base.clone().multiplyScalar(0.86).getHexString()}`;
  ctx.lineWidth = 1;
  for (let i = 0; i < 64; i += 4) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 64); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(64, i); ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(6, 5);
  texture.colorSpace = THREE.SRGBColorSpace;
  gliderParts[key] = new THREE.MeshStandardMaterial({ map: texture, side: THREE.DoubleSide, roughness: 0.82, metalness: 0.05 });
  return gliderParts[key];
}
// the sail: a stretched tent, high in the middle, pulled down at the four corners
const SAIL_W = 2.35, SAIL_D = 1.75;
const sailHeight = (u, v) => 0.78 + 1.05 * Math.pow(1 - u * u, 0.55) * (1 - 0.32 * v * v) + 0.22 * (1 - u * u) * -v;
function sailGeometry() {
  if (gliderParts.sail) return gliderParts.sail;
  const geometry = new THREE.PlaneGeometry(2, 2, 22, 16);
  const pos = geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i), v = pos.getY(i);
    // the edges sag a little between the corners
    const sag = 0.16 * (1 - u * u) * (Math.abs(v) > 0.95 ? 1 : 0) + 0.12 * (1 - v * v) * (Math.abs(u) > 0.95 ? 1 : 0);
    pos.setXYZ(i, u * SAIL_W * (1 - 0.08 * v), sailHeight(u, v) - sag, -v * SAIL_D);
  }
  geometry.computeVertexNormals();
  gliderParts.sail = geometry;
  return geometry;
}
function makeGlider(color = '#4f9cc4') {
  const glider = new THREE.Group();
  const body = new THREE.Group();
  body.rotation.y = Math.PI; // built with the front at +z
  glider.add(body);
  gliderParts.metal ||= new THREE.MeshStandardMaterial({ color: '#b9c3c9', roughness: 0.42, metalness: 0.35 });
  gliderParts.dark ||= new THREE.MeshStandardMaterial({ color: '#4a5258', roughness: 0.6, metalness: 0.25 });
  gliderParts.rubber ||= new THREE.MeshStandardMaterial({ color: '#16181a', roughness: 0.9 });
  gliderParts.glow ||= new THREE.MeshStandardMaterial({ color: '#bff6ff', emissive: '#4fd8ff', emissiveIntensity: 1.4, roughness: 0.3 });
  gliderParts.hoseEnd ||= new THREE.MeshStandardMaterial({ color: '#2f54b8', roughness: 0.5, metalness: 0.3 });
  gliderParts.yellow ||= new THREE.MeshStandardMaterial({ color: '#f2c230', roughness: 0.5 });
  const { metal, dark, rubber, glow } = gliderParts;
  const add = (geometry, material, x, y, z, parent = body) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };
  const tube = (a, b, radius, material) => {
    const dir = new THREE.Vector3().subVectors(b, a);
    const mesh = add(new THREE.CylinderGeometry(radius, radius, dir.length(), 8), material, (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    mesh.quaternion.setFromUnitVectors(UP, dir.normalize());
    return mesh;
  };
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const FY = 0.42; // frame height above the handles
  // handles
  for (const s of [-1, 1]) {
    add(new THREE.CylinderGeometry(0.055, 0.055, 0.5, 8), rubber, s * 0.36, 0.08, 0);
    tube(V(s * 0.36, 0.33, 0), V(s * 0.5, FY, 0), 0.045, metal);
  }
  // frame: centre plate, cross tubes, side arms out to the engines
  add(new THREE.BoxGeometry(1.1, 0.1, 1.4), metal, 0, FY, 0.05);
  add(new THREE.BoxGeometry(0.8, 0.06, 1.0), dark, 0, FY + 0.07, 0.05);
  const ring = add(new THREE.TorusGeometry(0.22, 0.045, 8, 20).rotateX(Math.PI / 2), glow, 0, FY + 0.11, 0.05);
  ring.castShadow = false;
  for (const z of [-0.72, 0.78]) tube(V(-1.45, FY, z * 0.6), V(1.45, FY, z * 0.6), 0.06, metal);
  for (const s of [-1, 1]) {
    tube(V(s * 0.55, FY, 0.65), V(s * 1.42, FY, 0.3), 0.07, metal);
    tube(V(s * 0.55, FY, -0.6), V(s * 1.42, FY, -0.25), 0.07, metal);
    // engine pod with a glowing intake
    add(new THREE.CylinderGeometry(0.32, 0.34, 1.2, 14).rotateX(Math.PI / 2), metal, s * 1.55, FY, 0.05);
    add(new THREE.BoxGeometry(0.5, 0.08, 0.9), metal, s * 1.0, FY, 0.05); // deck between plate and engine
    add(new THREE.CylinderGeometry(0.2, 0.2, 0.05, 14).rotateX(Math.PI / 2), glow, s * 1.55, FY, 0.64);
    add(new THREE.TorusGeometry(0.22, 0.04, 6, 16), dark, s * 1.55, FY, 0.63);
    add(new THREE.CylinderGeometry(0.17, 0.25, 0.3, 12).rotateX(Math.PI / 2), dark, s * 1.55, FY, -0.65);
    add(new THREE.BoxGeometry(0.22, 0.1, 0.5), dark, s * 1.55, FY + 0.3, 0.05);
    // swept wing
    const wing = new THREE.Shape();
    wing.moveTo(0, 0.45);
    wing.lineTo(0.95, 0.05);
    wing.lineTo(1.05, -0.4);
    wing.lineTo(0, -0.5);
    wing.lineTo(0, 0.45);
    const wingGeometry = new THREE.ExtrudeGeometry(wing, { depth: 0.05, bevelEnabled: false }).rotateX(Math.PI / 2);
    const w = add(wingGeometry, metal, s * 1.75, FY - 0.05, 0);
    w.scale.x = s;
    const tip = add(new THREE.CylinderGeometry(0.05, 0.05, 0.55, 8).rotateX(Math.PI / 2), gliderParts.yellow, s * 2.78, FY - 0.07, -0.18);
    tip.castShadow = false;
    // hoses curling down under the frame, with blue end caps
    const hose = new THREE.CatmullRomCurve3([V(s * 1.5, FY - 0.25, -0.35), V(s * 1.35, FY - 0.75, -0.2), V(s * 0.95, FY - 1.0, 0.15), V(s * 0.7, FY - 0.85, 0.45)]);
    add(new THREE.TubeGeometry(hose, 12, 0.045, 6, false), rubber, 0, 0, 0);
    add(new THREE.CylinderGeometry(0.075, 0.075, 0.22, 10).rotateX(Math.PI / 2 - 0.5), gliderParts.hoseEnd, s * 0.7, FY - 0.85, 0.47);
  }
  // sail and hazard-striped ropes from its corners to the frame
  const sail = add(sailGeometry(), sailMaterial(color), 0, FY, 0);
  sail.castShadow = true;
  const stripes = gliderStripes();
  for (const su of [-1, 1]) for (const sv of [-1, 1]) {
    const cx = su * SAIL_W * (1 - 0.08 * sv), cz = -sv * SAIL_D;
    tube(V(cx, FY + sailHeight(su, sv) - 0.02, cz), V(su * 1.5, FY + 0.05, sv > 0 ? -0.45 : 0.55), 0.04, stripes);
  }
  tube(V(0, FY + 0.15, 0.05), V(0, FY + sailHeight(0, 0) - 0.05, 0), 0.03, dark); // centre strap
  // 50 gliders in the air at once: merge the ~40 parts into one mesh per material
  body.updateMatrixWorld(true);
  const byMaterial = new Map();
  for (const part of [...body.children]) {
    const g = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone();
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    g.applyMatrix4(part.matrix);
    if (!byMaterial.has(part.material)) byMaterial.set(part.material, []);
    byMaterial.get(part.material).push(g);
    body.remove(part);
  }
  for (const [material, geometries] of byMaterial) {
    const merged = new THREE.Mesh(mergeGeometries(geometries), material);
    merged.castShadow = material === sail.material;
    body.add(merged);
    for (const g of geometries) g.dispose();
  }
  glider.rotation.order = 'YXZ';
  skipWhenHidden(glider);
  return glider;
}

export { makeGlider };
