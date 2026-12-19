import * as THREE from 'three';
import { ITEM_ICONS } from './icons.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
// built-in models made from GLB files with tools/prep-model.mjs (originals in art/models/)
import PICKAXE_MODEL from './models/pickaxe.js';
import OIL_DRUM_MODEL from './models/oil-drum.js';
// fonts are bundled with the game (work offline and in the PWA)
import '@fontsource/anton/latin-400.css';
import '@fontsource/barlow-condensed/latin-500.css';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import '@fontsource/barlow-condensed/latin-800.css';
import './style.css';

const $ = (selector) => document.querySelector(selector);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#a9c7bd');
scene.fog = new THREE.FogExp2('#a9c7bd', 0.0015);
const camera = new THREE.PerspectiveCamera(64, innerWidth / innerHeight, 0.1, 1900);
// graphics option: HIGH draws at up to 1.5× (sharp on phones), BALANCED at 1×, FAST at 0.75× (for weaker devices)
const GRAPHICS = { high: 1.5, balanced: 1, fast: 0.75 };
let graphicsLevel = 'high';
const renderPixelRatio = () => (graphicsLevel === 'high' ? Math.min(devicePixelRatio, 1.5) : Math.min(devicePixelRatio, 1) * (graphicsLevel === 'fast' ? 0.75 : 1));
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(renderPixelRatio());
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.needsUpdate = true;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
$('#game').append(renderer.domElement);

scene.add(new THREE.HemisphereLight('#e5f5e5', '#565648', 2.15));
const sun = new THREE.DirectionalLight('#fff0ce', 3.5);
sun.position.set(-240, 460, 200);
sun.castShadow = true;
// the shadow map is drawn once for the whole (static) island, so it has to cover all of it
const shadowSize = Math.min(4096, renderer.capabilities?.maxTextureSize || 2048);
sun.shadow.mapSize.set(shadowSize, shadowSize);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.6;
sun.shadow.camera.left = -760;
sun.shadow.camera.right = 760;
sun.shadow.camera.top = 760;
sun.shadow.camera.bottom = -760;
sun.shadow.camera.far = 1400;
sun.shadow.autoUpdate = false;
sun.shadow.needsUpdate = true;
scene.add(sun);

const clock = new THREE.Clock();
const raycaster = new THREE.Raycaster();
const keys = new Set();
/* The island is not a circle: its coast is a sum of a few waves around the centre, which gives
   capes, bays and a long north-west arm. landEdge() is 0 at the centre and 1 on the shoreline. */
const islandRadius = 560; // average size
const coastRadius = (a) => islandRadius * (1 + 0.15 * Math.sin(2 * a + 0.9) + 0.10 * Math.sin(3 * a + 2.3) + 0.065 * Math.sin(5 * a + 0.2)
  + 0.04 * Math.sin(7 * a + 4.1) + 0.022 * Math.sin(11 * a + 1.7) + 0.012 * Math.sin(17 * a + 0.5));
const MAX_COAST = (() => { let m = 0; for (let i = 0; i < 720; i++) m = Math.max(m, coastRadius((i / 720) * Math.PI * 2)); return m; })();
/* A second, much smaller island far out at sea: the arena for Versus matches against friends. */
const ARENA_R = 175;
const arenaCoast = (a) => ARENA_R * (1 + 0.12 * Math.sin(2 * a + 1.3) + 0.08 * Math.sin(3 * a + 0.4) + 0.05 * Math.sin(5 * a + 2.2) + 0.025 * Math.sin(9 * a + 0.9));
const ISLANDS = {
  main: { id: 'main', x: 0, z: 0, coast: coastRadius, max: MAX_COAST, name: 'VERDANT REACH' },
  arena: { id: 'arena', x: 2600, z: 300, coast: arenaCoast, max: 0, name: 'SKIRMISH ISLE' },
};
ISLANDS.arena.max = (() => { let m = 0; for (let i = 0; i < 360; i++) m = Math.max(m, arenaCoast((i / 360) * Math.PI * 2)); return m; })();
/** The island a point belongs to (the two are far apart, so the closer centre wins). */
const islandAt = (x, z) => (Math.hypot(x - ISLANDS.arena.x, z - ISLANDS.arena.z) < 1100 ? ISLANDS.arena : ISLANDS.main);
/** 0 at the island's centre, 1 on its shoreline. */
const landEdge = (x, z) => {
  const isl = islandAt(x, z);
  const dx = x - isl.x, dz = z - isl.z;
  return Math.hypot(dx, dz) / isl.coast(Math.atan2(dz, dx));
};
const mapScale = 60 / islandRadius;
const PLAY_EDGE = 0.91; // the beach ends here; beyond it the ground drops under the sea
/** Pull a point back onto its island (keeps `margin` metres from the end of the beach). */
function clampToIsland(pos, margin = 0) {
  const isl = islandAt(pos.x, pos.z);
  const dx = pos.x - isl.x, dz = pos.z - isl.z;
  const d = Math.hypot(dx, dz);
  if (d < 1) return false;
  const limit = isl.coast(Math.atan2(dz, dx)) * PLAY_EDGE - margin;
  if (d <= limit) return false;
  pos.x = isl.x + (dx * limit) / d;
  pos.z = isl.z + (dz * limit) / d;
  return true;
}
const onIsland = (x, z, edge = 0.8) => landEdge(x, z) < edge;
/* =====================================================================
   Terrain (villages sit on flattened pads so floors are level)
   ===================================================================== */
const THEMES = {
  pines: { walls: ['#7a5a3e', '#8b6a48', '#6e5039'], roofs: ['#3f5a44', '#4a3a2e', '#556b4a'], plaza: '#7d6a4c', icon: '▲' },
  farm: { walls: ['#b8463a', '#d3c4a3', '#c9b28a'], roofs: ['#6e3b2c', '#8a5a3c', '#5b4636'], plaza: '#b39a5a', icon: '✣' },
  quarry: { walls: ['#9a968c', '#8b8a7f', '#a8a397'], roofs: ['#55524c', '#6b5f52', '#4d4a45'], plaza: '#8c887e', icon: '◆' },
  harbor: { walls: ['#6f9fb3', '#e4e0d4', '#8fb5c4'], roofs: ['#3e5f78', '#b0503c', '#2f4a5f'], plaza: '#cbb98a', icon: '⚓' },
  castle: { walls: ['#a49d8c', '#b7ae98', '#9c9482'], roofs: ['#4f5f6d', '#5d4a6e', '#3f4d5a'], plaza: '#8a8578', icon: '♛' },
  industrial: { walls: ['#7d8184', '#8a7a66', '#6f7d74'], roofs: ['#9a5a34', '#5f6366', '#7a4a2c'], plaza: '#7d7465', icon: '▦' },
  springs: { walls: ['#e6e2d8', '#d4dde0', '#ece6f0'], roofs: ['#4a7fa3', '#5a6fa8', '#6d5aa8'], plaza: '#9fb5a2', icon: '✧' },
  city: { walls: ['#c9c2b5', '#9fb0bd', '#d8cbb0', '#b57f6a', '#8e9aa6', '#e0d6c2', '#a9b7a0'], roofs: ['#4d5560', '#5f6670', '#3f4a52', '#6b5a4c'], plaza: '#9a958c', icon: '▣' },
};
const locations = [
  { name: 'HIGHCASTLE', x: -15, z: -25, color: '#e6c86a', theme: 'castle', layout: 'castle', padInner: 62, squarePad: true },
  { name: 'PINEWATCH', x: -275, z: -135, color: '#a9d578', theme: 'pines', layout: 'lodge' },
  { name: 'CRYSTAL SPRINGS', x: -350, z: -375, color: '#b6a6ff', theme: 'springs', layout: 'resort', padInner: 52 },
  { name: 'SUNMEADOW', x: -100, z: -345, color: '#f0d47a', theme: 'farm', layout: 'farmstead' },
  { name: 'BOULDER BLUFFS', x: 150, z: -315, color: '#c9b9a0', theme: 'quarry', layout: 'camp' },
  { name: 'OLD FOUNDRY', x: 370, z: -195, color: '#d98a6a', theme: 'industrial', layout: 'works', padInner: 52 },
  { name: 'LOWTIDE', x: 420, z: 220, color: '#83cbd2', theme: 'harbor', layout: 'street', padInner: 56 },
  { name: 'SKYLINE', x: 260, z: 30, color: '#9fc3e8', theme: 'city', layout: 'city', padInner: 66 },
  { name: 'COVE POINT', x: 175, z: 265, color: '#7fb8e0', theme: 'harbor', layout: 'ring' },
  { name: 'RUSTY YARD', x: -30, z: 410, color: '#e0915a', theme: 'industrial', layout: 'yard', padInner: 50 },
  { name: 'THE QUARRY', x: -180, z: 210, color: '#d4a47b', theme: 'quarry', layout: 'pit' },
  { name: 'TIMBER TRAIL', x: -400, z: 80, color: '#8fc56a', theme: 'pines', layout: 'trail' },
  // the Versus arena (a small island of its own)
  { name: 'WILLOW FARM', x: 2530, z: 260, color: '#f0d47a', theme: 'farm', layout: 'farmstead', island: 'arena' },
  { name: 'IRONWORKS', x: 2665, z: 245, color: '#d98a6a', theme: 'industrial', layout: 'works', island: 'arena' },
  { name: 'GLOW POOL', x: 2610, z: 375, color: '#b6a6ff', theme: 'springs', layout: 'resort', island: 'arena', small: true },
];
for (const place of locations) place.island ||= 'main';
/* Lone cabins and shacks out in the wild, away from the named places (same layout for every player). */
const cabinSites = (() => {
  let seed = 90517;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const sites = [];
  for (let tries = 0; tries < 9000 && sites.length < 60; tries++) {
    const x = (rnd() * 2 - 1) * MAX_COAST, z = (rnd() * 2 - 1) * MAX_COAST;
    if (landEdge(x, z) > 0.78) continue;
    if (locations.some((p) => Math.hypot(x - p.x, z - p.z) < (p.theme === 'castle' ? 125 : (p.padInner || 46) + 34))) continue;
    if (sites.some((p) => Math.hypot(x - p.x, z - p.z) < 60)) continue;
    sites.push({ x: Math.round(x), z: Math.round(z), kind: rnd() < 0.35 ? 'shack' : 'cabin' });
  }
  // a few lone cabins on the arena too
  const A = ISLANDS.arena, arenaPlaces = locations.filter((p) => p.island === 'arena');
  let found = 0;
  for (let tries = 0; tries < 3000 && found < 7; tries++) {
    const x = A.x + (rnd() * 2 - 1) * A.max, z = A.z + (rnd() * 2 - 1) * A.max;
    if (landEdge(x, z) > 0.74) continue;
    if (arenaPlaces.some((p) => Math.hypot(x - p.x, z - p.z) < 66)) continue;
    if (sites.some((p) => Math.hypot(x - p.x, z - p.z) < 46)) continue;
    sites.push({ x: Math.round(x), z: Math.round(z), kind: rnd() < 0.5 ? 'shack' : 'cabin' });
    found++;
  }
  return sites;
})();
const HILLS = [
  { x: -15, z: -25, h: 16, s: 3600 },
  { x: 168, z: 42, h: 9, s: 5880 },
  { x: -168, z: 56, h: 8, s: 5096 },
  { x: 84, z: -364, h: 7, s: 5880 },
  { x: -70, z: 322, h: 6, s: 6860 },
  { x: 448, z: -112, h: 7, s: 5096 },
  { x: -448, z: -154, h: 8, s: 5488 },
  { x: 280, z: 336, h: 6, s: 4704 },
  { x: -420, z: 322, h: 7, s: 5096 },
  { x: 430, z: -330, h: 7, s: 4000 },
  { x: 150, z: 470, h: 6, s: 4000 },
  { x: 2600, z: 300, h: 7, s: 1800 },
  { x: 2550, z: 390, h: 5, s: 1200 },
  { x: 2690, z: 190, h: 5, s: 1300 },
];
const rawLand = (x, z) => {
  let y = 1.2 + Math.sin(x * 0.03) * Math.cos(z * 0.026) * 1.4 + Math.sin(x * 0.071 + 1) * Math.sin(z * 0.06) * 0.7;
  for (const hill of HILLS) y += hill.h * Math.exp(-((x - hill.x) ** 2 + (z - hill.z) ** 2) / hill.s);
  return y;
};
const pads = [
  ...locations.map((p) => ({ x: p.x, z: p.z, square: !!p.squarePad, inner: p.padInner || 46, outer: (p.padInner || 46) + (p.squarePad ? 26 : 22), base: rawLand(p.x, p.z) })),
  ...cabinSites.map((p) => ({ x: p.x, z: p.z, inner: 17, outer: 30, base: rawLand(p.x, p.z) })),
];
/** Pads are round, except the castle's, which is square so its corner towers stand on level ground. */
const padDistance = (pad, x, z) => (pad.square ? Math.max(Math.abs(x - pad.x), Math.abs(z - pad.z)) : Math.hypot(x - pad.x, z - pad.z));
const terrainY = (x, z) => {
  let y = rawLand(x, z);
  for (const pad of pads) {
    if (Math.abs(x - pad.x) >= pad.outer || Math.abs(z - pad.z) >= pad.outer) continue; // (exact: too far either way)
    const d = padDistance(pad, x, z);
    if (d < pad.outer) y += (pad.base - y) * (1 - THREE.MathUtils.smoothstep(d, pad.inner, pad.outer));
  }
  return y - THREE.MathUtils.smoothstep(landEdge(x, z), 0.82, 1) * 16;
};
const random = (() => {
  let seed = 42071;
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
})();
const mat = (color, roughness = 0.85) => new THREE.MeshStandardMaterial({ color, roughness });
const flatMat = (color, roughness = 0.9) => new THREE.MeshStandardMaterial({ color, roughness, flatShading: true });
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
  floorboards: new THREE.MeshStandardMaterial({ color: '#9a7a56', roughness: 0.92 }),
  glass: new THREE.MeshStandardMaterial({ color: '#bfe6e6', roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.28, depthWrite: false }),
  lamp: new THREE.MeshStandardMaterial({ color: '#ffd08a', emissive: '#ffb257', emissiveIntensity: 2.2, roughness: 0.4 }),
  gold: new THREE.MeshStandardMaterial({ color: '#e8b857', emissive: '#d18128', emissiveIntensity: 0.35, roughness: 0.4 }),
  leaf: flatMat('#ffffff', 0.95), needles: flatMat('#ffffff', 0.95), bush: flatMat('#ffffff', 1),
};

/* =====================================================================
   Breakable pieces: every wall, floor, flight of stairs, roof, bit of furniture, tree, rock and prop that the
   pickaxe (and, for builds, bullets) can break. Map pieces get the same ids on every device (the world is built
   from fixed seeds), so online only ids and health travel.
   ===================================================================== */
const PIECE_HP = { WALL: 200, FLOOR: 250, STAIRS: 200, ROOF: 250, FURNITURE: 100, TREE: 150, ROCK: 100, PROP: 150, BUILD: 150 };
const pieces = [];
let pieceNow = null; // while the world is built: the piece new geometry and colliders belong to
function newPiece(kind, hp = PIECE_HP[kind] ?? 150, extra = {}) {
  const p = { id: pieces.length, kind, label: kind, hp, maxHp: hp, ranges: [], colliders: [], inst: [], broken: false, ...extra };
  pieces.push(p);
  return p;
}
/** Everything made inside fn belongs to piece p. */
function inPiece(p, fn) {
  const prev = pieceNow;
  pieceNow = p;
  try { fn(); } finally { pieceNow = prev; }
  return p;
}
const tagGeometry = (g) => { if (pieceNow) g.userData.piece = pieceNow; };
/** After merging `list` into `mesh`: where each piece's vertices ended up (to hide them) and which piece owns a triangle. */
function bindPieces(list, mesh) {
  const table = [];
  let offset = 0;
  for (const g of list) {
    const n = g.attributes.position.count, p = g.userData.piece;
    if (p) {
      p.ranges.push({ geometry: mesh.geometry, start: offset, count: n });
      table.push([offset, offset + n, p]);
    }
    offset += n;
  }
  if (table.length) mesh.userData.pieceRanges = table;
}
/** The piece a ray hit belongs to (null: something that doesn't break, like a floor or a corner post). */
function pieceOfHit(object, hit) {
  if (object.userData.piece) return object.userData.piece;
  const table = object.userData.pieceRanges;
  if (!table || hit.faceIndex == null) return null;
  const v = hit.faceIndex * 3;
  let lo = 0, hi = table.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1, [a, b, p] = table[mid];
    if (v < a) hi = mid - 1; else if (v >= b) lo = mid + 1; else return p;
  }
  return null;
}
const ZERO_MATRIX = new THREE.Matrix4().makeScale(0, 0, 0);
let shadowDirtyAt = -1;
/** Make a piece vanish (its triangles collapse, its colliders stop, its instances shrink to nothing). */
const brokenPieces = [];
function breakPiece(p) {
  if (p.broken) return;
  p.broken = true;
  p.hp = 0;
  brokenPieces.push(p);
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
  shadowDirtyNear((box.min.x + box.max.x) / 2, (box.min.z + box.max.z) / 2);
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
  const now = matchTime;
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
  for (const p of pieces) { p.hp = p.maxHp; p.falling = false; }
  clearBuilds();
  shadowDirtyAt = performance.now();
}
/** Back as it was (a new match). */
function restorePiece(p) {
  p.hp = p.maxHp;
  if (!p.broken) return;
  p.broken = false;
  for (const r of p.ranges) {
    const attr = r.geometry.attributes.position;
    attr.array.set(r.saved, r.start * 3);
    attr.addUpdateRange(r.start * 3, r.count * 3);
    attr.needsUpdate = true;
  }
  for (const c of p.colliders) c.dead = false;
  for (const it of p.inst) {
    it.mesh.setMatrixAt(it.index, it.matrix);
    it.mesh.instanceMatrix.addUpdateRange(it.index * 16, 16);
    it.mesh.instanceMatrix.needsUpdate = true;
  }
}
/** A tree or rock: its instances (and their matrices, to put them back) and the piece they belong to. */
function instancePiece(p, mesh, index) {
  const matrix = new THREE.Matrix4();
  mesh.getMatrixAt(index, matrix);
  p.inst.push({ mesh, index, matrix });
  (mesh.userData.instPieces ||= [])[index] = p;
}

/* =====================================================================
   Colliders (walls, furniture, trees, rocks) on a coarse grid
   ===================================================================== */
const COLL_CELL = 12;
const collGrid = new Map();
const cellKey = (ix, iz) => (ix + 512) * 1024 + (iz + 512);
function addCollider(c) {
  if (pieceNow) { pieceNow.colliders.push(c); c.piece = pieceNow; } // (goes when the piece breaks)
  const reach = (c.type === 'circle' ? c.r : Math.hypot(c.hx, c.hz)) + 2;
  for (let ix = Math.floor((c.x - reach) / COLL_CELL); ix <= Math.floor((c.x + reach) / COLL_CELL); ix++) {
    for (let iz = Math.floor((c.z - reach) / COLL_CELL); iz <= Math.floor((c.z + reach) / COLL_CELL); iz++) {
      const key = cellKey(ix, iz);
      if (!collGrid.has(key)) collGrid.set(key, []);
      collGrid.get(key).push(c);
    }
  }
  return c;
}
const addCircleCollider = (x, z, r, y0 = -1e9, y1 = 1e9) => addCollider({ type: 'circle', x, z, r, y0, y1 });
const addBoxCollider = (x, z, angle, hx, hz, y0, y1) => addCollider({ type: 'box', x, z, c: Math.cos(angle), s: Math.sin(angle), hx, hz, y0, y1 });

/** Push `pos` (feet position) out of any solid it overlaps. Returns true on contact. */
function resolveCollisions(pos, radius, height = 3.4) {
  const list = collGrid.get(cellKey(Math.floor(pos.x / COLL_CELL), Math.floor(pos.z / COLL_CELL)));
  let hit = buildCols.size && buildsNear(pos.x, pos.z) ? resolveRamps(pos, radius, height) : false;
  if (!list) return hit;
  for (let pass = 0; pass < 2; pass++) {
    for (const c of list) {
      if (c.dead || pos.y >= c.y1 - (c.step || 0.25) || pos.y + height <= c.y0) continue;
      const dx = pos.x - c.x, dz = pos.z - c.z;
      if (c.type === 'circle') {
        const rr = c.r + radius, d2 = dx * dx + dz * dz;
        if (d2 >= rr * rr) continue;
        const d = Math.sqrt(d2) || 1e-4;
        pos.x += (dx / d) * (rr - d);
        pos.z += (dz / d) * (rr - d);
        hit = true;
        continue;
      }
      const lx = dx * c.c - dz * c.s, lz = dx * c.s + dz * c.c;
      const ex = lx - Math.max(-c.hx, Math.min(c.hx, lx)), ez = lz - Math.max(-c.hz, Math.min(c.hz, lz));
      const d2 = ex * ex + ez * ez;
      if (d2 >= radius * radius) continue;
      let px, pz;
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2), k = (radius - d) / d;
        px = ex * k; pz = ez * k;
      } else {
        const ox = c.hx - Math.abs(lx), oz = c.hz - Math.abs(lz);
        if (ox < oz) { px = (ox + radius) * (lx < 0 ? -1 : 1); pz = 0; } else { px = 0; pz = (oz + radius) * (lz < 0 ? -1 : 1); }
      }
      pos.x += px * c.c + pz * c.s;
      pos.z += -px * c.s + pz * c.c;
      hit = true;
    }
  }
  return hit;
}

/* =====================================================================
   Building (Fortnite-style): walls, floors and ramps on a grid, paid with materials that the pickaxe
   knocks out of anything breakable. One universal material ("MATS"). Every piece is a 3×3 grid of tiles
   that can be edited out (doors, windows, holes); a piece that loses its support comes down.
   ===================================================================== */
const BUILD_G = 7;          // grid cell (a wall is this wide)
const BUILD_H = 6;          // one level (a wall is this tall; a ramp climbs this much over one cell)
const BUILD_COST = 10;
const BUILD_HP = 150;
const MATS_MAX = 999;
const RAMP_STEP = 1.2;      // how much higher a ramp's surface can be and still be walked onto
const BUILD_LIMIT = 1500;   // pieces standing at once (all kinds)
const ALL_TILES = 511;      // every tile of the 3×3 edited out (not allowed)
const BUILD_KINDS = ['wall', 'floor', 'ramp'];
const BUILD_LABELS = { wall: 'WALL', floor: 'FLOOR', ramp: 'RAMP' };
const RAMP_TURN = [0, -Math.PI / 2, Math.PI, Math.PI / 2]; // ramp climbing +x, +z, -x, -z
const RAMP_L = Math.hypot(BUILD_G, BUILD_H);
const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const builds = new Map();     // id → build
const buildKeys = new Map();  // grid slot → build
const buildCols = new Map();  // grid cell → builds in it (walls: the cell on their +x / +z side)
const buildNear = new Map();  // coarse cell (4×4 grid cells) → builds within a cell of it: quick "nothing here"
const colKey = (ix, iz) => (ix + 4096) * 8192 + (iz + 4096);
const nearKey = (ix, iz) => colKey(Math.floor(ix / 4), Math.floor(iz / 4));
/** Any build close to (x, z)? (one map lookup; most of the island has none) */
const buildsNear = (x, z) => buildNear.has(nearKey(Math.floor(x / BUILD_G), Math.floor(z / BUILD_G)));
let nextBuildId = 1e6, tempBuildSeq = 0;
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
  && Math.abs(spec.x) < 2000 && Math.abs(spec.z) < 2000 && Number.isFinite(spec.y) && Math.abs(spec.y) < 1000 // (the Versus isle is 2.6 km out) && Number.isInteger(spec.d) && spec.d >= 0 && spec.d < 4;
const validMask = (m) => Number.isInteger(m) && m >= 0 && m < ALL_TILES;

/**
 * What a piece is made of for walking and bumping, worked out once per edit: the tiles left (floors and ramps:
 * u along x / the climb 0..G, v across −G/2..G/2) and, for walls, the solid runs of each column.
 */
function buildParts(b) {
  const G = BUILD_G, H = BUILD_H, t = G / 3, m = b.mask;
  b.tiles = [];
  b.runs = [];
  if (b.type === 'wall') {
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        if (tileGone(m, i, j)) continue;
        let k = j;
        while (k + 1 < 3 && !tileGone(m, i, k + 1)) k++;
        b.runs.push({ a1: -G / 2 + i * t, a2: -G / 2 + (i + 1) * t, y1: b.y0 + (j * H) / 3, y2: b.y0 + ((k + 1) * H) / 3 });
        j = k;
      }
    }
  } else {
    for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) if (!tileGone(m, i, j)) b.tiles.push({ u1: i * t, u2: (i + 1) * t, v1: -G / 2 + j * t, v2: -G / 2 + (j + 1) * t });
  }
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
    else for (const t of b.tiles) b.colliders.push(addBoxCollider(b.cx - G / 2 + (t.u1 + t.u2) / 2, b.cz + (t.v1 + t.v2) / 2, 0, G / 6, G / 6, spec.y - 0.9, spec.y - 0.5));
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
  const key = buildKey(spec);
  if (buildKeys.has(key) || builds.size >= BUILD_LIMIT) return null;
  const kind = BUILD_KINDS[spec.k], G = BUILD_G;
  const matrix = buildFrame(spec);
  const b = {
    id, build: true, kind: 'BUILD', type: kind, label: BUILD_LABELS[kind], spec, key, owner, hp: BUILD_HP, maxHp: BUILD_HP, broken: false,
    matrix, y0: spec.y, colliders: [], set: null, slot: -1, mask: validMask(mask) ? mask : 0, born: matchTime,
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
  shadowDirtyNear(b.cx, b.cz);
  return b;
}
/** Edit a piece: the tiles in the mask are knocked out (0: whole again). */
function editBuild(b, mask) {
  if (!builds.has(b.id) || b.mask === mask || !validMask(mask)) return false;
  removeFromSet(b);
  b.mask = mask;
  buildParts(b);
  buildColliders(b);
  addToSet(b, buildSet(b.type, mask));
  shadowDirtyNear(b.cx, b.cz);
  return true;
}
function removeCollider(c) {
  c.dead = true;
  const reach = (c.type === 'circle' ? c.r : Math.hypot(c.hx, c.hz)) + 2;
  for (let ix = Math.floor((c.x - reach) / COLL_CELL); ix <= Math.floor((c.x + reach) / COLL_CELL); ix++) {
    for (let iz = Math.floor((c.z - reach) / COLL_CELL); iz <= Math.floor((c.z + reach) / COLL_CELL); iz++) {
      const list = collGrid.get(cellKey(ix, iz));
      const at = list ? list.indexOf(c) : -1;
      if (at >= 0) list.splice(at, 1);
    }
  }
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
  shadowDirtyNear(b.cx, b.cz);
}
function clearBuilds() {
  for (const b of [...builds.values()]) destroyBuild(b, false);
  nextBuildId = 1e6;
  collapseQueue.length = 0;
}

/* ---------- the island's shadows: redrawn (not too often) when something changed in sight ---------- */
const shadowSpots = [];
function shadowDirtyNear(x, z) {
  if (shadowSpots.length > 63) shadowSpots.shift();
  shadowSpots.push(x, z);
}
/** True when a change worth redrawing the shadows for is within sight of the camera. */
function shadowsWanted() {
  if (shadowDirtyAt >= 0) { shadowDirtyAt = -1; shadowSpots.length = 0; return true; } // (map pieces breaking)
  for (let i = 0; i < shadowSpots.length; i += 2) {
    if (Math.hypot(shadowSpots[i] - camera.position.x, shadowSpots[i + 1] - camera.position.z) < 320) { shadowSpots.length = 0; return true; }
  }
  return false;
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
  const stamp = ++occStamp;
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
        if (b.mask) {
          // only over the tiles left (a little past their edges still counts)
          let on = false;
          for (const t of b.tiles) if (u >= t.u1 - 0.35 && u <= t.u2 + 0.35 && v >= t.v1 - 0.35 && v <= t.v2 + 0.35) { on = true; break; }
          if (!on) continue;
        }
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
    if (Math.abs(b.y0 + (BUILD_H * u) / G - y) < 0.5) return b;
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

/* ---------- support: a piece that's not (through others) standing on the ground comes down ---------- */
let groundNoBuilds = false;
/** Height of the map (terrain, houses' floors and roofs, storeys) under (x, z), builds left out. */
function mapGround(x, z, fromY) {
  groundNoBuilds = true;
  try { return groundAt(x, z, fromY); } finally { groundNoBuilds = false; }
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
  collapseQueue.push({ p, at: matchTime + delay });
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

/* =====================================================================
   Island mesh
   ===================================================================== */
function makeIsland() {
  // one sea for both islands
  const water = new THREE.Mesh(new THREE.CircleGeometry(4400, 96), new THREE.MeshStandardMaterial({ color: '#4a7a7e', roughness: 0.3, metalness: 0.15 }));
  water.rotation.x = -Math.PI / 2;
  water.position.set(1300, -10.5, 150);
  water.receiveShadow = true;
  scene.add(water);
  buildLand(ISLANDS.main, 170, 460);
  buildLand(ISLANDS.arena, 64, 220);
}

/** Ground mesh (polar grid out to the coastline, vertex-coloured) and the beach strip of one island. */
function buildLand(isl, rings, segments) {
  const vertices = [], colors = [], indices = [];
  const grass = new THREE.Color('#617c4d'), grassDark = new THREE.Color('#4f6b40'), sandTint = new THREE.Color('#c6b67d');
  const highTint = new THREE.Color('#89905d');
  const wheat = new THREE.Color('#c9b061'), wheatDark = new THREE.Color('#a9a04f'), gravel = new THREE.Color('#8f8b80'), moss = new THREE.Color('#7fa37a');
  const plazaColors = Object.fromEntries(Object.entries(THEMES).map(([key, theme]) => [key, new THREE.Color(theme.plaza)]));
  const tint = new THREE.Color();
  for (let ring = 0; ring <= rings; ring++) {
    const t = ring / rings;
    for (let segment = 0; segment <= segments; segment++) {
      const angle = (segment / segments) * Math.PI * 2;
      const radius = t * isl.coast(angle);
      const x = isl.x + Math.cos(angle) * radius;
      const z = isl.z + Math.sin(angle) * radius;
      const y = terrainY(x, z);
      vertices.push(x, y, z);
      const patch = 0.5 + 0.5 * Math.sin(x * 0.11 + Math.cos(z * 0.07) * 2) * Math.cos(z * 0.09 - x * 0.02);
      tint.copy(grass).lerp(grassDark, patch * 0.6);
      tint.lerp(sandTint, THREE.MathUtils.clamp((t - 0.78) * 3, 0, 0.72));
      tint.lerp(highTint, THREE.MathUtils.clamp((y - 7) / 16, 0, 0.28));
      for (const place of locations) {
        const d = Math.hypot(x - place.x, z - place.z);
        if (d > 95) continue;
        const theme = place.theme;
        if (theme === 'farm' && d > 40 && d < 85) {
          // striped wheat fields around the farm
          const stripe = Math.sin((x * 0.6 + z * 0.8) * 0.32) > 0 ? wheat : wheatDark;
          tint.lerp(stripe, 0.75 * (1 - THREE.MathUtils.smoothstep(d, 70, 85)));
        }
        if (theme === 'quarry' && d < 75) tint.lerp(gravel, 0.75 * (1 - THREE.MathUtils.smoothstep(d, 45, 75)));
        if (theme === 'springs' && d < 60) tint.lerp(moss, 0.5 * (1 - THREE.MathUtils.smoothstep(d, 30, 60)));
        if (theme === 'industrial' && d < 55) tint.lerp(gravel, 0.45 * (1 - THREE.MathUtils.smoothstep(d, 35, 55)));
        if (d < 22) tint.lerp(plazaColors[theme], (1 - THREE.MathUtils.smoothstep(d, 12, 22)) * 0.85);
      }
      colors.push(tint.r, tint.g, tint.b);
      if (ring < rings && segment < segments) {
        const a = ring * (segments + 1) + segment;
        const b = a + segments + 1;
        indices.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const land = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  land.receiveShadow = true;
  scene.add(land);


  const shoreVertices = [], shoreIndices = [];
  const shoreInner = 0.84, shoreOuter = 0.96;
  // enough rings that the sand follows the curve of the coast instead of floating above it
  const shoreRings = 16;
  for (let ring = 0; ring <= shoreRings; ring++) {
    const t = shoreInner + (shoreOuter - shoreInner) * (ring / shoreRings);
    for (let segment = 0; segment <= segments; segment++) {
      const angle = (segment / segments) * Math.PI * 2;
      const radius = t * isl.coast(angle);
      const x = isl.x + Math.cos(angle) * radius, z = isl.z + Math.sin(angle) * radius;
      shoreVertices.push(x, terrainY(x, z) + 0.12, z);
      if (ring < shoreRings && segment < segments) {
        const inner = ring * (segments + 1) + segment, outer = inner + segments + 1;
        shoreIndices.push(inner, inner + 1, outer, inner + 1, outer + 1, outer);
      }
    }
  }
  const shoreGeometry = new THREE.BufferGeometry();
  shoreGeometry.setAttribute('position', new THREE.Float32BufferAttribute(shoreVertices, 3));
  shoreGeometry.setIndex(shoreIndices);
  shoreGeometry.computeVertexNormals();
  const beach = new THREE.Mesh(shoreGeometry, new THREE.MeshStandardMaterial({ color: '#c4b585', side: THREE.DoubleSide, roughness: 1 }));
  scene.add(beach);
}

/* =====================================================================
   Vegetation & rocks (instanced, with collision circles)
   ===================================================================== */
const occluders = [];
const BROAD_CAP = 650, PINE_CAP = 700, BUSH_CAP = 930, ROCK_CAP = 470;
const broadTrunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.42, 0.72, 7, 7).translate(0, 3.5, 0), mats.bark, BROAD_CAP);
const broadCrowns = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), mats.leaf, BROAD_CAP * 3);
const pineTrunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.3, 0.55, 9, 6).translate(0, 4.5, 0), mats.bark, PINE_CAP);
const pineCones = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1, 8).translate(0, 0.5, 0), mats.needles, PINE_CAP * 3);
const bushes = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), mats.bush, BUSH_CAP);
const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), mats.rock, ROCK_CAP);
for (const mesh of [broadTrunks, broadCrowns, pineTrunks, pineCones, bushes, rocks]) {
  mesh.count = 0;
  mesh.castShadow = mesh !== bushes;
  mesh.receiveShadow = true;
  scene.add(mesh);
}
occluders.push(broadTrunks, pineTrunks, rocks);
const solidSpots = [];
const node = new THREE.Object3D();
const color = new THREE.Color();
const placeInstance = (mesh, x, y, z, sx, sy, sz, yaw = 0, tilt = 0) => {
  node.position.set(x, y, z);
  node.rotation.set(tilt, yaw, tilt * 0.6);
  node.scale.set(sx, sy, sz);
  node.updateMatrix();
  mesh.setMatrixAt(mesh.count++, node.matrix);
};
const tintInstance = (mesh, hex, jitter = 0.25) => {
  mesh.setColorAt(mesh.count - 1, color.set(hex).multiplyScalar(1 - jitter / 2 + random() * jitter));
};
/** A random point on land (seeded, so the island is the same for everyone). */
function landSample(maxEdge = 0.8, isl = ISLANDS.main) {
  for (let i = 0; i < 40; i++) {
    const x = isl.x + (random() * 2 - 1) * isl.max, z = isl.z + (random() * 2 - 1) * isl.max;
    if (landEdge(x, z) < maxEdge) return { x, z };
  }
  return { x: isl.x, z: isl.z };
}
const spotFree = (x, z, gap) => {
  if (landEdge(x, z) > 0.84) return false;
  for (const pad of pads) if (padDistance(pad, x, z) < pad.inner + gap) return false;
  for (const spot of solidSpots) if (Math.hypot(x - spot.x, z - spot.z) < spot.r + gap) return false;
  return true;
};

function makeBroadTree(x, z, s) {
  if (broadTrunks.count >= BROAD_CAP) return;
  const base = terrainY(x, z) - 0.4, yaw = random() * TAU;
  const piece = newPiece('TREE');
  placeInstance(broadTrunks, x, base, z, s, s, s, yaw);
  instancePiece(piece, broadTrunks, broadTrunks.count - 1);
  const blobs = [[0, 7.6, 0, 3.4], [1.7, 6.6, 0.8, 2.5], [-1.4, 6.9, -1.2, 2.6]];
  for (const [ox, oy, oz, r] of blobs) {
    const c = Math.cos(yaw), sn = Math.sin(yaw);
    placeInstance(broadCrowns, x + (ox * c + oz * sn) * s, base + oy * s, z + (-ox * sn + oz * c) * s, r * s, r * s * 0.86, r * s, random() * TAU, (random() - 0.5) * 0.3);
    tintInstance(broadCrowns, random() < 0.5 ? '#4b7a45' : '#5f8a4c');
    instancePiece(piece, broadCrowns, broadCrowns.count - 1);
  }
  inPiece(piece, () => addCircleCollider(x, z, 0.62 * s + 0.1));
  solidSpots.push({ x, z, r: 1.4 * s });
}

function makePine(x, z, s) {
  if (pineTrunks.count >= PINE_CAP) return;
  const base = terrainY(x, z) - 0.4, yaw = random() * TAU;
  const piece = newPiece('TREE');
  placeInstance(pineTrunks, x, base, z, s, s, s, yaw);
  instancePiece(piece, pineTrunks, pineTrunks.count - 1);
  for (let tier = 0; tier < 3; tier++) {
    const r = (3.5 - tier * 0.95) * s, h = (5.4 - tier * 0.95) * s;
    placeInstance(pineCones, x, base + (3.2 + tier * 2.9) * s, z, r, h, r, yaw + tier);
    tintInstance(pineCones, tier === 2 ? '#3f6e4a' : '#2f5b40', 0.2);
    instancePiece(piece, pineCones, pineCones.count - 1);
  }
  inPiece(piece, () => addCircleCollider(x, z, 0.5 * s + 0.1));
  solidSpots.push({ x, z, r: 1.2 * s });
}

function makeBush(x, z, s) {
  if (bushes.count >= BUSH_CAP) return;
  placeInstance(bushes, x, terrainY(x, z) + 0.3 * s, z, 1.5 * s, 1.05 * s, 1.4 * s, random() * TAU);
  tintInstance(bushes, random() < 0.5 ? '#4f7a3f' : '#66894a', 0.3);
  // bushes break too (no collider: you walk through them; the pickaxe finds them in bushGrid)
  const piece = newPiece('BUSH', 50, { x, z, r: 1.3 * s, y: terrainY(x, z) });
  instancePiece(piece, bushes, bushes.count - 1);
  const reach = piece.r + 5; // (found from the cells around it too)
  for (let ix = Math.floor((x - reach) / COLL_CELL); ix <= Math.floor((x + reach) / COLL_CELL); ix++) {
    for (let iz = Math.floor((z - reach) / COLL_CELL); iz <= Math.floor((z + reach) / COLL_CELL); iz++) {
      const key = cellKey(ix, iz);
      if (!bushGrid.has(key)) bushGrid.set(key, []);
      bushGrid.get(key).push(piece);
    }
  }
}
const bushGrid = new Map();

function makeRock(x, z, s) {
  if (rocks.count >= ROCK_CAP) return;
  const sx = 1.35 * s, sy = (0.75 + random() * 0.45) * s, sz = 1.1 * s;
  placeInstance(rocks, x, terrainY(x, z) + sy * 0.35, z, sx, sy, sz, random() * TAU, (random() - 0.5) * 0.4);
  tintInstance(rocks, random() < 0.5 ? '#a9ab9f' : '#8e9488', 0.18);
  const piece = newPiece('ROCK');
  instancePiece(piece, rocks, rocks.count - 1);
  inPiece(piece, () => addCircleCollider(x, z, Math.max(sx, sz) * 0.88, -1e9, terrainY(x, z) + sy * 1.2));
  solidSpots.push({ x, z, r: Math.max(sx, sz) + 0.6 });
}

const nearLocation = (x, z, theme, radius) => locations.some((p) => p.theme === theme && Math.hypot(x - p.x, z - p.z) < radius);
function scatterNature() {
  // mostly scattered trees with a few small groves; pines dominate around Pinewatch, open fields around Sunmeadow
  const groves = Array.from({ length: 44 }, () => {
    const p = landSample(0.7);
    return { x: p.x, z: p.z, spread: 8 + random() * 7 };
  });
  let attempts = 0;
  while (broadTrunks.count + pineTrunks.count < 1050 && attempts++ < 26000) {
    let x, z, gap = 6;
    if (random() < 0.22) {
      const c = groves[Math.floor(random() * groves.length)];
      const a = random() * TAU, r = Math.sqrt(random()) * c.spread;
      x = c.x + Math.cos(a) * r; z = c.z + Math.sin(a) * r; gap = 3;
    } else {
      ({ x, z } = landSample(0.8));
    }
    if (nearLocation(x, z, 'farm', 95) && random() < 0.8) continue;
    if (!spotFree(x, z, gap)) continue;
    const high = THREE.MathUtils.clamp((terrainY(x, z) - 4) / 12, 0, 1);
    const pineChance = nearLocation(x, z, 'pines', 120) ? 0.9 : nearLocation(x, z, 'springs', 90) ? 0.15 : 0.3 + high * 0.4;
    if (random() < pineChance) makePine(x, z, 0.9 + random() * 0.55);
    else makeBroadTree(x, z, 0.85 + random() * 0.55);
  }
  attempts = 0;
  const quarries = locations.filter((p) => p.theme === 'quarry');
  while (rocks.count < ROCK_CAP && attempts++ < 9000) {
    let x, z;
    const nearQuarry = rocks.count < 26 * quarries.length;
    if (nearQuarry) {
      const quarry = quarries[rocks.count % quarries.length];
      const a = random() * TAU, r = 48 + random() * 40;
      x = quarry.x + Math.cos(a) * r; z = quarry.z + Math.sin(a) * r;
    } else {
      ({ x, z } = landSample(0.8));
    }
    if (!spotFree(x, z, 4)) continue;
    const s = 1.3 + random() * 2.2 + (nearQuarry ? 1 : 0);
    makeRock(x, z, s);
    if (random() < 0.4) {
      const b = random() * TAU, ox = x + Math.cos(b) * s * 1.9, oz = z + Math.sin(b) * s * 1.9;
      if (spotFree(ox, oz, 0.5)) makeRock(ox, oz, s * (0.45 + random() * 0.3));
    }
  }
  attempts = 0;
  while (bushes.count < BUSH_CAP && attempts++ < 9000) {
    const { x, z } = landSample(0.8);
    if (!spotFree(x, z, -0.6)) continue;
    makeBush(x, z, 0.7 + random() * 0.7);
  }
  // the Versus arena: a lighter sprinkle of trees, rocks and bushes
  const A = ISLANDS.arena;
  for (let placed = 0, tries = 0; placed < 115 && tries < 4000; tries++) {
    const { x, z } = landSample(0.8, A);
    if (!spotFree(x, z, 6)) continue;
    if (random() < 0.45) makePine(x, z, 0.9 + random() * 0.5); else makeBroadTree(x, z, 0.85 + random() * 0.5);
    placed++;
  }
  for (let placed = 0, tries = 0; placed < 40 && tries < 2000; tries++) {
    const { x, z } = landSample(0.8, A);
    if (!spotFree(x, z, 4)) continue;
    makeRock(x, z, 1.3 + random() * 2);
    placed++;
  }
  for (let placed = 0, tries = 0; placed < 90 && tries < 2000; tries++) {
    const { x, z } = landSample(0.8, A);
    if (!spotFree(x, z, -0.6)) continue;
    makeBush(x, z, 0.7 + random() * 0.7);
    placed++;
  }
  for (const mesh of [broadTrunks, broadCrowns, pineTrunks, pineCones, bushes, rocks]) {
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }
}

/* =====================================================================
   Buildings: walls with real openings, ceiling, gable roof, rooms
   Character is ~3.5 units tall → walls 7, doors 3.4 × 5.
   ===================================================================== */
const houses = [];
/** Houses on a coarse grid (by the circle they reach): ground, inside and storey checks only look at the few nearby. */
const HOUSE_CELL = 64, houseGrid = new Map(), NO_HOUSES = [];
function registerHouse(h) {
  const r = Math.sqrt(h.reach2);
  for (let ix = Math.floor((h.x - r) / HOUSE_CELL); ix <= Math.floor((h.x + r) / HOUSE_CELL); ix++) {
    for (let iz = Math.floor((h.z - r) / HOUSE_CELL); iz <= Math.floor((h.z + r) / HOUSE_CELL); iz++) {
      const key = cellKey(ix, iz);
      if (!houseGrid.has(key)) houseGrid.set(key, []);
      houseGrid.get(key).push(h);
    }
  }
}
const housesNear = (x, z) => houseGrid.get(cellKey(Math.floor(x / HOUSE_CELL), Math.floor(z / HOUSE_CELL))) || NO_HOUSES;
const houseOccluders = [];
const interiorLamps = [];
const buildingParts = new Map();
const WALL_T = 0.5, DOOR_W = 3.4, DOOR_H = 5, ROOF_OV = 1.3;
const wallPalette = ['#c9b28a', '#a8a083', '#bf9a74', '#9aa8a3', '#d3c4a3', '#b7876a'];
const roofPalette = ['#7a4b3b', '#56695a', '#6e5646', '#4f5f6d', '#8a5a3c'];
const wallMats = new Map();
const wallMat = (hex) => {
  if (!wallMats.has(hex)) wallMats.set(hex, mat(hex, 0.88));
  return wallMats.get(hex);
};
const _m4 = new THREE.Matrix4();
const _eu = new THREE.Euler();

function makeBuilding(x, z, angle, { w, d, h = 7, wallHex, roofHex }) {
  const floorY = terrainY(x, z) + 0.25;
  const frame = new THREE.Object3D();
  frame.position.set(x, floorY, z);
  frame.rotation.y = angle;
  frame.updateMatrixWorld(true);
  const solid = [];
  const cameraOnly = [];
  const walls = wallMat(wallHex), roofM = wallMat(roofHex), trim = mats.darkWood;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const toWorldX = (lx, lz) => x + lx * cos + lz * sin;
  const toWorldZ = (lx, lz) => z - lx * sin + lz * cos;

  const put = (material, geometry, collide, camOnly = false) => {
    if (geometry.index) {
      const plain = geometry.toNonIndexed();
      geometry.dispose();
      geometry = plain;
    }
    if (!geometry.attributes.uv) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(geometry.attributes.position.count * 2), 2));
    geometry.applyMatrix4(frame.matrixWorld);
    tagGeometry(geometry);
    if (!buildingParts.has(material)) buildingParts.set(material, []);
    buildingParts.get(material).push(geometry);
    if (collide) solid.push(geometry);
    else if (camOnly) cameraOnly.push(geometry);
  };
  const block = (lx, lz, hx, hz, y0, y1, extra = 0) => addBoxCollider(toWorldX(lx, lz), toWorldZ(lx, lz), angle + extra, hx, hz, floorY + y0, floorY + y1);
  /** Axis-aligned (in building space) box. */
  const box = (material, sx, sy, sz, px, py, pz, { collide = true, solidBlock = false, rot = null } = {}) => {
    const g = new THREE.BoxGeometry(sx, sy, sz);
    if (rot) g.applyMatrix4(_m4.makeRotationFromEuler(_eu.set(rot[0], rot[1], rot[2], 'YXZ')));
    g.translate(px, py, pz);
    put(material, g, collide);
    if (solidBlock) block(px, pz, sx / 2, sz / 2, py - sy / 2, py + sy / 2, rot ? rot[1] : 0);
  };
  const cyl = (material, r, len, px, py, pz) => {
    const g = new THREE.CylinderGeometry(r, r, len, 8);
    g.translate(px, py, pz);
    put(material, g, false);
  };

  /** Wall along building-x (axis 'x', at z = pos) or building-z (axis 'z', at x = pos), with rectangular openings. */
  const wall = (axis, pos, len, openings, material = walls, wallH = h) => {
    const cuts = [-len / 2, len / 2];
    for (const o of openings) cuts.push(o.c - o.w / 2, o.c + o.w / 2);
    cuts.sort((a, b) => a - b);
    for (let i = 0; i < cuts.length - 1; i++) {
      const a = cuts[i], b = cuts[i + 1];
      if (b - a < 0.02) continue;
      const mid = (a + b) / 2;
      const opening = openings.find((o) => mid > o.c - o.w / 2 && mid < o.c + o.w / 2);
      const spans = opening ? [[0, opening.b], [opening.t, wallH]] : [[0, wallH]];
      for (const [v0, v1] of spans) {
        if (v1 - v0 < 0.02) continue;
        const blocks = v0 < 2.6;
        if (axis === 'x') box(material, b - a, v1 - v0, WALL_T, mid, (v0 + v1) / 2, pos, { solidBlock: blocks });
        else box(material, WALL_T, v1 - v0, b - a, pos, (v0 + v1) / 2, mid, { solidBlock: blocks });
      }
    }
  };
  /** Frame, glass and sill for a window opening in an exterior wall. */
  const windowDeco = (axis, pos, o, outward) => {
    const fw = 0.24, depth = WALL_T + 0.22, cy = (o.b + o.t) / 2, hgt = o.t - o.b;
    const along = (u, v, su, sv, sd, m = trim, off = 0) => {
      if (axis === 'x') box(m, su, sv, sd, u, v, pos + off);
      else box(m, sd, sv, su, pos + off, v, u);
    };
    along(o.c - o.w / 2 - fw / 2, cy, fw, hgt + fw * 2, depth);
    along(o.c + o.w / 2 + fw / 2, cy, fw, hgt + fw * 2, depth);
    along(o.c, o.t + fw / 2, o.w, fw, depth);
    along(o.c, o.b - fw / 2, o.w + 0.5, fw, depth + 0.35, trim, outward * 0.15);
    along(o.c, cy, 0.14, hgt, 0.18);
    along(o.c, cy, o.w, 0.14, 0.18);
    if (axis === 'x') { const g = new THREE.BoxGeometry(o.w, hgt, 0.06); g.translate(o.c, cy, pos); put(mats.glass, g, false, true); }
    else { const g = new THREE.BoxGeometry(0.06, hgt, o.w); g.translate(pos, cy, o.c); put(mats.glass, g, false, true); }
  };

  const big = w >= 19;
  const partitionX = big ? w * 0.14 : null;
  const win = (c, ww = 2.6) => ({ c, w: ww, b: 2.1, t: 4.7 });
  const frontWindows = [win(-(w / 2 - w * 0.2)), win(w / 2 - w * 0.2)].filter((o) => Math.abs(o.c) - o.w / 2 > DOOR_W / 2 + 0.9);
  const backWindows = big ? [win(-w * 0.08), win(w * 0.25)] : [win(w * 0.05)];
  const sideWindows = d >= 15 ? [win(-d * 0.2), win(d * 0.2)] : [win(0)];

  // floor, foundation & porch
  box(mats.floorboards, w, 0.3, d, 0, -0.15, 0);
  box(mats.stone, w + 1.0, 1.7, d + 1.0, 0, -1.0, 0);
  box(mats.stone, DOOR_W + 3.4, 0.3, 2.8, 0, -0.15, d / 2 + WALL_T / 2 + 1.4);
  box(mats.stone, DOOR_W + 2.4, 0.3, 1.2, 0, -0.45, d / 2 + WALL_T / 2 + 3.3);
  for (let i = 1; i < 9; i++) box(mats.interiorWood, w - 0.6, 0.02, 0.06, 0, 0.005, -d / 2 + (d / 9) * i, { collide: false });

  // exterior walls (each side breaks on its own, with its windows; the front one with the door); the roof stands
  // while one of them does
  const outerWalls = [];
  outerWalls.push(inPiece(newPiece('WALL'), () => {
    wall('x', d / 2, w + WALL_T, [{ c: 0, w: DOOR_W, b: 0, t: DOOR_H }, ...frontWindows]);
    frontWindows.forEach((o) => windowDeco('x', d / 2, o, 1));
    // door frame + open door leaf resting against the inside wall
    box(trim, 0.32, DOOR_H + 0.3, WALL_T + 0.24, -DOOR_W / 2 - 0.16, (DOOR_H + 0.3) / 2, d / 2);
    box(trim, 0.32, DOOR_H + 0.3, WALL_T + 0.24, DOOR_W / 2 + 0.16, (DOOR_H + 0.3) / 2, d / 2);
    box(trim, DOOR_W + 0.64, 0.32, WALL_T + 0.24, 0, DOOR_H + 0.16, d / 2);
    box(mats.wood, DOOR_W - 0.2, DOOR_H - 0.15, 0.16, -DOOR_W + 0.05, DOOR_H / 2, d / 2 - WALL_T / 2 - 0.3, { rot: [0, -0.18, 0] });
    box(trim, w + 0.9, 0.35, 0.2, 0, h - 0.1, d / 2 + WALL_T / 2 + 0.05, { collide: false });
  }));
  outerWalls.push(inPiece(newPiece('WALL'), () => {
    wall('x', -d / 2, w + WALL_T, backWindows);
    backWindows.forEach((o) => windowDeco('x', -d / 2, o, -1));
    box(trim, w + 0.9, 0.35, 0.2, 0, h - 0.1, -d / 2 - WALL_T / 2 - 0.05, { collide: false });
  }));
  for (const sx of [-1, 1]) {
    outerWalls.push(inPiece(newPiece('WALL'), () => {
      wall('z', sx * w / 2, d - WALL_T, sideWindows);
      sideWindows.forEach((o) => windowDeco('z', sx * w / 2, o, sx));
    }));
  }
  // interior partition with a doorway
  if (big) inPiece(newPiece('WALL'), () => wall('z', partitionX, d - WALL_T, [{ c: d * 0.2, w: 3.2, b: 0, t: DOOR_H }], walls));

  // corner posts (these stay)
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(trim, 0.75, h + 0.2, 0.75, sx * w / 2, (h + 0.2) / 2, sz * d / 2);

  // ceiling and gable roof (always visible, also from inside): one piece, with the chimney and the lamps
  const roofPiece = newPiece('ROOF');
  pieceNow = roofPiece;
  box(mats.ceiling, w + WALL_T, 0.35, d + WALL_T, 0, h + 0.175, 0);
  for (let i = -2; i <= 2; i++) box(trim, w - 0.4, 0.4, 0.4, 0, h - 0.2, i * d / 5.5, { collide: false });
  const rise = d * 0.3, run = d / 2 + ROOF_OV, slope = Math.atan2(rise, d / 2);
  const slabLen = run / Math.cos(slope), roofBase = h + 0.35;
  for (const side of [-1, 1]) {
    box(roofM, w + ROOF_OV * 2, 0.42, slabLen, 0, roofBase + rise - (run / 2) * Math.tan(slope) + 0.2, side * run / 2, { rot: [side * slope, 0, 0] });
  }
  const gable = new THREE.Shape([new THREE.Vector2(-d / 2 - WALL_T / 2, 0), new THREE.Vector2(d / 2 + WALL_T / 2, 0), new THREE.Vector2(0, rise)]);
  for (const side of [-1, 1]) {
    const g = new THREE.ExtrudeGeometry(gable, { depth: WALL_T, bevelEnabled: false });
    g.translate(0, 0, -WALL_T / 2);
    g.rotateY(Math.PI / 2);
    g.translate(side * w / 2, roofBase, 0);
    put(walls, g, true);
  }
  box(trim, w + ROOF_OV * 2 + 0.3, 0.4, 0.6, 0, roofBase + rise + 0.45, 0);
  box(mats.stone, 1.6, rise + 3.4, 1.6, -w * 0.28, roofBase + rise / 2 + 0.6, -d / 2 + 1.1);
  box(mats.soot, 1.0, 0.12, 1.0, -w * 0.28, roofBase + rise + 2.32, -d / 2 + 1.1, { collide: false });
  pieceNow = null;

  // ---- interior ----
  const livingMaxX = big ? partitionX - WALL_T / 2 : w / 2;
  const livingCx = (-w / 2 + livingMaxX) / 2;
  // rug
  box(mats.rug, 6.4, 0.04, 4.6, livingCx, 0.02, 0.6, { collide: false });
  box(mats.rugTrim, 6.8, 0.03, 5.0, livingCx, 0.01, 0.6, { collide: false });
  // table + chairs (every bit of furniture breaks on its own)
  const tx = livingCx, tz = 0.6;
  inPiece(newPiece('FURNITURE'), () => {
    box(mats.interiorWood, 3.6, 0.24, 2.2, tx, 1.62, tz, { solidBlock: false });
    block(tx, tz, 1.8, 1.1, 0, 1.75);
    for (const lx of [-1.55, 1.55]) for (const lz of [-0.85, 0.85]) box(mats.interiorWood, 0.24, 1.5, 0.24, tx + lx, 0.75, tz + lz);
  });
  for (const side of [-1, 1]) {
    inPiece(newPiece('FURNITURE', 50), () => {
      const cz = tz + side * 1.75;
      box(mats.interiorWood, 1.2, 0.18, 1.1, tx, 1.0, cz);
      box(mats.interiorWood, 1.2, 1.5, 0.18, tx, 1.75, cz + side * 0.5);
      for (const lx of [-0.5, 0.5]) for (const lz of [-0.45, 0.45]) box(mats.interiorWood, 0.14, 0.95, 0.14, tx + lx, 0.47, cz + lz);
    });
  }
  // fireplace on the back wall (under the chimney)
  inPiece(newPiece('FURNITURE', 150), () => {
    box(mats.stone, 3.4, 3.6, 1.3, -w * 0.28, 1.8, -d / 2 + WALL_T / 2 + 0.65, { solidBlock: true });
    box(mats.soot, 1.9, 1.6, 0.2, -w * 0.28, 1.0, -d / 2 + WALL_T / 2 + 1.25, { collide: false });
    box(trim, 4.0, 0.3, 1.6, -w * 0.28, 3.65, -d / 2 + WALL_T / 2 + 0.8);
  });
  // couch along the side wall
  const couchX = -w / 2 + WALL_T / 2 + 0.9;
  inPiece(newPiece('FURNITURE'), () => {
    box(mats.cushion, 1.6, 1.0, 4.6, couchX, 0.5, d * 0.12, { solidBlock: true });
    box(mats.cushion, 0.45, 1.5, 4.6, couchX - 0.6, 1.25, d * 0.12);
    for (const side of [-1, 1]) box(mats.cushion, 1.6, 1.4, 0.4, couchX, 0.7, d * 0.12 + side * 2.3);
  });
  // bedroom area: bed, wardrobe
  const bedX = w / 2 - WALL_T / 2 - 1.7, bedZ = -d / 2 + WALL_T / 2 + 2.6;
  inPiece(newPiece('FURNITURE'), () => {
    box(mats.interiorWood, 3.2, 0.9, 4.8, bedX, 0.45, bedZ, { solidBlock: true });
    box(mats.linen, 3.0, 0.4, 4.5, bedX, 1.1, bedZ + 0.1);
    box(mats.pillow, 2.4, 0.35, 0.9, bedX, 1.45, bedZ - 1.7);
    box(mats.interiorWood, 3.2, 2.4, 0.25, bedX, 1.2, -d / 2 + WALL_T / 2 + 0.15);
  });
  const wardrobeZ = d / 2 - WALL_T / 2 - 1.6;
  inPiece(newPiece('FURNITURE'), () => {
    box(mats.interiorWood, 1.3, 4.6, 2.8, w / 2 - WALL_T / 2 - 0.65, 2.3, wardrobeZ, { solidBlock: true });
    box(trim, 0.08, 4.0, 0.08, w / 2 - WALL_T / 2 - 1.32, 2.3, wardrobeZ, { collide: false });
  });
  // hanging lamps (they go with the roof)
  pieceNow = roofPiece;
  for (const [lx, lz] of big ? [[livingCx, 0.6], [(partitionX + w / 2) / 2, -d * 0.1]] : [[livingCx, 0.6]]) {
    cyl(trim, 0.05, 1.6, lx, h - 0.8, lz);
    const bulb = new THREE.SphereGeometry(0.42, 10, 8);
    bulb.translate(lx, h - 1.75, lz);
    put(mats.lamp, bulb, false);
    const cone = new THREE.ConeGeometry(0.9, 0.6, 10, 1, true);
    cone.translate(lx, h - 1.45, lz);
    put(trim, cone, false);
  }
  pieceNow = null;

  // collision mesh for bullets and the camera (not rendered)
  const collisionGeometry = mergeGeometries(solid);
  const collisionMesh = new THREE.Mesh(collisionGeometry, new THREE.MeshBasicMaterial());
  collisionMesh.updateMatrixWorld(true);
  collisionGeometry.computeBoundingSphere();
  bindPieces(solid, collisionMesh);
  occluders.push(collisionMesh);
  const cameraMesh = new THREE.Mesh(mergeGeometries([...solid, ...cameraOnly]), collisionMesh.material);
  bindPieces([...solid, ...cameraOnly], cameraMesh);
  cameraMesh.geometry.computeBoundingSphere();
  cameraMesh.updateMatrixWorld(true);
  houseOccluders.push(cameraMesh);

  const lamp = frame.localToWorld(new THREE.Vector3(livingCx, h - 1.75, 0.6));
  const house = {
    group: frame, width: w, depth: d, w, d, h, x, z, roofHex, floorY, cos, sin, angle, rise, run, partitionX, roofPiece,
    reach2: (Math.hypot(w, d) / 2 + ROOF_OV + 4) ** 2, porchHalf: (DOOR_W + 3.4) / 2, lamp,
    chestSpot: frame.localToWorld(new THREE.Vector3(w / 2 - WALL_T / 2 - 1.8, 0, big ? d / 2 - 4.9 : 0.6)),
    support: { walls: outerWalls },
  };
  for (const p of [...outerWalls, roofPiece]) p.house = house;
  houses.push(house);
  registerHouse(house);
  return house;
}

/* =====================================================================
   Buildings with several storeys: townhouses, shops, offices, warehouses, towers
   ===================================================================== */
const STOREY = 6, STAIR_RUN = 9, STAIR_BAND = 3.1, STAIR_STEPS = 15, BULKHEAD_H = 5.4;
/**
 * Same interface as makeBuilding's houses (door in the middle of the front, +z), plus `storeys`: the stairs go
 * back and forth along the back wall in two lanes, one flight per storey (and up to the roof when it's flat),
 * every floor has windows, a lamp and a bit of furniture.
 */
function makeBlock(x, z, angle, { w, d, floors = 2, roof = 'flat', wallHex, roofHex, style = 'house' }) {
  w = Math.max(w, 14);
  d = Math.max(d, 12);
  const F = floors, H = F * STOREY;
  const access = roof === 'flat';
  const flights = access ? F : F - 1;
  const floorY = terrainY(x, z) + 0.25;
  const frame = new THREE.Object3D();
  frame.position.set(x, floorY, z);
  frame.rotation.y = angle;
  frame.updateMatrixWorld(true);
  const solid = [];
  const cameraOnly = [];
  const walls = wallMat(wallHex), roofM = wallMat(roofHex);
  const modern = style === 'office' || style === 'tower' || style === 'shop' || style === 'works';
  const trim = modern ? stdMat('#3d434a', 0.6, 0.3) : mats.darkWood;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const toWorldX = (lx, lz) => x + lx * cos + lz * sin;
  const toWorldZ = (lx, lz) => z - lx * sin + lz * cos;
  const put = (material, geometry, collide, camOnly = false) => {
    if (geometry.index) {
      const plain = geometry.toNonIndexed();
      geometry.dispose();
      geometry = plain;
    }
    if (!geometry.attributes.uv) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(geometry.attributes.position.count * 2), 2));
    geometry.applyMatrix4(frame.matrixWorld);
    tagGeometry(geometry);
    if (!buildingParts.has(material)) buildingParts.set(material, []);
    buildingParts.get(material).push(geometry);
    if (collide) solid.push(geometry);
    else if (camOnly) cameraOnly.push(geometry);
  };
  const block = (lx, lz, hx, hz, y0, y1) => addBoxCollider(toWorldX(lx, lz), toWorldZ(lx, lz), angle, hx, hz, floorY + y0, floorY + y1);
  const box = (material, sx, sy, sz, px, py, pz, { collide = true, solidBlock = false, rot = null } = {}) => {
    const g = new THREE.BoxGeometry(sx, sy, sz);
    if (rot) g.applyMatrix4(_m4.makeRotationFromEuler(_eu.set(rot[0], rot[1], rot[2], 'YXZ')));
    g.translate(px, py, pz);
    put(material, g, collide);
    if (solidBlock) block(px, pz, sx / 2, sz / 2, py - sy / 2, py + sy / 2);
  };
  /** One storey of wall (from y0, wallH tall) with openings given in absolute heights. */
  const wall = (axis, pos, len, openings, y0, wallH, material = walls) => {
    const cuts = [-len / 2, len / 2];
    for (const o of openings) cuts.push(o.c - o.w / 2, o.c + o.w / 2);
    cuts.sort((a, b) => a - b);
    for (let i = 0; i < cuts.length - 1; i++) {
      const a = cuts[i], b = cuts[i + 1];
      if (b - a < 0.02) continue;
      const mid = (a + b) / 2;
      const o = openings.find((op) => mid > op.c - op.w / 2 && mid < op.c + op.w / 2);
      const spans = o ? [[y0, o.b], [o.t, y0 + wallH]] : [[y0, y0 + wallH]];
      for (const [v0, v1] of spans) {
        if (v1 - v0 < 0.02) continue;
        const blocks = v0 - y0 < 2.6;
        if (axis === 'x') box(material, b - a, v1 - v0, WALL_T, mid, (v0 + v1) / 2, pos, { solidBlock: blocks });
        else box(material, WALL_T, v1 - v0, b - a, pos, (v0 + v1) / 2, mid, { solidBlock: blocks });
      }
      // windows are glass: nobody walks or jumps through them (bullets still do)
      if (o && o.b > y0 + 0.01) {
        if (axis === 'x') block(mid, pos, (b - a) / 2, WALL_T / 2, y0, o.t);
        else block(pos, mid, WALL_T / 2, (b - a) / 2, y0, o.t);
      }
    }
  };
  const windowDeco = (axis, pos, o, outward) => {
    const fw = 0.22, depth = WALL_T + 0.2, cy = (o.b + o.t) / 2, hgt = o.t - o.b;
    const along = (u, v, su, sv, sd, m = trim, off = 0) => {
      if (axis === 'x') box(m, su, sv, sd, u, v, pos + off, { collide: false });
      else box(m, sd, sv, su, pos + off, v, u, { collide: false });
    };
    along(o.c - o.w / 2 - fw / 2, cy, fw, hgt + fw * 2, depth);
    along(o.c + o.w / 2 + fw / 2, cy, fw, hgt + fw * 2, depth);
    along(o.c, o.t + fw / 2, o.w, fw, depth);
    along(o.c, o.b - fw / 2, o.w + 0.4, fw, depth + 0.3, trim, outward * 0.12);
    if (!modern) along(o.c, cy, 0.12, hgt, 0.16);
    if (axis === 'x') { const g = new THREE.BoxGeometry(o.w, hgt, 0.06); g.translate(o.c, cy, pos); put(mats.glass, g, false, true); }
    else { const g = new THREE.BoxGeometry(0.06, hgt, o.w); g.translate(pos, cy, o.c); put(mats.glass, g, false, true); }
  };
  const big = modern;
  const winRow = (len, y0) => {
    const ww = big ? 3.2 : 2.4, b = y0 + (big ? 1.5 : 2.1), t = y0 + (big ? 4.9 : 4.6);
    const n = Math.max(1, Math.floor((len - 1.5) / (big ? 4.4 : 5.4)));
    const out = [];
    for (let i = 0; i < n; i++) out.push({ c: -len / 2 + (len / n) * (i + 0.5), w: ww, b, t });
    return out;
  };

  // stairs: lane A against the back wall, lane B in front of it; even flights climb along +x in A, odd ones along -x in B
  const zA = -d / 2 + WALL_T / 2 + STAIR_BAND / 2, zB = zA + STAIR_BAND;
  const sx0 = -STAIR_RUN / 2, sx1 = STAIR_RUN / 2;
  const holeOf = (j) => { const bz = j % 2 ? zB : zA; return { x0: sx0, x1: sx1, z0: bz - STAIR_BAND / 2, z1: bz + STAIR_BAND / 2 }; };
  // the room in front of the stairs; furniture and chests keep a walkway clear along the stairs
  const roomZ0 = zB + STAIR_BAND / 2 + 0.6, roomZ1 = d / 2 - WALL_T / 2 - 0.5, roomZ = (roomZ0 + 1.5 + roomZ1) / 2;

  // ground floor, foundation & porch (like the houses)
  box(mats.floorboards, w, 0.3, d, 0, -0.15, 0);
  box(mats.stone, w + 1.0, 1.7, d + 1.0, 0, -1.0, 0);
  box(mats.stone, DOOR_W + 3.4, 0.3, 2.8, 0, -0.15, d / 2 + WALL_T / 2 + 1.4);
  box(mats.stone, DOOR_W + 2.4, 0.3, 1.2, 0, -0.45, d / 2 + WALL_T / 2 + 3.3);

  // walls, storey by storey
  const wallPieces = [], furniture = [];
  for (let s = 0; s < F; s++) {
    const y0 = s * STOREY;
    let front = winRow(w, y0);
    if (s === 0) {
      front = style === 'shop'
        ? [-1, 1].map((k) => ({ c: k * (DOOR_W / 2 + 3.3), w: 4.6, b: 1.0, t: 4.6 })).filter((o) => Math.abs(o.c) + o.w / 2 < w / 2 - 0.9)
        : front.filter((o) => Math.abs(o.c) - o.w / 2 > DOOR_W / 2 + 0.7);
      front.push({ c: 0, w: DOOR_W, b: 0, t: DOOR_H });
    }
    const back = winRow(w, y0), side = winRow(d, y0);
    // every side of every storey is a wall of its own (with its windows and the trim band at its foot)
    const four = [];
    wallPieces.push(four);
    four.push(inPiece(newPiece('WALL'), () => {
      wall('x', d / 2, w + WALL_T, front, y0, STOREY);
      front.forEach((o) => { if (o.b > y0 + 0.01) windowDeco('x', d / 2, o, 1); });
      if (s > 0) box(trim, w + 0.9, 0.4, 0.25, 0, y0, d / 2 + WALL_T / 2 + 0.1, { collide: false });
      if (s === 0) {
        // door frame
        box(trim, 0.32, DOOR_H + 0.3, WALL_T + 0.24, -DOOR_W / 2 - 0.16, (DOOR_H + 0.3) / 2, d / 2);
        box(trim, 0.32, DOOR_H + 0.3, WALL_T + 0.24, DOOR_W / 2 + 0.16, (DOOR_H + 0.3) / 2, d / 2);
        box(trim, DOOR_W + 0.64, 0.32, WALL_T + 0.24, 0, DOOR_H + 0.16, d / 2);
        if (style === 'shop') box(wallMat(roofHex), w * 0.7, 1.3, 0.3, 0, DOOR_H + 0.95, d / 2 + WALL_T / 2 + 0.2, { collide: false }); // sign board
        if (style === 'shop' || style === 'works') box(trim, DOOR_W + 3, 0.25, 2.2, 0, DOOR_H + 0.4, d / 2 + WALL_T / 2 + 1.1, { collide: false }); // canopy
      }
    }));
    four.push(inPiece(newPiece('WALL'), () => {
      wall('x', -d / 2, w + WALL_T, back, y0, STOREY);
      back.forEach((o) => windowDeco('x', -d / 2, o, -1));
      if (s > 0) box(trim, w + 0.9, 0.4, 0.25, 0, y0, -d / 2 - WALL_T / 2 - 0.1, { collide: false });
    }));
    for (const sx of [-1, 1]) {
      four.push(inPiece(newPiece('WALL'), () => {
        wall('z', sx * w / 2, d - WALL_T, side, y0, STOREY);
        side.forEach((o) => windowDeco('z', sx * w / 2, o, sx));
        if (s > 0) box(trim, 0.25, 0.4, d + 0.9, sx * (w / 2 + WALL_T / 2 + 0.1), y0, 0, { collide: false });
      }));
    }
  }
  // corner posts
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(trim, 0.7, H + 0.2, 0.7, sx * w / 2, (H + 0.2) / 2, sz * d / 2);

  // floors between storeys, with the opening where the stairs come up
  const slab = (material, top, thick, hole, over = 0) => {
    // (floors stop inside the walls, so their edges don't flicker against the wall faces; the roof overhangs)
    const e = over > 0 ? WALL_T / 2 + over : -0.05;
    const X0 = -w / 2 - e, X1 = w / 2 + e, Z0 = -d / 2 - e, Z1 = d / 2 + e;
    const cy = top - thick / 2;
    const rect = (a0, a1, b0, b1) => { if (a1 - a0 > 0.02 && b1 - b0 > 0.02) box(material, a1 - a0, thick, b1 - b0, (a0 + a1) / 2, cy, (b0 + b1) / 2); };
    if (!hole) { rect(X0, X1, Z0, Z1); return; }
    rect(X0, hole.x0, Z0, Z1);
    rect(hole.x1, X1, Z0, Z1);
    rect(hole.x0, hole.x1, Z0, hole.z0);
    rect(hole.x0, hole.x1, hole.z1, Z1);
  };
  /** Railing along a floor opening (also keeps people from walking into it). */
  const rail = (ax, az, bx, bz, top) => {
    const len = Math.hypot(bx - ax, bz - az), cx = (ax + bx) / 2, cz = (az + bz) / 2, alongX = Math.abs(bx - ax) > Math.abs(bz - az);
    box(trim, alongX ? len : 0.14, 0.14, alongX ? 0.14 : len, cx, top + 1.2, cz, { collide: false });
    const n = Math.max(2, Math.round(len / 1.5));
    for (let i = 0; i <= n; i++) box(trim, 0.12, 1.2, 0.12, ax + ((bx - ax) * i) / n, top + 0.6, az + ((bz - az) * i) / n, { collide: false });
    block(cx, cz, alongX ? len / 2 : 0.1, alongX ? 0.1 : len / 2, top - 0.3, top + 1.25);
  };
  // every floor breaks on its own (with its railings); the top one is the roof (a flat one comes with what's on
  // it, a gable roof with the ceiling under it)
  const slabPieces = [null], flightPieces = [];
  let roofPiece = null, bulkPiece = null;
  for (let k = 1; k <= F; k++) {
    const j = k - 1, hole = j < flights ? holeOf(j) : null, top = k * STOREY;
    const piece = newPiece(k === F ? 'ROOF' : 'FLOOR');
    slabPieces.push(piece);
    if (k === F) roofPiece = piece;
    pieceNow = piece;
    if (k === F && !access) {
      box(mats.ceiling, w + WALL_T, 0.35, d + WALL_T, 0, H + 0.175, 0); // ceiling under the gable roof
      pieceNow = null;
      continue;
    }
    if (k === F) slab(roofM, top, 0.6, hole, 0.3);
    else slab(mats.floorboards, top, 0.45, hole);
    pieceNow = null;
    if (!hole) continue;
    if (k === F) {
      // stair housing on the roof, open on the side the stairs come out
      bulkPiece = pieceNow = newPiece('WALL', 250);
      const closedX = j % 2 ? hole.x1 : hole.x0, openX = j % 2 ? hole.x0 : hole.x1;
      const len = hole.x1 - hole.x0 + WALL_T, cx = (hole.x0 + hole.x1) / 2, cz = (hole.z0 + hole.z1) / 2, wz = hole.z1 - hole.z0;
      for (const ez of [hole.z0, hole.z1]) {
        box(walls, len, BULKHEAD_H, WALL_T, cx, top + BULKHEAD_H / 2, ez);
        block(cx, ez, len / 2, WALL_T / 2, top - 0.3, top + BULKHEAD_H);
      }
      box(walls, WALL_T, BULKHEAD_H, wz + WALL_T, closedX, top + BULKHEAD_H / 2, cz);
      block(closedX, cz, WALL_T / 2, wz / 2, top - 0.3, top + BULKHEAD_H);
      box(roofM, len + 0.7, 0.4, wz + 0.9, cx, top + BULKHEAD_H + 0.2, cz);
      for (const ez of [hole.z0, hole.z1]) box(trim, 0.34, BULKHEAD_H, 0.34, openX, top + BULKHEAD_H / 2, ez, { collide: false });
      pieceNow = null;
      continue;
    }
    pieceNow = piece;
    rail(hole.x0, hole.z1, hole.x1, hole.z1, top);
    if (j % 2) rail(hole.x0, hole.z0, hole.x1, hole.z0, top);
    const startX = j % 2 ? hole.x1 : hole.x0;
    rail(startX, hole.z0, startX, hole.z1, top);
    pieceNow = null;
  }
  // the steps
  const rise = STOREY / STAIR_STEPS, tread = STAIR_RUN / STAIR_STEPS;
  const stepMat = modern ? stdMat('#8d8f92', 0.85) : mats.interiorWood;
  for (let j = 0; j < flights; j++) {
    const bz = j % 2 ? zB : zA, dir = j % 2 ? -1 : 1, startX = dir > 0 ? sx0 : sx1;
    flightPieces.push(pieceNow = newPiece('STAIRS'));
    for (let i = 0; i < STAIR_STEPS; i++) {
      const top = j * STOREY + (i + 1) * rise, hgt = Math.min((i + 1) * rise, 1.1);
      box(stepMat, tread + 0.03, hgt, STAIR_BAND - 0.2, startX + dir * (i + 0.5) * tread, top - hgt / 2, bz, { collide: false });
    }
    // nobody gets in under the flight. From the sides: invisible walls along the lane, as high as the steps
    // (whoever gets over them is on the stairs); the people on the stairs are inside the lane and never touch them.
    // From the landing at the top end: a block that only reaches 2.35 m up, so it stops people on this floor
    // (walking or jumping) but not the ones on that part of the stairs, who are always higher.
    const sides = j % 2 ? [zB - STAIR_BAND / 2, zB + STAIR_BAND / 2] : [zA + STAIR_BAND / 2]; // (lane A: the back wall)
    for (const sz of sides) {
      for (let k = 0; k < 6; k++) {
        const f0 = 0.1 + (0.9 * k) / 6, f1 = 0.1 + (0.9 * (k + 1)) / 6;
        const a = startX + dir * f0 * STAIR_RUN, b = startX + dir * f1 * STAIR_RUN;
        block((a + b) / 2, sz, Math.abs(b - a) / 2, 0.1, j * STOREY - 0.3, j * STOREY + 0.2 + f1 * STOREY);
      }
    }
    const a = startX + dir * 0.5 * STAIR_RUN, b = startX + dir * STAIR_RUN;
    block((a + b) / 2, bz, Math.abs(b - a) / 2, STAIR_BAND / 2 - 0.05, j * STOREY - 0.3, j * STOREY + 2.35);
    pieceNow = null;
  }

  // roof
  let rise2 = 0, run2 = 0;
  pieceNow = roofPiece;
  if (access) {
    // parapet (low enough to step over) and a few rooftop things
    const py = H + 0.5;
    box(walls, w + WALL_T + 0.6, 1.0, 0.35, 0, py, d / 2 + WALL_T / 2 + 0.12, { collide: false });
    box(walls, w + WALL_T + 0.6, 1.0, 0.35, 0, py, -d / 2 - WALL_T / 2 - 0.12, { collide: false });
    box(walls, 0.35, 1.0, d + WALL_T + 0.6, -w / 2 - WALL_T / 2 - 0.12, py, 0, { collide: false });
    box(walls, 0.35, 1.0, d + WALL_T + 0.6, w / 2 + WALL_T / 2 + 0.12, py, 0, { collide: false });
    const metal = stdMat('#8c949a', 0.5, 0.4);
    box(metal, 2.4, 1.5, 1.8, w / 2 - 2.6, H + 0.75, d / 2 - 2.4, { solidBlock: true });
    if (style === 'tower' || F >= 5) {
      box(metal, 0.3, 9, 0.3, -w / 2 + 2, H + 4.5, d / 2 - 2, { collide: false });
      const tip = new THREE.SphereGeometry(0.35, 8, 6);
      tip.translate(-w / 2 + 2, H + 9.1, d / 2 - 2);
      put(glowMat('#ff6a5a', '#ff2a1a', 1.6), tip, false);
    }
  } else {
    // gable roof, like the houses'
    rise2 = d * 0.3;
    run2 = d / 2 + ROOF_OV;
    const slope = Math.atan2(rise2, d / 2), slabLen = run2 / Math.cos(slope), roofBase = H + 0.35;
    for (const side of [-1, 1]) box(roofM, w + ROOF_OV * 2, 0.42, slabLen, 0, roofBase + rise2 - (run2 / 2) * Math.tan(slope) + 0.2, side * run2 / 2, { rot: [side * slope, 0, 0] });
    const gable = new THREE.Shape([new THREE.Vector2(-d / 2 - WALL_T / 2, 0), new THREE.Vector2(d / 2 + WALL_T / 2, 0), new THREE.Vector2(0, rise2)]);
    for (const side of [-1, 1]) {
      const g = new THREE.ExtrudeGeometry(gable, { depth: WALL_T, bevelEnabled: false });
      g.translate(0, 0, -WALL_T / 2);
      g.rotateY(Math.PI / 2);
      g.translate(side * w / 2, roofBase, 0);
      put(walls, g, true);
    }
    box(trim, w + ROOF_OV * 2 + 0.3, 0.4, 0.6, 0, roofBase + rise2 + 0.45, 0);
    box(mats.stone, 1.5, rise2 + 3, 1.5, w * 0.3, roofBase + rise2 / 2 + 0.6, -d / 4, { collide: false });
  }
  pieceNow = null;

  // furniture: a little on every floor, kept off the door path, the stairs and the chest corner
  const wood = mats.interiorWood, side = -w / 2 + WALL_T / 2;
  const furnish = (s) => {
    const y0 = s * STOREY, kind = s === 0 ? style : ['bed', 'lounge', 'crates'][(s + Math.round(x)) % 3];
    const depth = Math.max(1.4, roomZ1 - roomZ0 - 1.7);
    const item = (fn, hp) => (furniture[s] ||= []).push(inPiece(newPiece('FURNITURE', hp), fn));
    if (kind === 'shop') {
      item(() => box(wood, 1.4, 1.6, depth, side + 1.2, y0 + 0.8, roomZ, { solidBlock: true }));
      item(() => box(trim, 0.6, 4.2, depth * 0.9, w / 2 - WALL_T / 2 - 4.2, y0 + 2.1, roomZ, { solidBlock: true }));
    } else if (kind === 'office' || kind === 'tower') {
      for (const dz of [-0.9, 0.9]) {
        if (Math.abs(dz) > depth / 2) continue;
        item(() => {
          box(wood, 3.0, 0.2, 1.4, side + 2.2, y0 + 1.6, roomZ + dz);
          block(side + 2.2, roomZ + dz, 1.5, 0.7, y0, y0 + 1.7);
          box(stdMat('#2c3036', 0.5), 1.2, 0.9, 0.12, side + 2.2, y0 + 2.2, roomZ + dz - 0.35, { collide: false });
        });
      }
    } else if (kind === 'works' || kind === 'crates') {
      const crate = stdMat('#9c7a4c', 0.9);
      item(() => {
        box(crate, 2.2, 2.2, 2.2, side + 1.6, y0 + 1.1, roomZ, { solidBlock: true });
        box(crate, 1.6, 1.6, 1.6, side + 1.7, y0 + 3.0, roomZ + 0.2, { collide: false });
      }, 150);
      if (w > 18) item(() => box(crate, 2.2, 2.2, 2.2, side + 4.2, y0 + 1.1, roomZ - 0.3, { solidBlock: true }));
    } else if (kind === 'bed') {
      item(() => {
        box(wood, 3.0, 0.9, Math.min(4.4, depth), side + 1.8, y0 + 0.45, roomZ, { solidBlock: true });
        box(mats.linen, 2.8, 0.4, Math.min(4.1, depth - 0.2), side + 1.8, y0 + 1.1, roomZ);
      });
    } else {
      // table + couch (houses' ground floor, lounges)
      item(() => {
        box(mats.cushion, 1.5, 1.0, Math.min(4.2, depth), side + 1.0, y0 + 0.5, roomZ, { solidBlock: true });
        box(mats.cushion, 0.45, 1.5, Math.min(4.2, depth), side + 0.45, y0 + 1.25, roomZ);
      });
      item(() => {
        box(wood, 2.4, 0.2, 1.4, side + 3.4, y0 + 1.2, roomZ);
        block(side + 3.4, roomZ, 1.2, 0.7, y0, y0 + 1.3);
      });
    }
    // lamp
    const bulb = new THREE.SphereGeometry(0.4, 10, 8);
    bulb.translate(0, y0 + STOREY - 1.5, roomZ);
    put(mats.lamp, bulb, false);
    box(trim, 0.08, 1.0, 0.08, 0, y0 + STOREY - 0.9, roomZ, { collide: false });
  };
  for (let s = 0; s < F; s++) furnish(s);

  // collision mesh for bullets and the camera (not rendered)
  const collisionGeometry = mergeGeometries(solid);
  const collisionMesh = new THREE.Mesh(collisionGeometry, new THREE.MeshBasicMaterial());
  collisionMesh.updateMatrixWorld(true);
  collisionGeometry.computeBoundingSphere();
  bindPieces(solid, collisionMesh);
  occluders.push(collisionMesh);
  const cameraMesh = new THREE.Mesh(mergeGeometries([...solid, ...cameraOnly]), collisionMesh.material);
  bindPieces([...solid, ...cameraOnly], cameraMesh);
  cameraMesh.geometry.computeBoundingSphere();
  cameraMesh.updateMatrixWorld(true);
  houseOccluders.push(cameraMesh);

  // chests: one on the ground floor (bots loot those), more upstairs and on tall roofs
  const chestX = w / 2 - WALL_T / 2 - 1.8;
  const extraChests = [];
  for (let s = 1; s < F; s++) {
    if (s === F - 1 || random() < 0.35) {
      const p = frame.localToWorld(new THREE.Vector3(chestX, 0, roomZ));
      extraChests.push({ x: p.x, z: p.z, y: floorY + s * STOREY, ry: angle - Math.PI / 2 });
    }
  }
  if (access && F >= 4) {
    const p = frame.localToWorld(new THREE.Vector3(-w / 2 + 3, 0, d / 2 - 3));
    extraChests.push({ x: p.x, z: p.z, y: floorY + H, ry: angle });
  }
  const house = {
    group: frame, width: w, depth: d, w, d, h: H, x, z, roofHex, floorY, cos, sin, angle, rise: rise2, run: run2, partitionX: null,
    reach2: (Math.hypot(w, d) / 2 + ROOF_OV + 4) ** 2, porchHalf: (DOOR_W + 3.4) / 2,
    lamp: frame.localToWorld(new THREE.Vector3(0, STOREY - 1.5, roomZ)),
    chestSpot: frame.localToWorld(new THREE.Vector3(chestX, 0, roomZ)),
    extraChests,
    storeys: { n: F, flights, access, x0: sx0, x1: sx1, zA, zB, band: STAIR_BAND, roomZ, slabPieces, flightPieces, bulkPiece, wallPieces, furniture },
    roofPiece,
  };
  // (what stands on what: see settleHouse)
  for (const p of [...wallPieces.flat(), ...slabPieces.slice(1), ...flightPieces, ...furniture.flat().filter(Boolean), bulkPiece].filter(Boolean)) p.house = house;
  houses.push(house);
  registerHouse(house);
  return house;
}

/** Height of the floor, stairs or roof under (lx, lz) of a multi-storey building, for something at height fromY. */
function blockGround(house, lx, lz, fromY) {
  const S = house.storeys, top = fromY + 0.7, base = house.floorY;
  let best = -Infinity;
  const inLane = (j) => lx >= S.x0 && lx <= S.x1 && Math.abs(lz - (j % 2 ? S.zB : S.zA)) <= S.band / 2;
  const levels = S.access ? S.n : S.n - 1; // the flat roof is walkable too
  for (let k = 0; k <= levels; k++) {
    if (k > 0 && k - 1 < S.flights && inLane(k - 1)) continue; // the opening above the flight below
    if (k > 0 && S.slabPieces[k].broken) continue; // knocked out with a pickaxe
    const y = base + k * STOREY;
    if (y <= top && y > best) best = y;
  }
  for (let j = 0; j < S.flights; j++) {
    if (S.flightPieces[j].broken) continue;
    // (a body brushing the side of the steps counts as on them)
    if (lx < S.x0 || lx > S.x1 || Math.abs(lz - (j % 2 ? S.zB : S.zA)) > S.band / 2 + 0.6) continue;
    const frac = j % 2 ? (S.x1 - lx) / STAIR_RUN : (lx - S.x0) / STAIR_RUN;
    const y = base + j * STOREY + Math.min(STOREY, frac * STOREY + 0.2);
    // (the first steps can be stepped onto from a bit lower: walking into them from the side lifts you up
    // instead of leaving your legs inside them)
    if (y <= top + 0.45 && y > best) best = y;
  }
  if (S.access && inLane(S.flights - 1) && !S.bulkPiece.broken) {
    const y = base + S.n * STOREY + BULKHEAD_H + 0.4; // on top of the stair housing
    if (y <= top && y > best) best = y;
  }
  return best > -Infinity ? best : base;
}

/** The multi-storey building (inside, on its stairs or on its roof) at this point, or null. */
function blockAt(x, z, y) {
  for (const house of housesNear(x, z)) {
    if (!house.storeys) continue;
    const dx = x - house.x, dz = z - house.z;
    if (dx * dx + dz * dz > house.reach2) continue;
    const lx = dx * house.cos - dz * house.sin, lz = dx * house.sin + dz * house.cos;
    if (Math.abs(lx) < house.w / 2 + 0.2 && Math.abs(lz) < house.d / 2 + 0.2 && y > house.floorY - 1 && y < house.floorY + house.h + BULKHEAD_H + 2) return house;
  }
  return null;
}

function finalizeBuildings() {
  for (const [material, geometries] of buildingParts) {
    const merged = mergeGeometries(geometries);
    // geometries that are also part of a collision mesh were merged there already; drop our references
    const mesh = new THREE.Mesh(merged, material);
    bindPieces(geometries, mesh);
    mesh.castShadow = material !== mats.glass && material !== mats.lamp;
    mesh.receiveShadow = material !== mats.glass;
    if (material === mats.glass) mesh.renderOrder = 3;
    scene.add(mesh);
  }
  buildingParts.clear();
}

/** Height of whatever an entity standing at (x, z) rests on: terrain, a house floor or a roof. */
function groundAt(x, z, fromY = Infinity) {
  let y = terrainY(x, z);
  for (const house of housesNear(x, z)) {
    const dx = x - house.x, dz = z - house.z;
    if (dx * dx + dz * dz > house.reach2) continue;
    const lx = dx * house.cos - dz * house.sin, lz = dx * house.sin + dz * house.cos;
    const ax = Math.abs(lx), az = Math.abs(lz);
    const roofBase = house.floorY + house.h + 0.35;
    if (house.rise && !house.roofPiece.broken && fromY >= roofBase - 2 && ax <= house.w / 2 + ROOF_OV && az <= house.run) {
      y = Math.max(y, roofBase + house.rise * (1 - az / (house.d / 2)) + 0.45);
      continue;
    }
    if (ax <= house.w / 2 + 0.5 && az <= house.d / 2 + 0.5) y = Math.max(y, house.storeys ? blockGround(house, lx, lz, fromY) : house.floorY);
    else if (ax <= house.porchHalf && lz > 0 && lz <= house.d / 2 + WALL_T / 2 + 2.8) y = Math.max(y, house.floorY);
    else if (ax <= house.porchHalf - 0.5 && lz > 0 && lz <= house.d / 2 + WALL_T / 2 + 4.1) y = Math.max(y, house.floorY - 0.3);
  }
  if (buildCols.size && !groundNoBuilds && buildsNear(x, z)) y = Math.max(y, buildGround(x, z, fromY));
  return y;
}

/** The house whose interior contains this point (below the ceiling), or null. */
function houseAt(x, z, y) {
  for (const house of housesNear(x, z)) {
    const dx = x - house.x, dz = z - house.z;
    if (dx * dx + dz * dz > house.reach2) continue;
    const lx = dx * house.cos - dz * house.sin, lz = dx * house.sin + dz * house.cos;
    if (Math.abs(lx) < house.w / 2 - 0.2 && Math.abs(lz) < house.d / 2 - 0.2 && y < house.floorY + house.h - 0.5) return house;
  }
  return null;
}

function makeWell(x, z) {
  const y = terrainY(x, z);
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 2.0, 1.5, 14, 1, true), mats.stone);
  ring.material = mats.stone;
  ring.position.set(x, y + 0.75, z);
  const water = new THREE.Mesh(new THREE.CircleGeometry(1.7, 14).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#3d6a72', roughness: 0.2 }));
  water.position.set(x, y + 0.5, z);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(2.8, 1.6, 4), wallMat('#7a4b3b'));
  roof.position.set(x, y + 5.1, z);
  roof.rotation.y = Math.PI / 4;
  scene.add(ring, water, roof);
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.3, 4.4, 0.3), mats.darkWood);
    post.position.set(x + side * 1.8, y + 2.2, z);
    post.castShadow = true;
    scene.add(post);
  }
  ring.castShadow = roof.castShadow = true;
  addCircleCollider(x, z, 2.1, -1e9, y + 1.5);
}

/* =====================================================================
   Landmarks: every location gets its own monument and props
   ===================================================================== */
const animatedProps = [];
const doubleMats = new Map();
const doubleMat = (hex) => {
  if (!doubleMats.has(hex)) doubleMats.set(hex, new THREE.MeshStandardMaterial({ color: hex, roughness: 0.85, side: THREE.DoubleSide }));
  return doubleMats.get(hex);
};
const glowMats = new Map();
const glowMat = (hex, emissive, intensity = 1.2) => {
  const key = `${hex}|${emissive}|${intensity}`;
  if (!glowMats.has(key)) glowMats.set(key, new THREE.MeshStandardMaterial({ color: hex, emissive, emissiveIntensity: intensity, roughness: 0.25, metalness: 0.1, flatShading: true }));
  return glowMats.get(key);
};

/** Builds static props around (cx, cz) in a local frame; geometry is merged with the buildings. */
const drumMaterials = new Map();
function propKit(cx, cz, angle = 0, baseY = terrainY(cx, cz)) {
  const frame = new THREE.Object3D();
  frame.position.set(cx, baseY, cz);
  frame.rotation.y = angle;
  frame.updateMatrixWorld(true);
  const solid = [];
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const wx = (lx, lz) => cx + lx * cos + lz * sin;
  const wz = (lx, lz) => cz - lx * sin + lz * cos;
  const put = (material, geometry, collide) => {
    if (geometry.index) {
      const plain = geometry.toNonIndexed();
      geometry.dispose();
      geometry = plain;
    }
    if (!geometry.attributes.uv) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(geometry.attributes.position.count * 2), 2));
    geometry.applyMatrix4(frame.matrixWorld);
    tagGeometry(geometry);
    if (!buildingParts.has(material)) buildingParts.set(material, []);
    buildingParts.get(material).push(geometry);
    if (collide) solid.push(geometry);
  };
  // something only bullets and the pickaxe meet (not drawn): the simple stand-in of a detailed model
  const solidOnly = (geometry) => {
    if (geometry.index) geometry = geometry.toNonIndexed();
    geometry.applyMatrix4(frame.matrixWorld);
    tagGeometry(geometry);
    solid.push(geometry);
  };
  const rotate = (g, rot) => { if (rot) g.applyMatrix4(_m4.makeRotationFromEuler(_eu.set(rot[0], rot[1], rot[2], 'YXZ'))); };
  return {
    baseY,
    /** An oil drum (built-in model, art/models/oil-drum.glb) standing at (px, pz); shots meet a plain cylinder. */
    drum(px, pz, rotY = 0, size = 2) {
      // (one mesh of drums per area of the island, so the ones out of sight are skipped)
      const area = `${Math.round(wx(px, pz) / 160)},${Math.round(wz(px, pz) / 160)}`;
      if (!drumMaterials.has(area)) drumMaterials.set(area, mats.drum.clone());
      for (const part of builtInModel(OIL_DRUM_MODEL)) put(drumMaterials.get(area), part.geometry.clone().scale(size, size, size).rotateY(rotY).translate(px, 0, pz), false);
      solidOnly(new THREE.CylinderGeometry(0.3 * size, 0.3 * size, 0.85 * size, 8).translate(px, 0.425 * size, pz));
    },
    world: (lx, lz) => [wx(lx, lz), wz(lx, lz)],
    block(px, pz, hx, hz, y0, y1, rotY = 0) { addBoxCollider(wx(px, pz), wz(px, pz), angle + rotY, hx, hz, baseY + y0, baseY + y1); },
    round(px, pz, r, y0 = -1e9, y1 = 1e9) { addCircleCollider(wx(px, pz), wz(px, pz), r, y0 === -1e9 ? -1e9 : baseY + y0, y1 === 1e9 ? 1e9 : baseY + y1); },
    box(material, sx, sy, sz, px, py, pz, o = {}) {
      const g = new THREE.BoxGeometry(sx, sy, sz);
      rotate(g, o.rot);
      g.translate(px, py, pz);
      put(material, g, o.collide !== false);
      if (o.block) this.block(px, pz, sx / 2, sz / 2, py - sy / 2, py + sy / 2, o.rot ? o.rot[1] : 0);
    },
    cyl(material, rTop, rBot, h, px, py, pz, o = {}) {
      const g = new THREE.CylinderGeometry(rTop, rBot, h, o.seg || 12, 1, !!o.open);
      rotate(g, o.rot);
      g.translate(px, py, pz);
      put(material, g, o.collide !== false);
      if (o.block) this.round(px, pz, Math.max(rTop, rBot) + 0.05, py - h / 2, py + h / 2);
    },
    cone(material, r, h, px, py, pz, o = {}) {
      const g = new THREE.ConeGeometry(r, h, o.seg || 8, 1, !!o.open);
      if (o.rotY) g.rotateY(o.rotY);
      g.translate(px, py, pz);
      put(material, g, o.collide !== false);
    },
    geo(material, g, px, py, pz, o = {}) {
      rotate(g, o.rot);
      g.translate(px, py, pz);
      put(material, g, o.collide !== false);
    },
    done() {
      if (!solid.length) return;
      const mesh = new THREE.Mesh(mergeGeometries(solid), new THREE.MeshBasicMaterial());
      mesh.geometry.computeBoundingSphere();
      mesh.updateMatrixWorld(true);
      bindPieces(solid, mesh);
      occluders.push(mesh);
    },
  };
}

/** A prop kit that breaks as one piece (log piles, hay bales, barrels, containers, benches...). */
function breakableKit(label, hp, cx, cz, angle = 0) {
  const prev = pieceNow;
  pieceNow = newPiece('PROP', hp, { label });
  const kit = propKit(cx, cz, angle);
  const done = kit.done;
  kit.done = () => { done(); pieceNow = prev; };
  return kit;
}

/*
 * How each place is laid out. Coordinates are local to the place (rotated by its random offset), the landmark
 * stands at `landmark` (the middle unless said otherwise). Every building: [x, z, facing-x, facing-z, spec] where
 * the facing is the direction its door looks; spec is a house ({ w, d }) or a block ({ w, d, floors, roof, style }).
 */
const single = (w, d) => ({ w, d });
const multi = (w, d, floors, roof = 'flat', style = 'house') => ({ w, d, floors, roof, style });
const VILLAGE_LAYOUTS = {
  // a little downtown: two crossing streets lined with shops, offices, apartments and a tower
  city: () => ({
    roads: [[0, 0, 132, 12], [0, 0, 12, 100]],
    buildings: [
      [-46, -15, 0, 1, multi(16, 14, 2, 'flat', 'shop')],
      [-26, -15, 0, 1, multi(16, 14, 4, 'flat', 'office')],
      [26, -16, 0, 1, multi(16, 16, 7, 'flat', 'tower')],
      [46, -14.5, 0, 1, multi(14, 13, 3, 'gable')],
      [-46, 14.5, 0, -1, multi(14, 13, 2, 'gable')],
      [-26, 15, 0, -1, multi(18, 14, 1, 'flat', 'shop')],
      [26, 15, 0, -1, multi(16, 14, 3, 'flat', 'office')],
      [46, 15, 0, -1, multi(16, 14, 5, 'flat', 'tower')],
      [14.5, -34.5, -1, 0, multi(16, 13, 2, 'flat', 'shop')],
      [-14, -34.5, 1, 0, multi(14, 13, 3, 'gable')],
      [15, 34.5, -1, 0, multi(16, 14, 4, 'flat', 'office')],
      [-14.5, 34.5, 1, 0, multi(16, 13, 1, 'flat', 'shop')],
    ],
  }),
  // a harbour street: tall narrow townhouses on both sides, the lighthouse where the street meets the sea
  street: () => ({
    roads: [[-12, 0, 78, 10]],
    landmark: [34, 0],
    buildings: [
      [-43, -12.5, 0, 1, multi(14, 13, 2, 'gable')],
      [-26, -12.5, 0, 1, multi(14, 13, 3, 'gable')],
      [-8, -12, 0, 1, multi(16, 12, 1, 'flat', 'shop')],
      [11, -12.5, 0, 1, multi(14, 13, 2, 'gable')],
      [-34, 12.5, 0, -1, multi(14, 13, 3, 'gable')],
      [-17, 12, 0, -1, single(14, 12)],
      [1, 12.5, 0, -1, multi(14, 13, 2, 'flat', 'shop')],
    ],
  }),
  // a farm: farmhouse, big barn, cottage and a shed spread around the windmill
  farmstead: () => ({
    buildings: [
      [-27, 12, 1, -0.35, multi(16, 13, 2, 'gable')],
      [27, -9, -1, 0.3, single(24, 18)],
      [6, 30, -0.1, -1, single(16, 13)],
      [-4, -30, 0.1, 1, multi(14, 12, 1, 'flat', 'works')],
    ],
  }),
  // a factory: office block, two warehouses and a workshop around the water tower
  works: (place) => ({
    buildings: place.island === 'arena'
      ? [
        [-24, -16, 0.8, 0.6, multi(16, 14, 3, 'flat', 'office')],
        [25, -8, -1, 0, multi(22, 16, 1, 'flat', 'works')],
        [0, 28, 0, -1, multi(20, 14, 1, 'flat', 'works')],
        [-25, 17, 1, -0.4, single(16, 13)],
      ]
      : [
        [-25, -19, 0.8, 0.6, multi(16, 14, 3, 'flat', 'office')],
        [27, -14, -1, 0, multi(26, 18, 1, 'flat', 'works')],
        [2, 31, 0, -1, multi(22, 16, 1, 'flat', 'works')],
        [-28, 18, 1, -0.4, single(18, 15)],
        [26, 21, -0.7, -0.7, multi(14, 12, 2, 'flat', 'office')],
      ],
  }),
  // a scrapyard: one big shed, a two-storey office, little huts between the container stacks
  yard: () => ({
    buildings: [
      [-22, -24, 0.4, 1, multi(24, 16, 1, 'flat', 'works')],
      [26, -12, -1, 0.2, multi(14, 13, 2, 'flat', 'office')],
      [20, 26, -0.6, -1, multi(14, 12, 1, 'flat', 'works')],
      [-24, 22, 1, -0.5, single(16, 13)],
    ],
  }),
  // a work camp: a row of huts facing the crane and a site office
  camp: () => ({
    buildings: [
      [-25, 26, 0, -1, multi(14, 12, 1, 'flat', 'works')],
      [-8, 27, 0, -1, multi(14, 12, 1, 'flat', 'works')],
      [9, 26, 0, -1, multi(14, 12, 1, 'flat', 'works')],
      [-27, -18, 1, 0.8, multi(14, 13, 2, 'flat', 'office')],
      [24, -20, -0.7, 0.9, single(18, 15)],
    ],
  }),
  // the other quarry: huts in an L along the pit's edge
  pit: () => ({
    buildings: [
      [-28, -10, 1, 0, multi(14, 12, 1, 'flat', 'works')],
      [-28, 8, 1, 0, multi(14, 12, 1, 'flat', 'works')],
      [-16, 28, 0.3, -1, multi(14, 13, 2, 'flat', 'office')],
      [8, 30, 0, -1, single(16, 13)],
      [26, -18, -0.8, 0.8, single(18, 15)],
    ],
  }),
  // a spa: a tall hotel looking over the crystal pond, two villas and a kiosk
  resort: (place) => ({
    buildings: [
      [0, -31, 0, 1, multi(18, 16, place.small ? 4 : 6, 'flat', 'tower')],
      [-30, 13, 1, -0.4, single(18, 15)],
      [30, 13, -1, -0.4, single(18, 15)],
      [0, 30, 0, -1, multi(14, 12, 1, 'flat', 'shop')],
    ],
  }),
  // cabins along a trail through the woods
  trail: () => ({
    buildings: [
      [-31, -5, 1, 0.15, single(14, 12)],
      [-13, 28, 0.35, -1, single(16, 13)],
      [17, 27, -0.5, -1, multi(14, 12, 2, 'gable')],
      [32, -12, -1, 0.3, single(14, 12)],
      [3, -32, 0, 1, single(16, 13)],
    ],
  }),
  // a hunting lodge with cabins round it
  lodge: () => ({
    buildings: [
      [0, -30, 0, 1, multi(20, 15, 2, 'gable')],
      [-30, 8, 1, -0.2, single(14, 12)],
      [29, 9, -1, -0.2, single(16, 13)],
      [-10, 31, 0.3, -1, single(14, 12)],
      [14, 30, -0.3, -1, single(14, 12)],
    ],
  }),
  // the old way: four buildings round the landmark, a couple of them two storeys tall
  ring: (place) => ({
    buildings: [0, 1, 2, 3].map((k) => {
      const a = (k * Math.PI) / 2 + (random() - 0.5) * 0.18;
      const spec = k === 0 && place.theme === 'springs' ? multi(16, 14, 4, 'flat', 'tower')
        : k === 0 && place.theme === 'industrial' ? multi(16, 14, 3, 'flat', 'office')
          : k % 2 ? multi(16, 13, 2, 'gable') : single(k ? 21 : 22, k ? 16 : 17);
      const r = 26 + spec.d / 2 - 7 + random() * 2;
      return [Math.cos(a) * r, Math.sin(a) * r, -Math.cos(a), -Math.sin(a), spec];
    }),
  }),
};

/** Spots for props round a place's landmark: in the gaps, nudged until they're clear of buildings. */
const gapSpot = (place, k, r) => {
  const clear = (x, z) => {
    if (Math.hypot(x - place.padX, z - place.padZ) > place.padR - 4) return false;
    for (const h of houses) {
      const dx = x - h.x, dz = z - h.z;
      if (dx * dx + dz * dz > h.reach2 + 400) continue;
      const lx = dx * h.cos - dz * h.sin, lz = dx * h.sin + dz * h.cos;
      if (Math.abs(lx) < h.w / 2 + 5 && lz > -h.d / 2 - 5 && lz < h.d / 2 + 9) return false;
    }
    return true;
  };
  const base = place.offset + Math.PI / 4 + k * (Math.PI / 2);
  for (const rr of [r, r - 6, r + 6, r - 12]) {
    for (const t of [0, 0.25, -0.25, 0.5, -0.5, 0.75, -0.75]) {
      const a = base + t, x = place.x + Math.cos(a) * rr, z = place.z + Math.sin(a) * rr;
      if (clear(x, z)) return { x, z, a };
    }
  }
  return { x: place.x + Math.cos(base) * r, z: place.z + Math.sin(base) * r, a: base };
};

const LANDMARKS = {
  /* HIGHCASTLE — walled hilltop town with towers, gates and a golden crown monument */
  castle(place) {
    const stone = stdMat('#a39c8a', 0.9), stoneDark = stdMat('#857f70', 0.9), gold = stdMat('#e8b857', 0.3, 0.6);
    const k = propKit(place.x, place.z, 0);
    k.box(stoneDark, 6, 2.4, 6, 0, 1.2, 0, { block: true });
    k.box(stone, 4.2, 1.8, 4.2, 0, 3.3, 0, { block: true });
    k.cyl(gold, 2.1, 2.1, 1.4, 0, 5, 0, { seg: 18, open: true });
    k.cyl(gold, 2.25, 2.25, 0.35, 0, 4.4, 0, { seg: 18 });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      k.cone(gold, 0.42, 1.6, Math.cos(a) * 2.05, 6.4, Math.sin(a) * 2.05);
    }
    k.geo(glowMat('#ff5a5a', '#ff2a2a', 0.9), new THREE.OctahedronGeometry(0.7, 0), 0, 5.2, 0);
    const S = 52, gate = 5;
    const segLen = S - gate, segMid = (S + gate) / 2;
    for (const side of [-1, 1]) {
      for (const half of [-1, 1]) {
        // walls along x (z = ±S) and along z (x = ±S); every stretch between a gate and a tower breaks on its own
        inPiece(newPiece('WALL', 400), () => {
          k.box(stone, segLen, 12, 2.4, half * segMid, 2, side * S, { block: true });
          for (let m = gate + 1.5; m < S - 4; m += 3) k.box(stoneDark, 1.4, 1.4, 2.4, half * m, 8.7, side * S, { collide: false });
        });
        inPiece(newPiece('WALL', 400), () => {
          k.box(stone, 2.4, 12, segLen, side * S, 2, half * segMid, { block: true });
          for (let m = gate + 1.5; m < S - 4; m += 3) k.box(stoneDark, 2.4, 1.4, 1.4, side * S, 8.7, half * m, { collide: false });
        });
      }
      // gatehouses
      for (const axis of ['x', 'z']) {
        for (const edge of [-1, 1]) {
          const along = edge * (gate + 1.1);
          if (axis === 'x') k.box(stoneDark, 2.2, 10.5, 3.4, along, 5.25, side * S, { block: true });
          else k.box(stoneDark, 3.4, 10.5, 2.2, side * S, 5.25, along, { block: true });
        }
        if (axis === 'x') k.box(stoneDark, gate * 2 + 4.4, 2, 3.4, 0, 9.5, side * S);
        else k.box(stoneDark, 3.4, 2, gate * 2 + 4.4, side * S, 9.5, 0);
      }
    }
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        k.cyl(stone, 5, 5.6, 18, sx * S, 5, sz * S, { seg: 14, block: true });
        for (let i = 0; i < 9; i++) {
          const a = (i / 9) * TAU;
          k.box(stoneDark, 1.3, 1.6, 1.3, sx * S + Math.cos(a) * 4.6, 14.8, sz * S + Math.sin(a) * 4.6, { collide: false });
        }
      }
    }
    // banner on the north-west tower
    k.box(stoneDark, 0.25, 8, 0.25, -S, 18, -S, { collide: false });
    k.box(doubleMat('#c23b3b'), 0.08, 2.6, 4, -S, 20.4, -S + 2, { collide: false });
    k.done();
  },

  /* PINEWATCH — tall timber watchtower and stacked logs */
  pines(place) {
    const wood = stdMat('#8a6a48', 0.85), dark = stdMat('#4d3a2c', 0.85), roof = stdMat('#3f5a44', 0.8), bark = mats.bark;
    const k = propKit(place.x, place.z, random() * TAU);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(dark, 0.7, 17, 0.7, sx * 2.3, 8.5, sz * 2.3, { block: true });
    for (const side of [-1, 1]) {
      for (const y of [4.5, 10.5]) {
        k.box(wood, 0.28, 6.6, 0.28, 0, y, side * 2.3, { rot: [0, 0, 0.62], collide: false });
        k.box(wood, 0.28, 6.6, 0.28, side * 2.3, y, 0, { rot: [0, Math.PI / 2, 0.62], collide: false });
      }
    }
    k.box(wood, 6.8, 0.5, 6.8, 0, 15, 0);
    for (const side of [-1, 1]) {
      k.box(wood, 6.8, 1.1, 0.25, 0, 16.0, side * 3.3, { collide: false });
      k.box(wood, 0.25, 1.1, 6.8, side * 3.3, 16.0, 0, { collide: false });
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(dark, 0.3, 2.6, 0.3, sx * 3.2, 16.9, sz * 3.2, { collide: false });
    k.cone(roof, 5.4, 3.8, 0, 20, 0, { seg: 4, rotY: Math.PI / 4 });
    for (const side of [-1, 1]) k.box(wood, 0.16, 15, 0.16, side * 0.55, 7.5, 3.05, { collide: false });
    for (let y = 1; y < 15; y += 1.2) k.box(wood, 1.2, 0.12, 0.14, 0, y, 3.05, { collide: false });
    k.done();
    for (let g = 0; g < 4; g++) {
      const spot = gapSpot(place, g, 31);
      const pile = breakableKit('LOGS', 150, spot.x, spot.z, -spot.a);
      const logs = [[-1.1, 0.55], [0, 0.55], [1.1, 0.55], [-0.55, 1.5], [0.55, 1.5], [0, 2.45]];
      for (const [lz, ly] of logs) pile.cyl(bark, 0.55, 0.55, 6, 0, ly, lz, { seg: 9, rot: [0, 0, Math.PI / 2] });
      pile.block(0, 0, 3, 1.7, 0, 3);
      pile.done();
    }
  },

  /* SUNMEADOW — working windmill, hay bales and wheat fields */
  farm(place) {
    const white = stdMat('#e8e2d2', 0.85), red = stdMat('#8a3b2c', 0.8), dark = stdMat('#4d3a2c', 0.85), hay = stdMat('#d9b45a', 0.95);
    const angle = random() * TAU;
    const k = propKit(place.x, place.z, angle);
    k.cyl(white, 2.6, 3.7, 15, 0, 7.5, 0, { seg: 8, block: true });
    k.cone(red, 3.5, 3.4, 0, 16.7, 0, { seg: 8 });
    k.box(dark, 1.7, 2.8, 0.4, 0, 1.4, 3.5, { collide: false });
    for (const y of [6, 10.5]) k.box(dark, 0.9, 1.1, 0.3, 0, y, 3.05 - (y - 6) * 0.07, { collide: false });
    k.cyl(dark, 0.45, 0.45, 1.6, 0, 14.2, 3.1, { rot: [Math.PI / 2, 0, 0], collide: false });
    k.done();
    // the sails turn
    const [hx, hz] = k.world(0, 3.9);
    const hub = new THREE.Group();
    hub.position.set(hx, k.baseY + 14.2, hz);
    hub.rotation.y = angle;
    const sail = stdMat('#efe6cf', 0.9);
    const frameMat = stdMat('#6b4f36', 0.8);
    for (let i = 0; i < 4; i++) {
      const arm = new THREE.Group();
      arm.rotation.z = (i / 4) * TAU;
      const spar = new THREE.Mesh(new THREE.BoxGeometry(0.35, 9.4, 0.3), frameMat);
      spar.position.y = 4.7;
      const cloth = new THREE.Mesh(new THREE.BoxGeometry(1.7, 7, 0.08), sail);
      cloth.position.set(0.95, 5.4, 0.05);
      spar.castShadow = cloth.castShadow = true;
      arm.add(spar, cloth);
      hub.add(arm);
    }
    scene.add(hub);
    animatedProps.push((dt) => { hub.rotateZ(dt * 0.6); });
    for (let g = 0; g < 4; g++) {
      for (let b = 0; b < 2; b++) {
        const spot = gapSpot(place, g, 29 + b * 5);
        const bale = breakableKit('HAY BALE', 50, spot.x + (random() - 0.5) * 3, spot.z + (random() - 0.5) * 3, random() * TAU);
        bale.cyl(hay, 1.25, 1.25, 2, 0, 1.25, 0, { seg: 12, rot: [0, 0, Math.PI / 2] });
        bale.block(0, 0, 1, 1.25, 0, 2.5);
        bale.done();
      }
    }
  },

  /* THE QUARRY — tower crane, hanging block, stacked stone */
  quarry(place) {
    const yellow = stdMat('#d9a93a', 0.6, 0.2), concrete = stdMat('#9a978f', 0.95), cable = stdMat('#2b2b2b', 0.6), stone = stdMat('#b4ad9c', 0.95);
    const k = propKit(place.x, place.z, random() * TAU);
    k.box(concrete, 4.2, 1, 4.2, 0, 0.5, 0, { block: true });
    k.box(yellow, 1.3, 24, 1.3, 0, 12.5, 0, { block: true });
    for (let y = 2; y < 24; y += 2.2) k.box(cable, 1.45, 0.14, 1.45, 0, y, 0, { collide: false });
    k.box(yellow, 3, 2.4, 2.6, 0, 25.6, 0);
    k.box(yellow, 22, 1, 1, 9, 27.3, 0);
    k.box(yellow, 8, 0.9, 0.9, -5.5, 27.3, 0);
    k.box(concrete, 2.4, 2.4, 1.9, -8.6, 25.9, 0);
    k.box(cable, 0.1, 10, 0.1, 17, 22.3, 0, { collide: false });
    k.box(stone, 2.6, 1.9, 2.6, 17, 16.4, 0);
    k.done();
    for (let g = 0; g < 4; g++) {
      const spot = gapSpot(place, g, 31);
      const stack = breakableKit('STONE BLOCKS', 300, spot.x, spot.z, -spot.a + (random() - 0.5) * 0.4);
      stack.box(stone, 3.4, 2, 2.4, -1.8, 1, 0, { block: true });
      stack.box(stone, 3.4, 2, 2.4, 1.8, 1, 0, { block: true });
      stack.box(stone, 3.4, 2, 2.4, 0, 3, 0, { block: true });
      stack.box(stoneMat2(), 2.2, 1.4, 2.2, 1, 0.7, 3.2, { block: true, rot: [0, 0.4, 0] });
      stack.done();
    }
  },

  /* LOWTIDE — striped lighthouse with a sweeping beam, barrels and a rowboat */
  harbor(place) {
    const red = stdMat('#b8402f', 0.7), white = stdMat('#ece8de', 0.7), stone = stdMat('#8b8a7f', 0.9), dark = stdMat('#33393a', 0.5, 0.4);
    const wood = stdMat('#8a6a48', 0.85);
    const k = propKit(place.x, place.z, 0);
    k.cyl(stone, 3.9, 4.3, 2.2, 0, 1.1, 0, { seg: 16, block: true });
    for (let i = 0; i < 4; i++) {
      const r0 = 3.2 - i * 0.3, r1 = 3.2 - (i + 1) * 0.3;
      k.cyl(i % 2 ? red : white, r1, r0, 5.5, 0, 2.2 + 5.5 * i + 2.75, 0, { seg: 16 });
    }
    k.cyl(dark, 3.1, 3.1, 0.4, 0, 24.4, 0, { seg: 16 });
    k.cyl(dark, 3.0, 3.0, 1.0, 0, 25.1, 0, { seg: 16, open: true, collide: false });
    k.geo(mats.lamp, new THREE.CylinderGeometry(1.5, 1.5, 2.4, 12), 0, 25.9, 0, { collide: false });
    k.cone(red, 2.2, 2.3, 0, 28.3, 0, { seg: 12 });
    k.done();
    const beam = new THREE.Group();
    beam.position.set(place.x, k.baseY + 25.9, place.z);
    const beamGeo = new THREE.ConeGeometry(3.2, 34, 14, 1, true).translate(0, -17, 0).rotateZ(Math.PI / 2);
    const beamMat = new THREE.MeshBasicMaterial({ color: '#fff0b0', transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const b1 = new THREE.Mesh(beamGeo, beamMat), b2 = new THREE.Mesh(beamGeo, beamMat);
    b2.rotation.y = Math.PI;
    beam.add(b1, b2);
    scene.add(beam);
    animatedProps.push((dt) => { beam.rotation.y += dt * 0.9; });
    for (let g = 0; g < 4; g++) {
      const spot = gapSpot(place, g, 30);
      const p = breakableKit(g === 1 ? 'BOAT' : 'BARRELS', 100, spot.x, spot.z, -spot.a);
      if (g === 1) {
        p.box(wood, 2.2, 0.9, 5.4, 0, 0.45, 0, { block: true, rot: [0, 0, 0.12] });
        p.box(stdMat('#5b4433', 0.85), 1.7, 0.4, 4.6, 0, 0.75, 0, { collide: false, rot: [0, 0, 0.12] });
        p.box(wood, 0.12, 0.12, 3.6, 0.6, 1.0, 0.4, { collide: false, rot: [0, 0.3, 0] });
      } else {
        // red oil drums
        [[0, 0], [1.5, 0.4], [0.6, 1.4], [-1.3, 0.9]].forEach(([bx, bz], i) => p.drum(bx, bz, i * 1.9));
        p.round(0.2, 0.7, 2.2, -1, 1.7);
      }
      p.done();
    }
  },

  /* RUSTY YARD — water tower and stacked shipping containers */
  industrial(place) {
    const metal = stdMat('#5f6366', 0.5, 0.5), rust = stdMat('#a2643a', 0.75, 0.3), rustDark = stdMat('#6e3f22', 0.8, 0.3);
    const colors = ['#b8452f', '#2f6fa3', '#3f8a55', '#d08a2c'];
    const k = propKit(place.x, place.z, random() * TAU);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(metal, 0.5, 15, 0.5, sx * 2.8, 7.5, sz * 2.8, { block: true });
    for (const side of [-1, 1]) {
      k.box(metal, 0.18, 7.6, 0.18, 0, 6, side * 2.8, { rot: [0, 0, 0.75], collide: false });
      k.box(metal, 0.18, 7.6, 0.18, side * 2.8, 6, 0, { rot: [0, Math.PI / 2, 0.75], collide: false });
    }
    k.cyl(rust, 4.3, 4.3, 5.6, 0, 17.8, 0, { seg: 18 });
    k.cyl(rustDark, 4.4, 4.4, 0.4, 0, 16.2, 0, { seg: 18, collide: false });
    k.cone(rustDark, 4.6, 2.2, 0, 21.7, 0, { seg: 18 });
    for (const side of [-1, 1]) k.box(metal, 0.12, 15, 0.12, side * 0.5, 7.5, 4.45, { collide: false });
    for (let y = 1; y < 15; y += 1.2) k.box(metal, 1.1, 0.1, 0.12, 0, y, 4.45, { collide: false });
    k.done();
    for (let g = 0; g < 4; g++) {
      const spot = gapSpot(place, g, 33);
      const yard = breakableKit('CONTAINERS', 400, spot.x, spot.z, -spot.a + Math.PI / 2);
      const pick = () => stdMat(colors[Math.floor(random() * colors.length)], 0.6, 0.3);
      yard.box(pick(), 7.2, 2.9, 3, 0, 1.45, -1.6, { block: true });
      yard.box(pick(), 7.2, 2.9, 3, 0, 1.45, 1.6, { block: true });
      if (random() < 0.75) yard.box(pick(), 7.2, 2.9, 3, 0.4, 4.35, -0.2, { rot: [0, 0.08, 0] });
      for (const z of [-1.6, 1.6]) yard.box(rustDark, 0.08, 2.5, 2.6, 3.62, 1.45, z, { collide: false });
      yard.done();
      // three oil drums at one end of the containers (the first end with room: no house, porch or roof there)
      for (const end of [1, -1]) {
        const [x, z] = yard.world(end * 6.1, 0.6);
        let room = true;
        for (const [ox, oz] of [[0, 0], [2.2, 0], [-2.2, 0], [0, 2.2], [0, -2.2]]) if (groundAt(x + ox, z + oz, 1e9) > terrainY(x + ox, z + oz) + 0.05) room = false;
        if (!room) continue;
        const drums = breakableKit('BARRELS', 100, x, z, -spot.a + Math.PI / 2);
        [[-0.6, -0.5], [0.65, -0.3], [0, 0.75]].forEach(([dx, dz], i) => drums.drum(dx, dz, 0.4 + i * 2.2));
        drums.round(0, 0, 1.8, -1, 1.7);
        drums.done();
        break;
      }
    }
  },

  /* CRYSTAL SPRINGS — glowing crystal pond */
  springs(place) {
    const stone = doubleMat('#9a9a92');
    const water = new THREE.MeshStandardMaterial({ color: '#3d7c8c', emissive: '#1f5a6a', emissiveIntensity: 0.6, roughness: 0.1, metalness: 0.2 });
    const purple = glowMat('#c9b6ff', '#7a5cff', 1.3), cyan = glowMat('#a8f0ff', '#2fb6d8', 1.2);
    const k = propKit(place.x, place.z, 0);
    k.cyl(stone, 7.4, 7.7, 0.8, 0, 0.4, 0, { seg: 28, open: true });
    k.geo(water, new THREE.CircleGeometry(7.4, 28).rotateX(-Math.PI / 2), 0, 0.45, 0, { collide: false });
    k.geo(stdMat('#7c7a72', 0.9), new THREE.DodecahedronGeometry(1.6, 0), 0, 0.8, 0);
    k.geo(purple, new THREE.OctahedronGeometry(1.4, 0).scale(1, 2.8, 1), 0, 4.4, 0);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU + 0.4;
      k.geo(i % 2 ? cyan : purple, new THREE.OctahedronGeometry(0.6, 0).scale(1, 2.4, 1), Math.cos(a) * 1.6, 1.8, Math.sin(a) * 1.6, { rot: [Math.cos(a) * 0.5, 0, Math.sin(a) * 0.5] });
    }
    k.round(0, 0, 7.8, -1, 1.2);
    k.done();
    for (let g = 0; g < 4; g++) {
      const spot = gapSpot(place, g, 30);
      const c = breakableKit('CRYSTALS', 100, spot.x, spot.z, random() * TAU);
      for (let i = 0; i < 5; i++) {
        const a = random() * TAU, r = random() * 1.4, h = 1.2 + random() * 2.2;
        c.geo(random() < 0.5 ? cyan : purple, new THREE.OctahedronGeometry(0.55 + random() * 0.4, 0).scale(1, h, 1), Math.cos(a) * r, h * 0.6, Math.sin(a) * r, { rot: [(random() - 0.5) * 0.7, 0, (random() - 0.5) * 0.7] });
      }
      c.round(0, 0, 2.3);
      c.done();
    }
  },
};
LANDMARKS.city = (place) => {
  /* SKYLINE — a fountain with a statue where the two streets cross, street lamps and benches */
  const stone = stdMat('#b9b3a6', 0.9), dark = stdMat('#5c6066', 0.6, 0.3), bronze = stdMat('#b07a3e', 0.35, 0.6);
  const water = new THREE.MeshStandardMaterial({ color: '#4f93b0', emissive: '#1f4f66', emissiveIntensity: 0.4, roughness: 0.1, metalness: 0.2 });
  const k = propKit(place.x, place.z, -place.offset);
  k.cyl(stone, 6.4, 6.8, 1.0, 0, 0.5, 0, { seg: 24, open: true });
  k.geo(water, new THREE.CircleGeometry(6.3, 24).rotateX(-Math.PI / 2), 0, 0.7, 0, { collide: false });
  k.cyl(stone, 1.4, 1.8, 3.2, 0, 1.6, 0, { seg: 12 });
  k.cyl(stone, 2.6, 2.6, 0.4, 0, 3.3, 0, { seg: 16 });
  // the statue: a figure on a plinth, arm raised
  k.box(bronze, 1.3, 2.2, 0.8, 0, 4.7, 0);
  k.geo(bronze, new THREE.SphereGeometry(0.55, 10, 8), 0, 6.2, 0);
  k.box(bronze, 0.4, 2.0, 0.4, 0.75, 6.4, 0, { rot: [0, 0, -0.35] });
  k.box(bronze, 0.35, 1.6, 0.35, -0.7, 4.9, 0, { rot: [0, 0, 0.2] });
  k.round(0, 0, 6.9, -1, 1.0);
  // street lamps and benches break (one piece each)
  for (const [lx, lz] of [[-9, -9], [9, -9], [-9, 9], [9, 9]]) {
    inPiece(newPiece('PROP', 100, { label: 'STREET LAMP' }), () => {
      k.cyl(dark, 0.15, 0.2, 7, lx, 3.5, lz, { seg: 8 });
      k.box(dark, 1.6, 0.15, 0.15, lx - Math.sign(lx) * 0.7, 7, lz, { collide: false });
      k.geo(mats.lamp, new THREE.SphereGeometry(0.35, 8, 6), lx - Math.sign(lx) * 1.4, 6.75, lz, { collide: false });
      k.round(lx, lz, 0.3);
    });
  }
  for (const [lx, lz, ry] of [[0, -9.5, 0], [0, 9.5, 0], [-9.5, 0, Math.PI / 2], [9.5, 0, Math.PI / 2]]) {
    inPiece(newPiece('PROP', 100, { label: 'BENCH' }), () => {
      k.box(stdMat('#8a6343', 0.85), 3, 0.2, 0.8, lx, 0.9, lz, { rot: [0, ry, 0] });
      k.box(dark, 2.6, 0.8, 0.6, lx, 0.4, lz, { rot: [0, ry, 0], block: true });
    });
  }
  k.done();
};
const stoneMat2 = () => stdMat('#9c9585', 0.95);

function makeVillages() {
  const sizes = [{ w: 24, d: 18 }, { w: 21, d: 16 }, { w: 18, d: 15 }, { w: 22, d: 17 }];
  for (const place of locations) {
    const theme = THEMES[place.theme];
    place.padX = place.x;
    place.padZ = place.z;
    place.padR = place.padInner || 46;
    if (place.layout === 'castle') {
      // the castle keeps its gates (on the axes) clear by putting its houses on the diagonals
      const offset = Math.PI / 4;
      place.offset = offset;
      const order = [...sizes].sort(() => random() - 0.5);
      order.forEach((size, k) => {
        const a = offset + k * (Math.PI / 2);
        const r = 26 + size.d / 2 - 7 + random() * 2;
        const x = place.x + Math.cos(a) * r, z = place.z + Math.sin(a) * r;
        const angle = Math.atan2(place.x - x, place.z - z);
        makeBuilding(x, z, angle, { ...size, wallHex: theme.walls[k % theme.walls.length], roofHex: theme.roofs[Math.floor(random() * theme.roofs.length)] });
      });
      LANDMARKS[place.theme](place);
      continue;
    }
    // every other place: its own layout, turned a random way
    const turn = place.layout === 'city' ? Math.round(random() * 4) * (Math.PI / 2) + (random() - 0.5) * 0.3 : random() * TAU;
    const c = Math.cos(turn), sn = Math.sin(turn);
    const toWorld = (lx, lz) => [place.x + lx * c - lz * sn, place.z + lx * sn + lz * c];
    const plan = VILLAGE_LAYOUTS[place.layout || 'ring'](place);
    plan.buildings.forEach(([lx, lz, fx, fz, spec], k) => {
      const [x, z] = toWorld(lx, lz);
      const wfx = fx * c - fz * sn, wfz = fx * sn + fz * c;
      const angle = Math.atan2(wfx, wfz);
      const wallHex = theme.walls[(k + Math.floor(random() * 3)) % theme.walls.length];
      const roofHex = theme.roofs[Math.floor(random() * theme.roofs.length)];
      if (spec.floors) makeBlock(x, z, angle, { ...spec, wallHex, roofHex });
      else makeBuilding(x, z, angle, { ...spec, wallHex, roofHex });
    });
    // streets
    place.roads = (plan.roads || []).map(([lx, lz, len, wid]) => {
      const [x, z] = toWorld(lx, lz);
      return { x, z, len, wid, angle: turn };
    });
    if (place.roads.length) {
      const asphalt = stdMat('#4f5257', 0.95), line = stdMat('#e8e2c8', 0.8), curb = stdMat('#a9a59b', 0.9);
      const k = propKit(place.x, place.z, -turn);
      for (const [lx, lz, len, wid] of plan.roads) {
        const alongX = len >= wid;
        k.box(asphalt, len, 0.08, wid, lx, 0.04, lz, { collide: false });
        if (alongX) {
          for (let u = -len / 2 + 3; u < len / 2 - 2; u += 7) k.box(line, 3, 0.02, 0.35, lx + u, 0.09, lz, { collide: false });
          for (const e of [-1, 1]) k.box(curb, len, 0.22, 0.5, lx, 0.11, lz + e * (wid / 2 + 0.25), { collide: false });
        } else {
          for (let u = -len / 2 + 3; u < len / 2 - 2; u += 7) k.box(line, 0.35, 0.02, 3, lx, 0.09, lz + u, { collide: false });
        }
      }
    }
    // the landmark (and its props) in the middle, or where the layout puts it
    place.offset = turn;
    const at = plan.landmark ? toWorld(plan.landmark[0], plan.landmark[1]) : [place.x, place.z];
    LANDMARKS[place.theme]({ ...place, x: at[0], z: at[1], padX: place.x, padZ: place.z });
  }
  // lone cabins and smaller shacks out in the wild, each with its own chest
  const wildWalls = ['#a8865f', '#8f7a5c', '#b9a27c', '#7f8c7a', '#9c6f55', '#c0b49a'];
  const wildRoofs = ['#56695a', '#6e4a3a', '#4f5f6d', '#7a5a3a', '#5d4a6e'];
  for (const site of cabinSites) {
    const size = site.kind === 'shack' ? { w: 12, d: 11 } : { w: 16, d: 13 };
    makeBuilding(site.x, site.z, random() * TAU, { ...size, wallHex: wildWalls[Math.floor(random() * wildWalls.length)], roofHex: wildRoofs[Math.floor(random() * wildRoofs.length)] });
  }
  finalizeBuildings();
}

function makeWorld() {
  makeIsland();
  makeVillages();
  addLoot();
  scatterNature();
}

/* =====================================================================
   Supply chests
   ===================================================================== */
const chestMaterial = new THREE.MeshStandardMaterial({ color: '#9e6938', roughness: 0.42 });
const chests = [];
const pickups = [];
const chestCapacity = 380;
const chestBoxes = new THREE.InstancedMesh(new THREE.BoxGeometry(2.1, 1.15, 1.45), chestMaterial, chestCapacity);
const chestLids = new THREE.InstancedMesh(new THREE.BoxGeometry(2.2, 0.52, 1.54), mats.gold, chestCapacity);
const chestBands = new THREE.InstancedMesh(new THREE.BoxGeometry(0.18, 1.62, 1.58), mats.gold, chestCapacity * 2);
const chestGlows = new THREE.InstancedMesh(
  new THREE.SphereGeometry(0.8, 8, 6),
  new THREE.MeshBasicMaterial({ color: '#ffd06c', transparent: true, opacity: 0.13, depthWrite: false }),
  chestCapacity,
);
for (const mesh of [chestBoxes, chestLids, chestBands, chestGlows]) mesh.count = 0;
const chestTransform = new THREE.Object3D();
chestTransform.rotation.order = 'YXZ';
scene.add(chestBoxes, chestLids, chestBands, chestGlows);

function updateChestInstances(chest) {
  const { x, y, z } = chest.position;
  const c = Math.cos(chest.ry), s = Math.sin(chest.ry);
  chestTransform.position.set(x, y + 0.65, z);
  chestTransform.rotation.set(0, chest.ry, 0);
  chestTransform.scale.setScalar(1);
  chestTransform.updateMatrix();
  chestBoxes.setMatrixAt(chest.index, chestTransform.matrix);

  chestTransform.position.set(x - s * (chest.opened ? 0.45 : 0), y + (chest.opened ? 1.6 : 1.4), z - c * (chest.opened ? 0.45 : 0));
  chestTransform.rotation.set(chest.opened ? -1.1 : 0, chest.ry, 0);
  chestTransform.updateMatrix();
  chestLids.setMatrixAt(chest.index, chestTransform.matrix);

  for (const [bandIndex, side] of [-1, 1].entries()) {
    chestTransform.position.set(x + side * 0.58 * c, y + 0.9, z - side * 0.58 * s);
    chestTransform.rotation.set(0, chest.ry, 0);
    chestTransform.scale.set(1, chest.opened ? 0.7 : 1, 1);
    chestTransform.updateMatrix();
    chestBands.setMatrixAt(chest.index * 2 + bandIndex, chestTransform.matrix);
  }

  chestTransform.position.set(x, y + 1.65, z);
  chestTransform.rotation.set(0, chest.ry, 0);
  chestTransform.scale.set(1.5, 0.55, 1.2);
  if (chest.opened) chestTransform.scale.setScalar(0);
  chestTransform.updateMatrix();
  chestGlows.setMatrixAt(chest.index, chestTransform.matrix);
  for (const mesh of [chestBoxes, chestLids, chestBands, chestGlows]) mesh.instanceMatrix.needsUpdate = true;
}

function makeChest(x, z, ry = random() * TAU, y = null) {
  if (chests.length >= chestCapacity) return;
  const chest = { index: chests.length, position: new THREE.Vector3(x, y ?? groundAt(x, z, -Infinity), z), opened: false, ry };
  chests.push(chest);
  chestBoxes.count = chestLids.count = chestGlows.count = chests.length;
  chestBands.count = chests.length * 2;
  updateChestInstances(chest);
  // (upstairs chests only block their own floor)
  addBoxCollider(x, z, ry, 1.05, 0.75, y == null ? -1e9 : y - 0.5, chest.position.y + 1.6);
}

function addLoot() {
  for (const house of houses) {
    makeChest(house.chestSpot.x, house.chestSpot.z, house.angle - Math.PI / 2);
    for (const extra of house.extraChests || []) makeChest(extra.x, extra.z, extra.ry, extra.y);
  }
  for (const place of locations) makeChest(place.x + 9, place.z - 9, random() * TAU);
  let placed = 0;
  // chests out in the open too: under trees, by rocks, in the middle of nowhere
  for (let tries = 0; tries < 6000 && placed < 85; tries++) {
    const { x, z } = landSample(0.78);
    if (!spotFree(x, z, 14)) continue;
    if (chests.some((c) => Math.hypot(c.position.x - x, c.position.z - z) < 30)) continue;
    makeChest(x, z);
    solidSpots.push({ x, z, r: 2 });
    placed++;
  }
  // and on the arena
  for (let tries = 0, done = 0; tries < 2000 && done < 14; tries++) {
    const { x, z } = landSample(0.78, ISLANDS.arena);
    if (!spotFree(x, z, 10)) continue;
    if (chests.some((c) => Math.hypot(c.position.x - x, c.position.z - z) < 25)) continue;
    makeChest(x, z);
    solidSpots.push({ x, z, r: 2 });
    done++;
  }
}

/* =====================================================================
   Helpers
   ===================================================================== */
const TAU = Math.PI * 2;
const { clamp, lerp } = THREE.MathUtils;
const smooth01 = (t) => { const x = Math.min(1, Math.max(0, t)); return x * x * (3 - 2 * x); };
const angleDiff = (from, to) => ((((to - from + Math.PI) % TAU) + TAU) % TAU) - Math.PI;
const approach = (current, target, rate, dt) => current + (target - current) * (1 - Math.exp(-rate * dt));
const rand = (min, max) => min + Math.random() * (max - min);
const ordinal = (n) => {
  const v = n % 100;
  const suffix = ['th', 'st', 'nd', 'rd'];
  return `${n}${suffix[(v - 20) % 10] || suffix[v] || suffix[0]}`;
};
const matCache = new Map();
const stdMat = (color, roughness = 0.75, metalness = 0) => {
  const key = `${color}|${roughness}|${metalness}`;
  if (!matCache.has(key)) matCache.set(key, new THREE.MeshStandardMaterial({ color, roughness, metalness }));
  return matCache.get(key);
};

/* =====================================================================
   Weapons
   ===================================================================== */
const WEAPONS = {
  PICKAXE: { model: 'pickaxe', melee: true, damage: 20, rate: 0.5, mag: 0, auto: true, pellets: 1, spread: 0, range: 4.8, reload: 0, glyph: '⛏', rarity: 'common' },
  SIDEARM: { model: 'pistol', ammo: 'light', rarity: 'common', damage: 24, rate: 0.3, mag: 12, auto: false, pellets: 1, spread: 0.012, range: 110, reload: 1.1, glyph: '⌁' },
  'RANGER AR': { model: 'rifle', ammo: 'medium', rarity: 'uncommon', damage: 21, rate: 0.18, mag: 30, auto: true, pellets: 1, spread: 0.02, range: 140, reload: 1.8, glyph: '╦' },
  'BURST RIFLE': { model: 'burst', ammo: 'medium', rarity: 'epic', damage: 17, rate: 0.13, mag: 30, auto: true, pellets: 1, spread: 0.028, range: 140, reload: 1.9, glyph: '╪' },
  'PUMP SHOTGUN': { model: 'shotgun', ammo: 'shells', rarity: 'rare', damage: 10, rate: 0.85, mag: 8, auto: false, pellets: 7, spread: 0.042, range: 55, reload: 2.4, glyph: '≡' },
  // consumables: they sit in the normal slots, stack, and are used with the fire button
  BANDAGES: { model: 'bandage', consumable: true, kind: 'health', amount: 15, cap: 75, use: 2.2, stack: 10, rarity: 'common', glyph: '✚', label: 'BANDAGING' },
  MEDKIT: { model: 'medkit', consumable: true, kind: 'health', amount: 100, cap: 100, use: 5, stack: 3, rarity: 'uncommon', glyph: '✙', label: 'HEALING' },
  'SMALL SHIELD': { model: 'minishield', consumable: true, kind: 'shield', amount: 25, cap: 50, use: 1.6, stack: 6, rarity: 'uncommon', glyph: '◈', label: 'DRINKING' },
  'SHIELD POTION': { model: 'shieldpot', consumable: true, kind: 'shield', amount: 50, cap: 100, use: 4.5, stack: 3, rarity: 'rare', glyph: '⬢', label: 'DRINKING' },
};
for (const info of Object.values(WEAPONS)) if (info.consumable) Object.assign(info, { rate: 0.3, mag: 0, auto: false, pellets: 0, spread: 0, range: 0, reload: 0 });
const WEAPON_NAMES = Object.keys(WEAPONS);
const CONSUMABLES = WEAPON_NAMES.filter((name) => WEAPONS[name].consumable);
const AMMO_NAMES = { light: 'LIGHT', medium: 'MEDIUM', shells: 'SHELLS' };
const weaponGrips = {};
const weaponProtos = {};
const flashMaterial = new THREE.MeshBasicMaterial({ color: '#ffd27a', transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
const flashCone = new THREE.ConeGeometry(0.12, 0.55, 6).rotateX(Math.PI / 2).translate(0, 0, 0.3);
const flashStar = new THREE.PlaneGeometry(0.55, 0.55);
const potionGlass = new THREE.MeshStandardMaterial({ color: '#6fd0ff', emissive: '#2a86e0', emissiveIntensity: 0.65, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.88 });

const RARITY_ACCENT = { common: '#9aa39a', uncommon: '#5fae4a', rare: '#3f8fd8', epic: '#a45ce0' };
const PICK_STRETCH = 1.35, PICK_GRIP_Y = -0.1; // the pickaxe's handle (longer than the model's); the right hand near its end
const gunMetalMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.55 });
const gunMatteMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.05 });
function buildWeaponProto(model) {
  const group = new THREE.Group();
  const add = (geometry, material, x, y, z, rx = 0) => {
    const part = new THREE.Mesh(geometry, material);
    part.position.set(x, y, z);
    part.rotation.x = rx;
    group.add(part);
    return part;
  };
  const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  let muzzleZ = 1, muzzleY = 0;
  // guns and the pickaxe are baked into two vertex-coloured meshes each (metal + matte parts)
  const metalParts = [], matteParts = [];
  const P = (geometry, color, x, y, z, rx = 0, rz = 0) => matteParts.push([geometry, color, x, y, z, rx, 0, rz]);
  const M = (geometry, color, x, y, z, rx = 0, rz = 0) => metalParts.push([geometry, color, x, y, z, rx, 0, rz]);
  const CY = (r1, r2, length, seg = 10) => new THREE.CylinderGeometry(r1, r2, length, seg).rotateX(Math.PI / 2);
  const steel = '#3a4246', black = '#1d2224', polymer = '#2b302d', bright = '#b9c2c4';
  if (model === 'pistol') {
    const accent = RARITY_ACCENT.common;
    M(B(0.16, 0.17, 0.8), steel, 0, 0.075, 0.3); // slide
    for (let i = 0; i < 5; i++) M(B(0.165, 0.11, 0.018), black, 0, 0.08, -0.04 + i * 0.04); // serrations
    M(B(0.02, 0.07, 0.16), bright, 0.075, 0.1, 0.36); // ejection port
    P(B(0.15, 0.11, 0.64), polymer, 0, -0.06, 0.27); // frame
    M(CY(0.045, 0.045, 0.12, 10), black, 0, 0.05, 0.72);
    P(B(0.035, 0.03, 0.22), polymer, 0, -0.175, 0.18); // trigger guard
    P(B(0.035, 0.1, 0.03), polymer, 0, -0.14, 0.28);
    M(B(0.025, 0.08, 0.025), bright, 0, -0.12, 0.15); // trigger
    P(B(0.14, 0.44, 0.2), polymer, 0, -0.3, 0, -0.18); // grip
    P(B(0.155, 0.3, 0.13), accent, 0, -0.3, 0.0, -0.18); // grip panels
    P(B(0.15, 0.05, 0.22), black, 0, -0.52, -0.04, -0.18); // mag base
    M(B(0.035, 0.06, 0.035), black, 0, 0.18, 0.66); // front sight
    M(B(0.09, 0.05, 0.05), black, 0, 0.18, 0.0); // rear sight
    P(B(0.1, 0.02, 0.5), accent, 0, 0.162, 0.32); // rarity stripe
    muzzleZ = 0.8; muzzleY = 0.075;
    weaponGrips.pistol = { r: new THREE.Vector3(0, -0.24, 0), l: new THREE.Vector3(0.07, -0.28, 0.05) };
  } else if (model === 'rifle') {
    const accent = RARITY_ACCENT.uncommon, olive = '#6b7a50';
    M(B(0.17, 0.26, 0.95), steel, 0, 0, 0.35); // receiver
    M(B(0.1, 0.05, 0.9), black, 0, 0.155, 0.42); // top rail
    for (let i = 0; i < 9; i++) M(B(0.11, 0.025, 0.04), black, 0, 0.19, 0.02 + i * 0.1);
    P(B(0.21, 0.2, 0.62), olive, 0, -0.01, 1.0); // handguard
    for (let i = 0; i < 4; i++) for (const sx of [-1, 1]) P(B(0.02, 0.05, 0.08), black, sx * 0.105, 0.02, 0.8 + i * 0.14); // vents
    M(CY(0.04, 0.04, 0.5), black, 0, 0, 1.5); // barrel
    M(CY(0.065, 0.06, 0.16, 8), black, 0, 0, 1.78); // muzzle brake
    M(B(0.1, 0.12, 0.18), black, 0, 0.25, 0.32); // red-dot sight
    M(CY(0.045, 0.045, 0.05, 10), '#ff6a5a', 0, 0.27, 0.42);
    M(B(0.03, 0.12, 0.03), black, 0, 0.18, 1.22); // front post
    P(B(0.14, 0.26, 0.48), olive, 0, -0.04, -0.4); // stock
    P(B(0.15, 0.3, 0.06), black, 0, -0.05, -0.66); // butt pad
    M(CY(0.04, 0.04, 0.3), black, 0, 0.02, -0.12); // buffer tube
    P(B(0.12, 0.34, 0.14), polymer, 0, -0.28, 0.1, -0.2); // pistol grip
    P(B(0.11, 0.24, 0.18), black, 0, -0.24, 0.47, 0.12); // curved magazine
    P(B(0.11, 0.2, 0.17), black, 0, -0.43, 0.53, 0.28);
    P(B(0.035, 0.03, 0.22), polymer, 0, -0.17, 0.25); // trigger guard
    M(B(0.04, 0.04, 0.08), bright, 0.1, 0.06, 0.15); // charging handle
    P(B(0.215, 0.04, 0.5), accent, 0, -0.08, 1.0); // rarity band
    muzzleZ = 1.86;
    weaponGrips.rifle = { r: new THREE.Vector3(0, -0.32, 0.1), l: new THREE.Vector3(0, -0.16, 1.0) };
  } else if (model === 'burst') {
    const accent = RARITY_ACCENT.epic, shell = '#3c3550';
    M(B(0.18, 0.28, 1.0), steel, 0, 0, 0.4);
    P(B(0.21, 0.23, 0.72), shell, 0, 0, 1.06); // shroud
    P(B(0.215, 0.05, 0.72), accent, 0, 0.09, 1.06);
    P(B(0.215, 0.04, 0.5), accent, 0, -0.09, 0.4);
    M(CY(0.035, 0.035, 0.42), black, 0, 0.02, 1.64);
    M(CY(0.06, 0.05, 0.1, 8), black, 0, 0.02, 1.84);
    M(CY(0.075, 0.075, 0.5, 12), black, 0, 0.3, 0.42); // scope
    M(CY(0.09, 0.08, 0.06, 12), black, 0, 0.3, 0.7);
    M(CY(0.07, 0.07, 0.02, 12), '#7fe6ff', 0, 0.3, 0.73); // lens
    for (const z of [0.28, 0.56]) M(B(0.06, 0.12, 0.06), black, 0, 0.19, z);
    P(B(0.15, 0.3, 0.5), shell, 0, -0.04, -0.35); // stock
    P(B(0.16, 0.32, 0.06), accent, 0, -0.04, -0.6);
    P(B(0.12, 0.34, 0.14), polymer, 0, -0.28, 0.1, -0.2);
    P(B(0.11, 0.36, 0.2), black, 0, -0.3, 0.5, 0.1); // magazine
    P(B(0.1, 0.24, 0.12), polymer, 0, -0.22, 1.0); // vertical foregrip
    muzzleZ = 1.88; muzzleY = 0.02;
    weaponGrips.burst = { r: new THREE.Vector3(0, -0.32, 0.1), l: new THREE.Vector3(0, -0.22, 1.0) };
  } else if (model === 'pickaxe' && PICKAXE_MODEL) {
    // "rustic pickaxe" (made for the game, art/models/pickaxe.glb): walnut handle, dark steel head. The model stands
    // up along +y with its head across x; here the pointed end faces forward (+z), sized like the old one
    // a longer handle than the model's (two hands fit on it, like Fortnite's): everything below the head stretched
    for (const part of builtInModel(PICKAXE_MODEL)) {
      const geometry = part.geometry.clone();
      const pos = geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) { const y = pos.getY(i); pos.setY(i, y < 0.75 ? y * PICK_STRETCH : y + 0.75 * (PICK_STRETCH - 1)); }
      geometry.rotateY(Math.PI / 2).scale(2.3, 2.3, 2.3).translate(0, -0.35, 0);
      group.add(new THREE.Mesh(geometry, part.metal ? gunMetalMaterial : gunMatteMaterial));
    }
    muzzleZ = 0.89; muzzleY = 2.1;
    weaponGrips.pickaxe = { r: new THREE.Vector3(0, PICK_GRIP_Y * 0.72, 0), l: null };
  } else if (model === 'pickaxe') {
    const wood = '#8a5d3b', wrap = '#cfe87a', head = '#b9c2c4';
    P(new THREE.CylinderGeometry(0.065, 0.08, 1.95, 10).translate(0, 0.72, 0), wood, 0, 0, 0);
    for (let i = 0; i < 4; i++) P(new THREE.CylinderGeometry(0.088, 0.088, 0.06, 10), wrap, 0, -0.08 + i * 0.09, 0);
    P(new THREE.CylinderGeometry(0.095, 0.075, 0.1, 10), '#3c3530', 0, -0.25, 0); // pommel
    M(B(0.24, 0.32, 0.3), head, 0, 1.62, 0);
    M(B(0.14, 0.16, 0.7), head, 0, 1.6, 0.48, 0.22);
    M(new THREE.ConeGeometry(0.09, 0.4, 6).rotateX(Math.PI / 2), head, 0, 1.47, 0.95, 0.4);
    M(B(0.14, 0.16, 0.55), head, 0, 1.6, -0.38, -0.25);
    M(new THREE.ConeGeometry(0.09, 0.35, 6).rotateX(-Math.PI / 2), head, 0, 1.46, -0.73, -0.45);
    P(B(0.26, 0.09, 0.32), wrap, 0, 1.8, 0);
    for (const z of [-0.08, 0.08]) M(CY(0.03, 0.03, 0.27, 6).rotateY(Math.PI / 2), '#e8b857', 0, 1.62, z);
    muzzleZ = 1.0; muzzleY = 1.35;
    weaponGrips.pickaxe = { r: new THREE.Vector3(0, 0.04, 0), l: null };
  } else if (model === 'shotgun') {
    const accent = RARITY_ACCENT.rare, wood = '#7b5636';
    M(B(0.17, 0.24, 0.7), steel, 0, 0, 0.15); // receiver
    M(CY(0.065, 0.065, 1.32, 12), steel, 0, 0.04, 1.0); // barrel
    M(CY(0.05, 0.05, 1.0, 10), black, 0, -0.1, 0.9); // magazine tube
    P(B(0.2, 0.16, 0.44), wood, 0, -0.12, 0.96); // pump
    for (let i = 0; i < 4; i++) P(B(0.205, 0.02, 0.03), shade(wood, 0.6), 0, -0.12 + 0.0, 0.8 + i * 0.1);
    P(B(0.15, 0.3, 0.7), wood, 0, -0.06, -0.55, 0.08); // stock
    P(B(0.16, 0.32, 0.06), black, 0, -0.08, -0.9, 0.08);
    P(B(0.12, 0.3, 0.14), wood, 0, -0.25, 0, -0.2); // grip
    P(B(0.035, 0.03, 0.2), black, 0, -0.16, 0.12);
    M(CY(0.07, 0.07, 0.06, 12), accent, 0, 0.04, 1.4); // rarity band
    M(CY(0.07, 0.07, 0.06, 12), accent, 0, 0.04, 0.62);
    for (let i = 0; i < 4; i++) M(CY(0.028, 0.028, 0.12, 8).rotateX(Math.PI / 2), '#c4453a', 0.1, 0.02, -0.05 + i * 0.075); // shells on the side
    M(B(0.03, 0.04, 0.03), bright, 0, 0.12, 1.62); // bead sight
    muzzleZ = 1.68; muzzleY = 0.04;
    weaponGrips.shotgun = { r: new THREE.Vector3(0, -0.26, 0), l: new THREE.Vector3(0, -0.12, 0.95) };
  } else if (model === 'medkit') {
    const white = stdMat('#eef0e8', 0.55), red = stdMat('#d8443c', 0.5), strap = stdMat('#3b4a40', 0.8);
    add(B(0.52, 0.36, 0.22), white, 0, 0.18, 0);
    for (const z of [0.115, -0.115]) {
      add(B(0.09, 0.24, 0.02), red, 0, 0.18, z);
      add(B(0.24, 0.09, 0.02), red, 0, 0.18, z);
    }
    add(B(0.26, 0.05, 0.07), strap, 0, 0.39, 0);
    add(B(0.54, 0.04, 0.24), red, 0, 0.02, 0);
    muzzleY = 0.2;
    weaponGrips.medkit = { r: new THREE.Vector3(-0.24, 0.12, 0), l: new THREE.Vector3(0.24, 0.16, 0) };
  } else if (model === 'bandage') {
    const cloth = stdMat('#f0e8d2', 0.9), tape = stdMat('#cfa37a', 0.8);
    add(new THREE.CylinderGeometry(0.12, 0.12, 0.22, 12).rotateZ(Math.PI / 2), cloth, 0, 0.12, 0);
    add(new THREE.CylinderGeometry(0.123, 0.123, 0.06, 12).rotateZ(Math.PI / 2), tape, 0, 0.12, 0);
    add(B(0.2, 0.02, 0.34), cloth, 0, 0.0, 0.2, 0.25);
    muzzleY = 0.12;
    weaponGrips.bandage = { r: new THREE.Vector3(-0.1, 0.08, 0), l: new THREE.Vector3(0.1, 0.12, 0.08) };
  } else if (model === 'minishield' || model === 'shieldpot') {
    const big = model === 'shieldpot';
    const cap = stdMat('#e8eef2', 0.35, 0.4);
    const band = stdMat(big ? '#2a5fb0' : '#3f8fd0', 0.5, 0.2);
    if (big) {
      add(new THREE.SphereGeometry(0.19, 14, 10).scale(1, 1.15, 1), potionGlass, 0, 0.2, 0);
      add(new THREE.CylinderGeometry(0.05, 0.08, 0.16, 10), potionGlass, 0, 0.44, 0);
      add(new THREE.CylinderGeometry(0.065, 0.065, 0.07, 10), cap, 0, 0.55, 0);
      add(new THREE.CylinderGeometry(0.195, 0.195, 0.05, 14), band, 0, 0.2, 0);
    } else {
      add(new THREE.CylinderGeometry(0.1, 0.11, 0.24, 12), potionGlass, 0, 0.12, 0);
      add(new THREE.CylinderGeometry(0.045, 0.07, 0.08, 10), potionGlass, 0, 0.28, 0);
      add(new THREE.CylinderGeometry(0.052, 0.052, 0.05, 10), cap, 0, 0.34, 0);
      add(new THREE.CylinderGeometry(0.112, 0.112, 0.04, 12), band, 0, 0.1, 0);
    }
    muzzleY = big ? 0.5 : 0.3;
    weaponGrips[model] = { r: new THREE.Vector3(-0.06, big ? 0.16 : 0.1, -0.06), l: null };
  }
  if (metalParts.length) group.add(new THREE.Mesh(bakeParts(metalParts), gunMetalMaterial));
  if (matteParts.length) group.add(new THREE.Mesh(bakeParts(matteParts), gunMatteMaterial));
  if (['medkit', 'bandage', 'minishield', 'shieldpot'].includes(model)) {
    // our characters are chunky (3.4 units tall): scale heals up so they read in the hand
    const S = 1.65;
    group.scale.setScalar(S);
    weaponGrips[model].r.multiplyScalar(S);
    if (weaponGrips[model].l) weaponGrips[model].l.multiplyScalar(S);
  }
  const muzzle = new THREE.Object3D();
  muzzle.name = 'muzzle';
  muzzle.position.set(0, muzzleY, muzzleZ);
  group.add(muzzle);
  const flash = new THREE.Group();
  flash.name = 'flash';
  flash.position.copy(muzzle.position);
  flash.add(new THREE.Mesh(flashCone, flashMaterial), new THREE.Mesh(flashStar, flashMaterial));
  flash.visible = false;
  group.add(flash);
  return group;
}
const getWeaponModel = (model) => {
  if (!weaponProtos[model]) weaponProtos[model] = buildWeaponProto(model);
  return weaponProtos[model].clone();
};

/* =====================================================================
   Rigged characters (hips → legs, spine → head / arms / weapon)
   ===================================================================== */
/* Body proportions follow the player model ("Adventurer", Quaternius, CC0 — public/models/adventurer.glb),
   measured from its bind pose (model units) and scaled by MODEL_SCALE to game units. The procedural rig below
   is sized like the model, animates as before, and its pose is copied onto the model's skeleton every frame. */
const MODEL_SCALE = 1.78;
const LEG_UP = 0.433 * MODEL_SCALE, LEG_LOW = 0.51 * MODEL_SCALE, FOOT = 0.023 * MODEL_SCALE, HIP_REST = LEG_UP + LEG_LOW + FOOT;
const ARM_UP = 0.181 * MODEL_SCALE, ARM_LOW = 0.234 * MODEL_SCALE; // the arm IK places the wrist; see placeSkinHands
const PALM_LEN = 0.118 * MODEL_SCALE, PALM_IN = 0.036 * MODEL_SCALE; // wrist → where the closed fist holds a grip (along the hand, towards the palm)
const MODEL_HIP_Z = 0.045;
const HIP_SIDE = 0.121 * MODEL_SCALE, SPINE_UP = 0.035 * MODEL_SCALE, HEAD_UP = 0.588 * MODEL_SCALE;
const SHOULDER = new THREE.Vector3(0.153 * MODEL_SCALE, 0.433 * MODEL_SCALE, 0.015 * MODEL_SCALE);
const AIM_PIVOT_Y = 0.39 * MODEL_SCALE;
const HAND_REACH = 0.72; // weapons are held closer to the body than before: the model's arms are short
const WEAPON_HELD_SCALE = 0.82;
const GLIDER_Y = 3.38; // glider handles above the feet (hands reach up to them)
const DOWN = new THREE.Vector3(0, -1, 0);
const cg = {
  pelvis: new THREE.BoxGeometry(0.8, 0.34, 0.5),
  thigh: new THREE.CylinderGeometry(0.235, 0.2, LEG_UP, 12).translate(0, -LEG_UP / 2, 0),
  shin: new THREE.CylinderGeometry(0.195, 0.16, LEG_LOW, 12).translate(0, -LEG_LOW / 2, 0),
  torso: new THREE.CapsuleGeometry(0.37, 0.5, 6, 14).scale(1.0, 1, 0.7),
  neck: new THREE.CylinderGeometry(0.14, 0.16, 0.22, 10),
  skull: new THREE.SphereGeometry(0.33, 18, 14).scale(1, 1.08, 1),
  upperArm: new THREE.CylinderGeometry(0.16, 0.135, ARM_UP, 12).translate(0, -ARM_UP / 2, 0),
  foreArm: new THREE.CylinderGeometry(0.13, 0.105, ARM_LOW, 10).translate(0, -ARM_LOW / 2, 0),
  hitBody: new THREE.CylinderGeometry(0.7, 0.7, 3.2, 8),
  hitHead: new THREE.SphereGeometry(0.5, 8, 6),
};
const visorMaterial = new THREE.MeshStandardMaterial({ color: '#23403f', emissive: '#4fd0c0', emissiveIntensity: 0.7, roughness: 0.2, metalness: 0.5 });
const hitMaterial = new THREE.MeshBasicMaterial({ visible: false });
const blobGeometry = new THREE.CircleGeometry(0.95, 16).rotateX(-Math.PI / 2);
const blobMaterial = new THREE.MeshBasicMaterial({ color: '#0a120c', transparent: true, opacity: 0.34, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
// every character part is baked into a few vertex-coloured meshes (one per bone) sharing this material:
// lots of detail, very few draw calls
const characterMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.04 });
const _bakeMatrix = new THREE.Matrix4(), _bakeEuler = new THREE.Euler(), _bakeQuat = new THREE.Quaternion(), _bakeScale = new THREE.Vector3(), _bakePos = new THREE.Vector3();
/** parts: [geometry, color, x, y, z, rx, ry, rz, sx, sy, sz] → one merged, vertex-coloured geometry */
function bakeParts(parts) {
  const color = new THREE.Color();
  const geometries = parts.map(([source, hex, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1]) => {
    const geometry = (source.index ? source.toNonIndexed() : source.clone());
    geometry.deleteAttribute('uv');
    _bakeMatrix.compose(_bakePos.set(x, y, z), _bakeQuat.setFromEuler(_bakeEuler.set(rx, ry, rz)), _bakeScale.set(sx, sy, sz));
    geometry.applyMatrix4(_bakeMatrix);
    color.set(hex);
    const count = geometry.attributes.position.count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) { colors[i * 3] = color.r; colors[i * 3 + 1] = color.g; colors[i * 3 + 2] = color.b; }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geometry;
  });
  return mergeGeometries(geometries);
}
const shade = (hex, k) => `#${new THREE.Color(hex).multiplyScalar(k).getHexString()}`;
/* Everyday "default" outfits in the spirit of the early battle-royale look: tees, hoodies, jackets,
   jeans and sneakers, bare hands, real haircuts. Every outfit is just data; bakeCharacter turns it into meshes. */
const DEFAULT_SKINS = [
  { top: 'tee', topC: '#2f6db5', topC2: '#f2f2f2', legs: 'jeans', legC: '#3b4f72', shoes: 'sneakers', shoeC: '#d9433a', skin: '#e2b08a', hair: 'sidepart', hairC: '#4a2f1e' },
  { top: 'hoodie', topC: '#d0573a', topC2: '#f4e9d8', legs: 'joggers', legC: '#3a3d44', shoes: 'sneakers', shoeC: '#f0f0f0', skin: '#8d5a3b', hair: 'buzz', hairC: '#1d1410' },
  { top: 'jacket', topC: '#3e4b3a', topC2: '#d9c9a3', legs: 'cargo', legC: '#6b6b4e', shoes: 'boots', shoeC: '#5a3c26', skin: '#f0c7a2', hair: 'ponytail', hairC: '#b5793e' },
  { top: 'sweater', topC: '#7b3f6e', topC2: '#f2c94c', legs: 'jeans', legC: '#2e3b55', shoes: 'sneakers', shoeC: '#2b2b2b', skin: '#c68a5f', hair: 'curly', hairC: '#24180f', head: 'headband', headC: '#f2c94c' },
  { top: 'vest', topC: '#e0a13a', topC2: '#5b7fa6', legs: 'cargo', legC: '#4b4a3e', shoes: 'boots', shoeC: '#3d2d22', skin: '#e8bd98', hair: 'crop', hairC: '#6a4a2a', beard: true },
  { top: 'tee', topC: '#2c9a7a', topC2: '#ffd34d', legs: 'joggers', legC: '#24303a', shoes: 'sneakers', shoeC: '#ffd34d', skin: '#6e4530', hair: 'bun', hairC: '#120c08', head: 'none' },
  { top: 'hoodie', topC: '#4a4f9a', topC2: '#e9e9f5', legs: 'jeans', legC: '#33405e', shoes: 'sneakers', shoeC: '#e9e9f5', skin: '#f2cba8', hair: 'crop', hairC: '#d8b26a', head: 'beanie', headC: '#c74a3a' },
  { top: 'jacket', topC: '#8a2e2e', topC2: '#2b2b2b', legs: 'jeans', legC: '#262b35', shoes: 'boots', shoeC: '#2b211b', skin: '#b67b52', hair: 'sidepart', hairC: '#1d1410', beard: true },
  { top: 'sweater', topC: '#3f7d5a', topC2: '#efe6d0', legs: 'cargo', legC: '#806a4c', shoes: 'sneakers', shoeC: '#efe6d0', skin: '#dcaa82', hair: 'ponytail', hairC: '#2a1c12', head: 'cap', headC: '#2f6db5' },
  { top: 'tee', topC: '#e9e4d8', topC2: '#d0573a', legs: 'cargo', legC: '#4e5a3f', shoes: 'boots', shoeC: '#5a3c26', skin: '#9a6644', hair: 'buzz', hairC: '#1d1410', head: 'cap', headC: '#3e4b3a' },
  { top: 'vest', topC: '#2f3e4f', topC2: '#c9583f', legs: 'joggers', legC: '#5c5c66', shoes: 'sneakers', shoeC: '#c9583f', skin: '#f0c7a2', hair: 'bun', hairC: '#7a3b22' },
  { top: 'hoodie', topC: '#6a7a3e', topC2: '#efe6d0', legs: 'cargo', legC: '#3b3a33', shoes: 'boots', shoeC: '#3d2d22', skin: '#d6a07a', hair: 'curly', hairC: '#5a3a24', beard: true },
];
const characterParts = new Map(); // outfit → baked geometries, shared by everyone wearing it

function bakeCharacter(outfit) {
  const key = JSON.stringify(outfit);
  if (characterParts.has(key)) return characterParts.get(key);
  const o = { head: 'none', beard: false, ...outfit };
  const c = {
    top: o.topC, top2: o.topC2, topDark: shade(o.topC, 0.72), legs: o.legC, legsDark: shade(o.legC, 0.72), legsLight: shade(o.legC, 1.25),
    skin: o.skin, skinDark: shade(o.skin, 0.8), shoe: o.shoeC, sole: o.shoes === 'boots' ? '#1f1a16' : '#f4f2ea', lace: o.shoes === 'boots' ? '#c8a26a' : '#f4f2ea',
    hair: o.hairC, eye: '#fbfaf4', pupil: '#2a2420', iris: '#5a3c28', brow: shade(o.hairC, 0.85), lips: shade(o.skin, 0.62),
    belt: '#2c241e', metal: '#c9c1a4', white: '#f2f0e8',
  };
  const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const S = (r, ws = 12, hs = 9) => new THREE.SphereGeometry(r, ws, hs);
  const C = (rt, rb, h, seg = 12) => new THREE.CylinderGeometry(rt, rb, h, seg);
  const cap = (r, frac = 0.5, ws = 18) => new THREE.SphereGeometry(r, ws, 10, 0, TAU, 0, Math.PI * frac);
  const out = { style: o.head };
  const longSleeves = o.top !== 'tee' && o.top !== 'vest';

  // --- legs: jeans (belt, rolled cuffs), cargo pants (side pockets), joggers (elastic cuffs) ---
  const hips = [[B(0.78, 0.34, 0.48), c.legs]];
  if (o.legs !== 'joggers') hips.push([B(0.8, 0.09, 0.5), c.belt, 0, 0.13, 0], [B(0.13, 0.09, 0.03), c.metal, 0, 0.13, 0.255]);
  else hips.push([B(0.8, 0.08, 0.5), c.legsDark, 0, 0.14, 0]);
  out.hips = bakeParts(hips);
  out.thigh = [-1, 1].map((side) => {
    const parts = [[new THREE.CylinderGeometry(0.225, o.legs === 'joggers' ? 0.17 : 0.19, LEG_UP, 12).translate(0, -LEG_UP / 2, 0), c.legs]];
    if (o.legs === 'cargo') parts.push([B(0.08, 0.26, 0.24), c.legsDark, side * 0.2, -0.44, 0.01], [B(0.09, 0.05, 0.25), c.legsDark, side * 0.2, -0.3, 0.01]);
    if (o.legs === 'jeans') parts.push([B(0.02, LEG_UP * 0.9, 0.02), c.legsLight, side * 0.205, -LEG_UP / 2, 0]); // outer seam
    return bakeParts(parts);
  });
  const shin = [[new THREE.CylinderGeometry(o.legs === 'joggers' ? 0.17 : 0.19, o.legs === 'joggers' ? 0.13 : 0.165, LEG_LOW, 12).translate(0, -LEG_LOW / 2, 0), c.legs]];
  if (o.legs === 'jeans') shin.push([C(0.18, 0.18, 0.1, 12), c.legsLight, 0, -LEG_LOW + 0.12, 0]); // rolled cuff
  if (o.legs === 'joggers') shin.push([C(0.14, 0.14, 0.1, 12), c.legsDark, 0, -LEG_LOW + 0.1, 0]);
  if (o.shoes === 'boots') {
    shin.push(
      [C(0.19, 0.2, 0.28, 12), c.shoe, 0, -LEG_LOW + 0.05, 0.02],
      [B(0.34, 0.26, 0.56), c.shoe, 0, -LEG_LOW - 0.04, 0.1],
      [B(0.36, 0.08, 0.6), c.sole, 0, -LEG_LOW - 0.17, 0.1],
      [B(0.05, 0.22, 0.03), c.lace, 0, -LEG_LOW + 0.04, 0.2],
    );
  } else {
    shin.push(
      [B(0.32, 0.22, 0.52), c.shoe, 0, -LEG_LOW - 0.05, 0.1],
      [S(0.16, 12, 8), c.shoe, 0, -LEG_LOW - 0.06, 0.33, 0, 0, 0, 1, 0.7, 1],
      [B(0.34, 0.09, 0.62), c.sole, 0, -LEG_LOW - 0.17, 0.11],
      [B(0.14, 0.04, 0.2), c.lace, 0, -LEG_LOW + 0.07, 0.2, 0.35],
      [B(0.33, 0.05, 0.06), c.sole, 0, -LEG_LOW - 0.04, -0.16], // heel tab
    );
  }
  out.shin = bakeParts(shin);

  // --- upper body ---
  const spine = [
    [new THREE.CapsuleGeometry(0.36, 0.48, 6, 16).scale(1, 1, 0.66), c.top, 0, 0.6, 0],
    [cg.neck, c.skin, 0, 1.12, 0],
    [S(0.165, 12, 8), longSleeves ? c.top : c.top, -0.5, 1.03, 0, 0, 0, 0, 1.05, 0.85, 1.05],
    [S(0.165, 12, 8), longSleeves ? c.top : c.top, 0.5, 1.03, 0, 0, 0, 0, 1.05, 0.85, 1.05],
  ];
  if (o.top === 'tee') {
    spine.push(
      [C(0.17, 0.2, 0.06, 14), c.topDark, 0, 1.03, 0.01], // crew neck
      [B(0.42, 0.2, 0.04), c.top2, 0, 0.78, 0.245], // chest print
      [B(0.2, 0.08, 0.042), c.topDark, 0, 0.78, 0.25],
      [B(0.74, 0.07, 0.5), c.topDark, 0, 0.18, 0], // hem
    );
  } else if (o.top === 'hoodie') {
    spine.push(
      [new THREE.TorusGeometry(0.22, 0.09, 8, 16).rotateX(Math.PI / 2 - 0.4), c.topDark, 0, 1.05, -0.09], // hood down
      [B(0.46, 0.22, 0.05), c.topDark, 0, 0.36, 0.24], // pouch pocket
      [B(0.025, 0.2, 0.025), c.top2, -0.07, 0.9, 0.25], // drawstrings
      [B(0.025, 0.2, 0.025), c.top2, 0.07, 0.9, 0.25],
      [B(0.22, 0.1, 0.04), c.top2, 0, 0.7, 0.25], // small logo
      [B(0.75, 0.09, 0.51), c.topDark, 0, 0.18, 0],
    );
  } else if (o.top === 'jacket') {
    spine.push(
      [B(0.2, 0.62, 0.05), c.top2, 0, 0.66, 0.235], // shirt under the open jacket
      [B(0.05, 0.62, 0.05), c.topDark, -0.11, 0.66, 0.245],
      [B(0.05, 0.62, 0.05), c.topDark, 0.11, 0.66, 0.245],
      [B(0.16, 0.2, 0.05), c.topDark, -0.17, 1.0, 0.2, 0.3, 0, -0.35], // collar flaps
      [B(0.16, 0.2, 0.05), c.topDark, 0.17, 1.0, 0.2, 0.3, 0, 0.35],
      [B(0.14, 0.1, 0.05), c.topDark, -0.24, 0.4, 0.23], // pockets
      [B(0.14, 0.1, 0.05), c.topDark, 0.24, 0.4, 0.23],
    );
  } else if (o.top === 'sweater') {
    spine.push(
      [C(0.18, 0.21, 0.09, 14), c.topDark, 0, 1.03, 0.01],
      [B(0.75, 0.12, 0.51), c.top2, 0, 0.82, 0], // chest band
      [B(0.75, 0.04, 0.51), c.topDark, 0, 0.74, 0],
      [B(0.75, 0.1, 0.51), c.topDark, 0, 0.19, 0], // ribbed hem
    );
  } else {
    // puffer vest over a long-sleeve top (top2)
    spine.push(
      [C(0.19, 0.22, 0.14, 14), c.top, 0, 1.02, 0.0],
      [B(0.035, 0.66, 0.03), c.metal, 0, 0.64, 0.255],
      [new THREE.CapsuleGeometry(0.375, 0.02, 4, 16).scale(1, 0.18, 0.69), c.topDark, 0, 0.42, 0], // quilting
      [new THREE.CapsuleGeometry(0.375, 0.02, 4, 16).scale(1, 0.18, 0.69), c.topDark, 0, 0.66, 0],
      [new THREE.CapsuleGeometry(0.375, 0.02, 4, 16).scale(1, 0.18, 0.69), c.topDark, 0, 0.9, 0],
    );
  }
  out.spine = bakeParts(spine);

  // --- head: face, ears, hair, beard, headwear ---
  const head = [
    [cg.skull, c.skin, 0, 0.28, 0],
    [S(0.07, 8, 6), c.skin, -0.32, 0.27, 0, 0, 0, 0, 0.6, 1, 1],
    [S(0.07, 8, 6), c.skin, 0.32, 0.27, 0, 0, 0, 0, 0.6, 1, 1],
    [S(0.064, 10, 8), c.eye, -0.115, 0.31, 0.272, 0, 0, 0, 1, 0.95, 0.7],
    [S(0.064, 10, 8), c.eye, 0.115, 0.31, 0.272, 0, 0, 0, 1, 0.95, 0.7],
    [S(0.038, 8, 6), c.iris, -0.112, 0.307, 0.31],
    [S(0.038, 8, 6), c.iris, 0.112, 0.307, 0.31],
    [S(0.02, 6, 4), c.pupil, -0.112, 0.307, 0.343],
    [S(0.02, 6, 4), c.pupil, 0.112, 0.307, 0.343],
    [B(0.14, 0.035, 0.04), c.brow, -0.12, 0.395, 0.3, 0, 0, -0.1],
    [B(0.14, 0.035, 0.04), c.brow, 0.12, 0.395, 0.3, 0, 0, 0.1],
    [B(0.075, 0.12, 0.08), c.skinDark, 0, 0.245, 0.325, -0.15],
    [B(0.15, 0.03, 0.03), c.lips, 0, 0.15, 0.305],
  ];
  if (o.beard) head.push([B(0.5, 0.2, 0.2), c.hair, 0, 0.11, 0.17], [B(0.2, 0.05, 0.05), c.hair, 0, 0.19, 0.31]);
  const hairCap = (frac, r = 0.355) => [cap(r, frac), c.hair, 0, 0.3, -0.015];
  if (o.hair === 'buzz') head.push([cap(0.338, 0.42), c.hair, 0, 0.3, 0]);
  else if (o.hair === 'crop') head.push(hairCap(0.47), [B(0.46, 0.09, 0.14), c.hair, 0, 0.5, 0.25, 0.4]);
  else if (o.hair === 'sidepart') head.push(hairCap(0.5), [B(0.42, 0.13, 0.18), c.hair, 0.06, 0.52, 0.24, 0.45, 0, -0.18], [B(0.6, 0.26, 0.3), c.hair, 0, 0.26, -0.17]);
  else if (o.hair === 'bun') head.push(hairCap(0.5), [S(0.14, 10, 8), c.hair, 0, 0.62, -0.18], [B(0.6, 0.28, 0.3), c.hair, 0, 0.24, -0.16]);
  else if (o.hair === 'ponytail') head.push(hairCap(0.52), [C(0.07, 0.04, 0.5, 8), c.hair, 0, 0.18, -0.36, 0.35], [B(0.6, 0.28, 0.28), c.hair, 0, 0.25, -0.17]);
  else if (o.hair === 'curly') {
    head.push(hairCap(0.5, 0.37));
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * TAU;
      head.push([S(0.12, 8, 6), c.hair, Math.cos(a) * 0.24, 0.55 + Math.sin(i * 2.1) * 0.04, Math.sin(a) * 0.22 - 0.03]);
    }
  }
  if (o.head === 'cap') head.push([cap(0.37, 0.5), o.headC, 0, 0.33, 0], [B(0.42, 0.04, 0.32), shade(o.headC, 0.8), 0, 0.37, 0.4, -0.1], [S(0.04, 6, 4), shade(o.headC, 0.8), 0, 0.7, 0]);
  if (o.head === 'beanie') head.push([cap(0.37, 0.5), o.headC, 0, 0.37, 0, 0, 0, 0, 1, 1.12, 1], [C(0.375, 0.375, 0.13, 16), shade(o.headC, 0.78), 0, 0.43, 0]);
  if (o.head === 'headband') head.push([C(0.345, 0.345, 0.08, 18), o.headC, 0, 0.47, 0]);
  out.head = bakeParts(head);

  // --- arms: long sleeves, or short sleeves and bare forearms; bare hands ---
  out.upperArm = bakeParts(longSleeves
    ? [[cg.upperArm, c.top]]
    : o.top === 'vest'
      ? [[cg.upperArm, c.top2]]
      : [[new THREE.CylinderGeometry(0.165, 0.15, 0.3, 12).translate(0, -0.15, 0), c.top], [new THREE.CylinderGeometry(0.14, 0.13, ARM_UP - 0.25, 10).translate(0, -0.25 - (ARM_UP - 0.25) / 2, 0), c.skin]]);
  out.lowerArm = [-1, 1].map((side) => {
    const sleeve = longSleeves ? c.top : o.top === 'vest' ? c.top2 : c.skin;
    const parts = [[cg.foreArm, sleeve]];
    if (sleeve !== c.skin) parts.push([C(0.12, 0.125, 0.09, 10), shade(sleeve, 0.78), 0, -ARM_LOW + 0.06, 0]);
    parts.push(
      [S(0.105, 10, 8), c.skin, 0, -ARM_LOW - 0.06, 0.02, 0, 0, 0, 0.95, 1.15, 0.8],
      [B(0.17, 0.1, 0.17), c.skin, 0, -ARM_LOW - 0.15, 0.04, 0.3], // fingers
      [B(0.06, 0.11, 0.06), c.skin, -side * 0.1, -ARM_LOW - 0.07, 0.08], // thumb
    );
    return bakeParts(parts);
  });
  characterParts.set(key, out);
  return out;
}

/* =====================================================================
   Player model: "Adventurer" by Quaternius (CC0), public/models/adventurer.glb.
   Each character gets its own copy; every frame the pose of the procedural rig (hips, legs, spine, head, arms)
   is copied onto the model's skeleton, so all the existing animation — running, aiming, reloading, pickaxe,
   gliding, crouching — drives the model.
   ===================================================================== */
const allCharacters = [];
let playerModel = null, playerModelFailed = false;
const PLAYER_MODEL_URL = './models/adventurer.glb';
const UP = new THREE.Vector3(0, 1, 0);
// rig part → model bone. side 0 is the right side (the rig's arms[0] / legs[0] sit at -x)
// (three.js drops the dots from node names: "UpperArm.R" arrives as "UpperArmR")
const SKIN_ROLES = {
  Body: 'hips', Abdomen: 'spine', Head: 'head',
  UpperArmR: 'upper0', LowerArmR: 'lower0', UpperArmL: 'upper1', LowerArmL: 'lower1',
  UpperLegR: 'thigh0', LowerLegR: 'shin0', UpperLegL: 'thigh1', LowerLegL: 'shin1',
  FootR: 'foot0', FootL: 'foot1', WristR: 'wrist0', WristL: 'wrist1',
};
const boneKey = (name) => name.replace(/[.\s]/g, '');
// a few outfit colours so twenty copies of the same figure can be told apart (variant 0 = the original)
const OUTFIT_VARIANTS = [
  null,
  { Green: '#3f6fb3', LightGreen: '#79a6e0', Brown: '#4a4f5c' },
  { Green: '#b0493a', LightGreen: '#e08a6a', Brown: '#5a4636' },
  { Green: '#7a4fb0', LightGreen: '#b18be0', Brown: '#3c3a48' },
  { Green: '#c9962e', LightGreen: '#ecc66a', Brown: '#5b4a33' },
  { Green: '#2f8f86', LightGreen: '#69c9be', Brown: '#3f4a48' },
  { Green: '#5d6b3a', LightGreen: '#97a85e', Brown: '#4b3b2a' },
  { Green: '#a33f78', LightGreen: '#df7fb4', Brown: '#463848' },
];
const variantMaterials = new Map();

function preparePlayerModel(scene, animations = []) {
  let skinned = null;
  scene.traverse((o) => { if (o.isSkinnedMesh && !skinned) skinned = o; });
  if (!skinned) throw new Error('no skinned mesh in the player model');
  scene.updateMatrixWorld(true);
  const bones = skinned.skeleton.bones;
  // bind pose (T-pose) of every bone in model space
  const bind = bones.map((bone, i) => new THREE.Matrix4().copy(skinned.bindMatrix).multiply(skinned.skeleton.boneInverses[i].clone().invert()));
  const index = new Map(bones.map((b, i) => [b, i]));
  const depth = (b) => { let d = 0; while (b.parent && index.has(b.parent)) { d++; b = b.parent; } return d; };
  const order = bones.map((b, i) => i).sort((a, b) => depth(bones[a]) - depth(bones[b]));
  const meta = bones.map((bone, i) => {
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
    bind[i].decompose(p, q, sc);
    const parent = index.has(bone.parent) ? index.get(bone.parent) : -1;
    const key = boneKey(bone.name);
    // how far each finger bone bends for a fist (radians). The first bone of each finger is the whole palm in this
    // model (12 of its 19 cm), so it barely bends; the two phalanges close round the grip.
    const finger = /^(Index|Middle|Ring|Pinky)([123])[LR]$/.exec(key), thumb = /^Thumb([123])[LR]$/.exec(key);
    const curl = finger ? [0.18, 1.5, 1.3][finger[2] - 1] : thumb ? [0.3, 0.55, 0.5][thumb[1] - 1] : 0;
    const fingerBone = /^(Index|Middle|Ring|Pinky|Thumb)\d[LR]$/.test(key);
    return { name: key, parent, restP: p, restQ: q, role: SKIN_ROLES[key] || null, curl, finger: fingerBone, side: key.endsWith('L') ? 1 : 0 };
  });
  // what lies above the root bone (the armature node), in model space
  const rootBone = bones[order[0]];
  const above = new THREE.Matrix4();
  if (rootBone.parent) above.copy(rootBone.parent.matrixWorld).premultiply(new THREE.Matrix4().copy(scene.matrixWorld).invert());
  const abovePos = new THREE.Vector3(), aboveQuat = new THREE.Quaternion();
  above.decompose(abovePos, aboveQuat, new THREE.Vector3());
  for (const m of meta) {
    const restDir = UP.clone().applyQuaternion(m.restQ);
    // rotation that brings the bone from the T-pose to the rig's rest pose (limbs hanging down, spine and head up)
    const target = /^(upper|lower|thigh|shin)/.test(m.role || '') ? DOWN : UP;
    m.align = m.role && m.role !== 'hips' && !m.role.startsWith('foot') && !m.role.startsWith('wrist') ? new THREE.Quaternion().setFromUnitVectors(restDir, target) : new THREE.Quaternion();
    if (m.parent >= 0) {
      const pm = meta[m.parent];
      m.localQ = pm.restQ.clone().invert().multiply(m.restQ);
      m.localP = m.restP.clone().sub(pm.restP).applyQuaternion(pm.restQ.clone().invert());
    }
    if (m.curl) m.handSide = m.name.endsWith('R') ? 0 : 1; // fingers: curled at run time, depending on what the hand does
  }
  // ankle offset from the shin bone (the feet are not children of the legs in this rig)
  for (const side of ['L', 'R']) {
    const shin = meta.find((m) => m.name === `LowerLeg${side}`), foot = meta.find((m) => m.name === `Foot${side}`);
    if (shin && foot) foot.fromShin = foot.restP.clone().sub(shin.restP).applyQuaternion(shin.restQ.clone().invert()), foot.shin = meta.indexOf(shin);
  }
  scene.traverse((o) => {
    if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
  });
  // Hand poses made by the model's artist: the closed fist of its "Idle_Sword" animation (right hand round a handle,
  // mirrored for the left) and the relaxed hands of "Idle". Fingers are posed from these instead of being bent by code.
  const gripCenter = [new THREE.Vector3(0, 0.118, -0.036), new THREE.Vector3(0, 0.118, -0.036)];
  const swordClip = THREE.AnimationClip.findByName(animations, 'Idle_Sword'), idleClip = THREE.AnimationClip.findByName(animations, 'Idle');
  if (swordClip && idleClip) {
    const mixer = new THREE.AnimationMixer(scene);
    const sample = (clip, t) => {
      mixer.stopAllAction();
      mixer.clipAction(clip).reset().play();
      mixer.setTime(t);
      return bones.map((b) => b.quaternion.clone());
    };
    const fist = sample(swordClip, 0.5), relax = sample(idleClip, 0.5);
    mixer.stopAllAction();
    meta.forEach((m, i) => {
      if (!m.finger) return;
      m.relax = relax[i];
      if (m.side === 0) m.fist = fist[i];
      else {
        // mirror the right fist: this rig's left/right bones mirror as (x, -y, -z, w)
        const r = meta.findIndex((x) => x.name === m.name.slice(0, -1) + 'R');
        const q = fist[r];
        m.fist = new THREE.Quaternion(q.x, -q.y, -q.z, q.w);
      }
    });
    // where a handle sits in that fist: middle of the loop the curled fingers make (wrist space, model units)
    for (let side = 0; side < 2; side++) {
      const S = side ? 'L' : 'R';
      const pts = [];
      for (const f of ['Index', 'Middle', 'Ring', 'Pinky']) {
        const pos = new THREE.Vector3(), rot = new THREE.Quaternion();
        for (let k = 1; k <= 4; k++) {
          const i = meta.findIndex((x) => x.name === `${f}${k}${S}`);
          if (i < 0) break;
          pos.add(meta[i].localP.clone().applyQuaternion(rot));
          if (k >= 2) pts.push(pos.clone());
          if (k === 2) pts.push(pos.clone().multiplyScalar(0.7)); // the palm side of the loop
          if (meta[i].fist) rot.multiply(meta[i].fist);
        }
      }
      if (pts.length) gripCenter[side].set(0, 0, 0).add(pts.reduce((a, b) => a.add(b), new THREE.Vector3()).divideScalar(pts.length));
    }
  }
  // forearm: rig orientation → bone orientation (align · rest), per side
  const forearmAlign = ['LowerArmR', 'LowerArmL'].map((n) => { const m = meta.find((x) => x.name === n); return m.align.clone().multiply(m.restQ); });
  return { scene, meta, order, boneNames: bones.map((b) => b.name), aboveQuat, abovePos, align: forearmAlign, gripCenter };
}

function variantMaterial(material, variant) {
  const colors = OUTFIT_VARIANTS[variant];
  if (!colors || !colors[material.name]) return material;
  const key = `${material.name}:${variant}`;
  if (!variantMaterials.has(key)) {
    const m = material.clone();
    m.color.set(colors[material.name]);
    variantMaterials.set(key, m);
  }
  return variantMaterials.get(key);
}

function dressCharacter(char) {
  if (char.userData.skin) return;
  const model = cloneSkinned(playerModel.scene);
  model.scale.setScalar(MODEL_SCALE);
  model.position.z = -MODEL_HIP_Z * MODEL_SCALE; // the model's hips and spine sit 4.5 cm forward of its origin: line them up with the rig
  const variant = char.userData.variant % OUTFIT_VARIANTS.length;
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.material = Array.isArray(o.material) ? o.material.map((m) => variantMaterial(m, variant)) : variantMaterial(o.material, variant);
  });
  const byName = new Map();
  model.traverse((o) => { if (o.isBone) byName.set(o.name, o); });
  char.add(model);
  char.userData.skin = { model, bones: playerModel.boneNames.map((n) => byName.get(n)), pos: playerModel.meta.map(() => new THREE.Vector3()), quat: playerModel.meta.map(() => new THREE.Quaternion()) };
  for (const part of char.userData.bakedParts) part.visible = false;
  driveSkin(char);
}

/** Shadows only for characters close to the camera (50 players). */
function setCharacterShadow(char, on) {
  const skin = char.userData.skin;
  if (!skin || skin.shadow === on) return;
  skin.shadow = on;
  skin.model.traverse((o) => { if (o.isMesh) o.castShadow = on; });
}

function showBakedFigure(char) {
  for (const part of char.userData.bakedParts) part.visible = true;
}

const skQ = {};
for (const k of ['hips', 'spine', 'head', 'upper0', 'lower0', 'upper1', 'lower1', 'thigh0', 'shin0', 'thigh1', 'shin1']) skQ[k] = new THREE.Quaternion();
const skTmpQ = new THREE.Quaternion(), skInvQ = new THREE.Quaternion(), skTmpV = new THREE.Vector3();
const skMount = new THREE.Quaternion(), skFwd = new THREE.Vector3(), skUp = new THREE.Vector3(), skSide = new THREE.Vector3();
const skFinger = new THREE.Vector3(), skPalm = new THREE.Vector3(), skX = new THREE.Vector3(), skZ = new THREE.Vector3(), skBasis = new THREE.Matrix4();
const skWrist = [new THREE.Quaternion(), new THREE.Quaternion()];
const skAxis = new THREE.Vector3(), skA = new THREE.Vector3(), skB = new THREE.Vector3(), skTwist = new THREE.Quaternion();
const AXIS_X = new THREE.Vector3(1, 0, 0), AXIS_Z = new THREE.Vector3(0, 0, 1);
let fingerCurlSign = 1;
const fingerAxis = new THREE.Vector3(1, 0, 0);
/**
 * Orientation of a hand (character space) from where its fingers point and which way its palm faces.
 * The model's hand bones run wrist → fingers along +Y with the palm on -Z (palms down in its T-pose: the artist's own
 * fist closes the fingers towards -Z).
 */
function handQuat(out, finger, palm) {
  skFinger.copy(finger).normalize();
  skZ.copy(palm).multiplyScalar(-1);
  skZ.addScaledVector(skFinger, -skZ.dot(skFinger));
  if (skZ.lengthSq() < 1e-6) skZ.set(0, 0, 1).addScaledVector(skFinger, -skFinger.z);
  skZ.normalize();
  skX.crossVectors(skFinger, skZ);
  skBasis.makeBasis(skX, skFinger, skZ);
  return out.setFromRotationMatrix(skBasis);
}
/** Where each hand's fingers point and its palm faces, for what it is doing. side 0 = right hand, 1 = left. */
function handTarget(rig, side, forearm, out) {
  const mode = side ? rig.handL : rig.handR;
  const s = side ? 1 : -1; // the left hand is on the character's +x side
  if (mode === 'glide') {
    // fists round the glider's upright handles, palms towards each other
    skA.set(s * 0.25, 0.15, 1);
    skPalm.set(-s, 0, 0);
    return handQuat(out, skA, skPalm);
  }
  if (mode === 'grip') {
    // a fist round the grip or handle: knuckles forward (square to the grip, whatever way the weapon is turned on it),
    // palm against its right side
    skB.set(0, 0, 1).addScaledVector(skUp, -skUp.z); // forward, at right angles to the grip axis
    if (skB.lengthSq() < 1e-4) skB.copy(skFwd);
    skB.normalize();
    skPalm.crossVectors(skUp, skB);
    return handQuat(out, skB, skPalm);
  }
  if (mode === 'pick') {
    // a fist round the pickaxe handle (both hands alike): knuckles the way the pick points, thumb up the handle
    skB.copy(skFwd).addScaledVector(skUp, -skFwd.dot(skUp));
    if (skB.lengthSq() < 1e-4) skB.set(0, 0, 1);
    skB.normalize();
    skPalm.crossVectors(skUp, skB).multiplyScalar(-s);
    return handQuat(out, skB, skPalm);
  }
  if (mode === 'fore') {
    // under the barrel, palm up, fingers wrapping round towards the right side
    skA.copy(skSide).multiplyScalar(-0.85).addScaledVector(skFwd, 0.55);
    skPalm.copy(skUp);
    return handQuat(out, skA, skPalm);
  }
  if (mode === 'side') {
    // holding an item from both sides, palms towards it
    skA.copy(skFwd).addScaledVector(skUp, -0.2);
    skPalm.copy(skSide).multiplyScalar(-s);
    return handQuat(out, skA, skPalm);
  }
  // relaxed: hand follows the forearm, palm towards the thigh
  skA.set(0, 1, 0).applyQuaternion(forearm);
  skPalm.set(-s, 0, -0.15);
  return handQuat(out, skA, skPalm);
}

function skinFrames(rig) {
  skQ.hips.copy(rig.hips.quaternion);
  skQ.spine.copy(skQ.hips).multiply(rig.spine.quaternion);
  // the held weapon's frame, in character space
  skMount.copy(skQ.spine).multiply(rig.aimPivot.quaternion).multiply(rig.mount.quaternion);
  skFwd.copy(AXIS_Z).applyQuaternion(skMount);
  skUp.set(0, 1, 0).applyQuaternion(skMount);
  skSide.copy(AXIS_X).applyQuaternion(skMount);
}
const skSpineInv = new THREE.Quaternion(), skOffset = new THREE.Vector3();
/**
 * Before the arm IK: decide each holding hand's orientation, then move the IK target from the grip to where the wrist
 * must be so that the middle of the palm — not the wrist — closes round the grip.
 */
function placeSkinHands(char, targetR, targetL) {
  const { rig } = char.userData;
  skinFrames(rig);
  rig.handGoal ||= [new THREE.Quaternion(), new THREE.Quaternion()];
  skSpineInv.copy(skQ.spine).invert();
  for (let side = 0; side < 2; side++) {
    if ((side ? rig.handL : rig.handR) === 'relaxed') continue;
    handTarget(rig, side, null, rig.handGoal[side]);
    skOffset.copy(playerModel.gripCenter[side]).multiplyScalar(MODEL_SCALE).applyQuaternion(rig.handGoal[side]).applyQuaternion(skSpineInv);
    (side ? targetL : targetR).sub(skOffset);
  }
}

/** Copy the rig's pose onto the model's skeleton (all in the character's own space, model units). */
function driveSkin(char, dt = 1 / 60) {
  const { rig } = char.userData;
  const { meta, order, aboveQuat, abovePos } = playerModel;
  const { bones, pos, quat } = char.userData.skin;
  skQ.hips.copy(rig.hips.quaternion);
  skQ.spine.copy(skQ.hips).multiply(rig.spine.quaternion);
  skQ.head.copy(skQ.spine).multiply(rig.head.quaternion);
  for (let i = 0; i < 2; i++) {
    skQ[`thigh${i}`].copy(skQ.hips).multiply(rig.legs[i].thigh.quaternion);
    skQ[`shin${i}`].copy(skQ[`thigh${i}`]).multiply(rig.legs[i].shin.quaternion);
    skQ[`upper${i}`].copy(skQ.spine).multiply(rig.arms[i].upper.quaternion);
    skQ[`lower${i}`].copy(skQ[`upper${i}`]).multiply(rig.arms[i].lower.quaternion);
  }
  const lift = (rig.hips.position.y - HIP_REST) / MODEL_SCALE;
  skinFrames(rig);
  const skin = char.userData.skin;
  const blend = 1 - Math.exp(-22 * dt);
  for (let side = 0; side < 2; side++) {
    if ((side ? rig.handL : rig.handR) !== 'relaxed' && rig.handGoal) skWrist[side].copy(rig.handGoal[side]);
    else {
      // a free hand follows its forearm (same direction as the model's forearm will get)
      skTmpQ.copy(skQ[`lower${side}`]).multiply(playerModel.align[side]);
      handTarget(rig, side, skTmpQ, skWrist[side]);
    }
    if (!skin.hand) skin.hand = [skWrist[0].clone(), skWrist[1].clone()];
    skin.hand[side].slerp(skWrist[side], skin.handInit ? blend : 1);
  }
  skin.handInit = true;
  for (const i of order) {
    const m = meta[i];
    const p = pos[i], q = quat[i];
    if (m.parent < 0) {
      // root bone: back to its bind pose
      q.copy(m.restQ);
      p.copy(m.restP);
      skInvQ.copy(aboveQuat).invert();
      bones[i].quaternion.copy(skInvQ).multiply(q);
      bones[i].position.copy(skTmpV.copy(p).sub(abovePos).applyQuaternion(skInvQ));
      continue;
    }
    const pp = pos[m.parent], pq = quat[m.parent];
    if (m.role === 'hips') {
      q.copy(skQ.hips).multiply(m.restQ);
      p.copy(m.restP);
      p.y += lift;
    } else if (m.role && m.role.startsWith('foot')) {
      // the ankle sits at the end of the shin; the foot stays level
      const shin = m.shin;
      p.copy(m.fromShin).applyQuaternion(quat[shin]).add(pos[shin]);
      q.copy(skQ.hips).multiply(skTwist.setFromAxisAngle(AXIS_X, rig.legs[m.side].foot || 0)).multiply(m.restQ);
    } else if (m.finger && m.fist) {
      // fingers: the artist's fist round a grip, or the artist's relaxed hand when free
      const mode = m.side ? rig.handL : rig.handR;
      q.copy(pq).multiply(mode === 'relaxed' ? m.relax : m.fist);
      p.copy(m.localP).applyQuaternion(pq).add(pp);
    } else if (m.curl) {
      const mode = m.handSide ? rig.handL : rig.handR;
      skTwist.setFromAxisAngle(fingerAxis, m.curl * (mode === 'relaxed' ? 0.4 : 1) * fingerCurlSign);
      q.copy(pq).multiply(m.localQ).multiply(skTwist);
      p.copy(m.localP).applyQuaternion(pq).add(pp);
    } else if (m.role === 'wrist0' || m.role === 'wrist1') {
      q.copy(skin.hand[m.role === 'wrist0' ? 0 : 1]);
      p.copy(m.localP).applyQuaternion(pq).add(pp);
    } else if (m.role) {
      q.copy(skQ[m.role]).multiply(m.align).multiply(m.restQ);
      if (m.role === 'lower0' || m.role === 'lower1') {
        // twist the forearm half-way towards the hand so the wrist doesn't wring
        const hand = skin.hand[m.role === 'lower0' ? 0 : 1];
        skAxis.set(0, 1, 0).applyQuaternion(q);
        skA.set(0, 0, 1).applyQuaternion(q);
        skB.set(0, 0, 1).applyQuaternion(hand);
        skA.addScaledVector(skAxis, -skA.dot(skAxis));
        skB.addScaledVector(skAxis, -skB.dot(skAxis));
        if (skA.lengthSq() > 1e-6 && skB.lengthSq() > 1e-6) {
          const angle = Math.atan2(skAxis.dot(skX.crossVectors(skA, skB)), skA.dot(skB));
          q.premultiply(skTwist.setFromAxisAngle(skAxis, angle * 0.5));
        }
      }
      p.copy(m.localP).applyQuaternion(pq).add(pp);
    } else {
      q.copy(pq).multiply(m.localQ);
      p.copy(m.localP).applyQuaternion(pq).add(pp);
    }
    // to the bone's local space
    const bone = bones[i];
    skInvQ.copy(pq).invert();
    bone.quaternion.copy(skInvQ).multiply(q);
    bone.position.copy(skTmpV.copy(p).sub(pp).applyQuaternion(skInvQ));
  }
}

function playerModelFallback(error) {
  console.warn('Player model could not be loaded, using the built-in figure', error);
  playerModelFailed = true;
  for (const char of allCharacters) showBakedFigure(char);
}
function loadPlayerModel() {
  let url;
  try { url = new URL(PLAYER_MODEL_URL, document.baseURI).href; } catch (error) { playerModelFallback(error); return; }
  try { loadPlayerModelFrom(url); } catch (error) { playerModelFallback(error); }
}
/**
 * Read a file as bytes. Files embedded in the page (data: URLs, as in the standalone version) are decoded directly,
 * without any network request — some embedded previews block those. Otherwise fetch, then XMLHttpRequest.
 */
function loadBinary(url) {
  if (url.startsWith('data:')) {
    return new Promise((resolve, reject) => {
      try {
        const comma = url.indexOf(',');
        const meta = url.slice(5, comma), body = url.slice(comma + 1);
        if (!meta.includes(';base64')) { resolve(new TextEncoder().encode(decodeURIComponent(body)).buffer); return; }
        const text = atob(body);
        const bytes = new Uint8Array(text.length);
        for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
        resolve(bytes.buffer);
      } catch (error) { reject(error); }
    });
  }
  const viaXhr = () => new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', url);
    xhr.responseType = 'arraybuffer';
    xhr.onload = () => (xhr.status === 200 || (xhr.status === 0 && xhr.response) ? resolve(xhr.response) : reject(new Error(`HTTP ${xhr.status}`)));
    xhr.onerror = () => reject(new Error('network error'));
    xhr.send();
  });
  if (typeof fetch !== 'function') return viaXhr();
  return fetch(url).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`HTTP ${r.status}`)))).catch(viaXhr);
}

function loadPlayerModelFrom(url) {
  loadBinary(url).then((data) => new Promise((resolve, reject) => new GLTFLoader().parse(data, '', resolve, reject))).then((gltf) => {
    try {
      playerModel = preparePlayerModel(gltf.scene, gltf.animations || []);
    } catch (error) {
      console.warn('Player model unusable, using the built-in figure', error);
      playerModelFailed = true;
      for (const char of allCharacters) showBakedFigure(char);
      return;
    }
    for (const char of allCharacters) dressCharacter(char);
  }).catch(playerModelFallback);
}

/*
 * Three.js recomputes every object's matrices each frame, hidden or not. A character is ~100 objects, and with
 * 30 players most of them are hidden (far away, dead, weapons not in hand, gliders folded), so hidden subtrees
 * skip the update; it all catches up on the first frame they're shown again.
 */
const updateMatrixWorldBase = THREE.Object3D.prototype.updateMatrixWorld;
function updateWhenVisible(force) { if (this.visible) updateMatrixWorldBase.call(this, force); }
function skipWhenHidden(object) { object.updateMatrixWorld = updateWhenVisible; return object; }

function makeCharacter(outfit, weaponNames = ['SIDEARM'], variant = 0) {
  const root = new THREE.Group();
  const baked = bakeCharacter(outfit);
  const bakedParts = [];
  // the old built-in figure: kept hidden as a fallback in case the model can't be loaded
  const mesh = (geometry, parent, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geometry, characterMaterial);
    m.position.set(x, y, z);
    m.visible = false;
    parent.add(m);
    bakedParts.push(m);
    return m;
  };
  const hips = new THREE.Group();
  hips.position.y = HIP_REST;
  root.add(hips);
  mesh(baked.hips, hips);

  const legs = [];
  [-1, 1].forEach((side, i) => {
    const thigh = new THREE.Group();
    thigh.position.set(side * HIP_SIDE, 0, 0);
    hips.add(thigh);
    mesh(baked.thigh[i], thigh);
    const shin = new THREE.Group();
    shin.position.y = -LEG_UP;
    thigh.add(shin);
    mesh(baked.shin, shin);
    legs.push({ thigh, shin });
  });

  const spine = new THREE.Group();
  spine.position.y = SPINE_UP;
  spine.rotation.order = 'YXZ';
  hips.add(spine);
  mesh(baked.spine, spine);

  const head = new THREE.Group();
  head.position.set(0, HEAD_UP, 0);
  head.rotation.order = 'YXZ';
  spine.add(head);
  mesh(baked.head, head);

  const arms = [];
  [-1, 1].forEach((side, i) => {
    const upper = new THREE.Group();
    upper.position.set(side * SHOULDER.x, SHOULDER.y, SHOULDER.z);
    spine.add(upper);
    mesh(baked.upperArm, upper);
    const lower = new THREE.Group();
    lower.position.y = -ARM_UP;
    upper.add(lower);
    mesh(baked.lowerArm[i], lower);
    arms.push({ upper, lower, shoulder: upper.position, pole: new THREE.Vector3(side * 0.7, -1, -0.45) });
  });

  const aimPivot = new THREE.Group();
  aimPivot.position.set(0, AIM_PIVOT_Y, 0.05);
  aimPivot.rotation.order = 'YXZ';
  spine.add(aimPivot);
  const mount = new THREE.Group();
  mount.scale.setScalar(WEAPON_HELD_SCALE);
  aimPivot.add(mount);
  const weapons = {}, muzzles = {}, flashes = {};
  for (const name of weaponNames) {
    const model = getWeaponModel(WEAPONS[name].model);
    if (WEAPONS[name].melee) model.scale.multiplyScalar(0.72); // sized for the model's build
    model.visible = false;
    skipWhenHidden(model);
    mount.add(model);
    weapons[name] = model;
    muzzles[name] = model.getObjectByName('muzzle');
    flashes[name] = model.getObjectByName('flash');
  }

  const bodyBox = new THREE.Mesh(cg.hitBody, hitMaterial);
  bodyBox.position.y = 1.6;
  root.add(bodyBox);
  const headBox = new THREE.Mesh(cg.hitHead, hitMaterial);
  headBox.position.set(0, 0.16, 0);
  head.add(headBox);
  bodyBox.userData.zone = 'body';
  headBox.userData.zone = 'head';

  const blob = new THREE.Mesh(blobGeometry, blobMaterial);
  blob.renderOrder = 1;
  scene.add(blob);

  root.userData = {
    rig: { hips, spine, head, legs, arms: [arms[0], arms[1]], aimPivot, mount, weapons, muzzles, flashes },
    anim: { yaw: 0, px: 0, pz: 0, speed: 0, phase: 0, aim: 0, sprint: 0, air: 0, glide: 0, move: 0, recoil: 0, flash: 0, turning: false, t: Math.random() * 20 },
    blob,
    hitBoxes: [bodyBox, headBox],
    bakedParts,
    variant,
    skin: null,
  };
  allCharacters.push(root);
  skipWhenHidden(root);
  if (playerModel) dressCharacter(root);
  else if (playerModelFailed) showBakedFigure(root);
  return root;
}

function setCharacterVisible(char, visible) {
  char.visible = visible;
  char.userData.blob.visible = visible;
}

function resetRig(char, x, z, facing) {
  const a = char.userData.anim;
  Object.assign(a, { yaw: facing, px: x, pz: z, speed: 0, phase: 0, aim: 0, sprint: 0, air: 0, glide: 0, move: 0, recoil: 0, flash: 0, turning: false });
  char.rotation.y = facing;
}

function placeBlob(char, x, z, feetY) {
  const ground = groundAt(x, z, feetY + 0.1);
  const height = Math.max(0, feetY - ground);
  const blob = char.userData.blob;
  blob.position.set(x, ground + 0.07, z);
  blob.scale.setScalar(1 + Math.min(height, 40) * 0.02);
}

function fireFx(char) {
  const a = char.userData.anim;
  a.recoil = 1;
  a.flash = 0.06;
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _e = new THREE.Vector3();
const _q = new THREE.Quaternion();
const gripTargetR = new THREE.Vector3(), gripTargetL = new THREE.Vector3();
const glideHandR = new THREE.Vector3(-0.36, 1.58, 0.05), glideHandL = new THREE.Vector3(0.36, 1.58, 0.05);
const magPouch = new THREE.Vector3(0.1, 0.35, 0.3);

function solveArm(arm, target) {
  _a.copy(target).sub(arm.shoulder);
  let d = _a.length();
  if (d < 1e-4) { _a.set(0, 0, 1); d = 1e-4; } else _a.divideScalar(d);
  d = clamp(d, 0.25, (ARM_UP + ARM_LOW) * 0.999);
  const along = (ARM_UP * ARM_UP - ARM_LOW * ARM_LOW + d * d) / (2 * d);
  const height = Math.sqrt(Math.max(0, ARM_UP * ARM_UP - along * along));
  _b.copy(arm.pole).addScaledVector(_a, -arm.pole.dot(_a));
  if (_b.lengthSq() < 1e-6) _b.set(0, -1, 0);
  _b.normalize();
  _c.copy(_a).multiplyScalar(along).addScaledVector(_b, height);
  arm.upper.quaternion.setFromUnitVectors(DOWN, _d.copy(_c).normalize());
  _e.copy(_a).multiplyScalar(d).sub(_c).normalize();
  _q.copy(arm.upper.quaternion).invert();
  _e.applyQuaternion(_q);
  arm.lower.quaternion.setFromUnitVectors(DOWN, _e);
}

function placeGrip(rig, grip, out) {
  return out.copy(grip).applyMatrix4(rig.mount.matrix).applyMatrix4(rig.aimPivot.matrix);
}

/*
 * The pickaxe in both hands (aim pivot space, the character looking down +z, its left on +x): R where the right hand
 * holds the handle (near its end), U the way the handle points (to the head), P the way the pick points, sep how far
 * up the handle the left hand is; twist / lean turn and bend the chest. At rest it's held across the body; a swing
 * (s 0 → 1 in 0.5 s) winds up over one shoulder, chops down through the front (the hit, s ≈ 0.3), follows through
 * low on the other side and comes back. Every pose keeps both hands within reach of their shoulders (an arm is
 * 0.74 long; the poses stay under 0.71) — out of reach, a hand would let go of the handle.
 */
const pick = { R: new THREE.Vector3(), U: new THREE.Vector3(), P: new THREE.Vector3(), sep: 0.5, twist: 0, lean: 0 };
const _pickX = new THREE.Vector3(), _pickM = new THREE.Matrix4(), _pickA = new THREE.Vector3(), _pickB = new THREE.Vector3();
// [s, right hand x y z, handle x y z, hands apart, chest turn, lean]; 1 = from the right shoulder, -1 = from the left
// (at rest: right hand (-0.15, -0.4, 0.3), handle towards (0.55, 0.55, 0.55), hands 0.4 apart: head up on the left)
const PICK_SWINGS = {
  1: [
    [0.18, -0.22, 0.22, 0.25, -0.35, 0.7, -0.6, 0.2, -0.42, -0.08], // wound up over the right shoulder
    [0.3, 0, -0.1, 0.42, 0.25, 0.1, 1, 0.18, 0.08, 0.16], // the hit, in front
    [0.46, -0.05, -0.25, 0.3, 0.5, -0.6, 0.6, 0.18, 0.42, 0.22], // followed through, low on the left
    [0.72, -0.12, -0.3, 0.3, 0.3, 0.85, 0.35, 0.2, 0.12, 0.05], // brought back up
  ],
  [-1]: [
    [0.18, 0.2, 0.22, 0.25, 0.35, 0.7, -0.6, 0.2, 0.42, -0.08],
    [0.3, 0.06, -0.1, 0.4, -0.25, 0.1, 1, 0.18, -0.08, 0.16],
    [0.46, 0.07, -0.25, 0.28, -0.5, -0.6, 0.6, 0.18, -0.42, 0.22],
    [0.72, -0.1, -0.3, 0.3, 0.3, 0.85, 0.35, 0.2, -0.12, 0.05],
  ],
};
// each swing's plane (the pick points the way the head travels in it)
const PICK_PLANES = {};
for (const side of [1, -1]) {
  const [w, h] = PICK_SWINGS[side];
  PICK_PLANES[side] = new THREE.Vector3(w[4], w[5], w[6]).normalize().cross(new THREE.Vector3(h[4], h[5], h[6]).normalize()).normalize();
}
const PICK_EASE = [smooth01, (t) => Math.pow(t, 1.7), (t) => 1 - (1 - t) * (1 - t), smooth01, smooth01];
function pickaxePose(s, side, sprint, bob, sway, swap) {
  // at rest (running bobs it a little; sprinting holds it lower and more forward; switching to it brings it up)
  const rx = -0.15 + sway * 0.5, ry = -0.4 - 0.03 * sprint + bob - swap * 0.45, rz = 0.3;
  const ux = 0.55, uy = 0.55 - 0.08 * sprint, uz = 0.55 + 0.08 * sprint, restSep = 0.4 - 0.06 * sprint;
  pick.R.set(rx, ry, rz);
  pick.U.set(ux, uy, uz).normalize();
  pick.sep = restSep;
  pick.twist = 0;
  pick.lean = 0;
  let swingWeight = 0;
  if (s >= 0) {
    const keys = PICK_SWINGS[side];
    const at = (i) => (i < 0 || i >= keys.length ? null : keys[i]);
    let i = 0;
    while (i < keys.length && s > keys[i][0]) i++;
    const a = at(i - 1), b = at(i);
    const t0 = a ? a[0] : 0, t1 = b ? b[0] : 1, t = (s - t0) / (t1 - t0), e = PICK_EASE[i](clamp(t, 0, 1));
    const value = (k, rest) => lerp(a ? a[k] : rest, b ? b[k] : rest, e);
    pick.R.set(value(1, rx), value(2, ry), value(3, rz));
    _pickA.set(value(4, ux), value(5, uy), value(6, uz));
    pick.U.copy(_pickA).normalize();
    // (the top hand slides back up the handle only at the very end)
    pick.sep = b ? value(7, restSep) : lerp(a[7], restSep, e * e);
    pick.twist = value(8, 0);
    pick.lean = value(9, 0);
    swingWeight = s < 0.18 ? smooth01(s / 0.18) : s < 0.46 ? 1 : 1 - smooth01((s - 0.46) / 0.54);
  }
  // the pick: forward (a little up) at rest; in a swing, the way the head travels
  pick.P.set(0, 0.25, 1).normalize();
  if (swingWeight > 0) pick.P.lerp(_pickB.crossVectors(PICK_PLANES[side], pick.U).normalize(), swingWeight);
  pick.P.addScaledVector(pick.U, -pick.P.dot(pick.U));
  if (pick.P.lengthSq() < 1e-6) pick.P.set(0, 0, 1).addScaledVector(pick.U, -pick.U.z);
  pick.P.normalize();
}

/**
 * o = { facing, pitch, aim(0|1), sprint, gliding, airborne, weapon (name|null), reload (-1 | 0..1) }
 * `facing` is the world angle the character should look/aim at (direction = (sin, cos)).
 */
function animateCharacter(char, dt, o) {
  const { rig, anim: a } = char.userData;
  a.t += dt;
  const mvx = char.position.x - a.px, mvz = char.position.z - a.pz;
  a.px = char.position.x;
  a.pz = char.position.z;
  const invDt = dt > 1e-5 ? 1 / dt : 0;
  a.speed = approach(a.speed, Math.min(Math.hypot(mvx, mvz) * invDt, 24), 14, dt);
  const sy = Math.sin(a.yaw), cy = Math.cos(a.yaw);
  const vf = (mvx * sy + mvz * cy) * invDt;
  const vs = (mvx * cy - mvz * sy) * invDt;
  const gliding = !!o.gliding;
  const moving = !gliding && a.speed > 0.9;
  const engaged = o.aim > 0.5 || o.firing;

  // --- body yaw: head turns first, body follows (Fortnite-style turn in place) ---
  const diff = angleDiff(a.yaw, o.facing);
  if (gliding || moving || engaged || o.snap) {
    a.yaw += diff * (1 - Math.exp(-(gliding ? 6 : 16) * dt));
    a.turning = false;
  } else {
    if (Math.abs(diff) > 0.85) a.turning = true;
    if (a.turning) {
      a.yaw += diff * (1 - Math.exp(-9 * dt));
      if (Math.abs(angleDiff(a.yaw, o.facing)) < 0.1) a.turning = false;
    }
  }
  char.rotation.y = a.yaw;
  const rel = angleDiff(a.yaw, o.facing);

  // --- blends ---
  a.aim = approach(a.aim, o.aim ? 1 : 0, 12, dt);
  a.sprint = approach(a.sprint, o.sprint ? 1 : 0, 8, dt);
  a.air = approach(a.air, o.airborne ? 1 : 0, 10, dt);
  a.glide = approach(a.glide, gliding ? 1 : 0, 6, dt);
  a.move = approach(a.move, moving || a.turning ? (moving ? 1 : 0.4) : 0, 10, dt);
  a.recoil *= Math.exp(-16 * dt);
  a.crouch = approach(a.crouch || 0, o.crouch ? 1 : 0, 12, dt);
  // landing: a quick dip in the knees (deeper after a longer fall)
  if (a.wasAir && !o.airborne && !gliding) a.land = Math.min(1, 0.35 + (a.airTime || 0) * 0.55);
  a.airTime = o.airborne && !gliding ? (a.airTime || 0) + dt : 0;
  a.wasAir = !!o.airborne && !gliding;
  a.land = Math.max(0, (a.land || 0) - dt * 3.4);

  // --- the lower body turns towards where it's going (running diagonally or sideways), backpedals when going
  //     backwards; the upper body keeps facing where it looks / aims ---
  const moveAng = moving ? Math.atan2(vs, vf) : 0;
  const back = moving && Math.abs(moveAng) > 1.8;
  const legYawGoal = clamp(back ? angleDiff(0, moveAng - Math.PI) : moveAng, -0.8, 0.8) * (1 - a.crouch * 0.4);
  a.legYaw = approach(a.legYaw || 0, moving ? legYawGoal : 0, 9, dt);
  // steps: cadence grows with speed (≈2 steps a second walking, ≈3 sprinting); one cycle = two steps
  const sp = a.speed;
  const cadence = 1.55 + 0.13 * sp - 0.0025 * sp * sp;
  a.phase += dt * Math.PI * cadence * (back ? -1 : 1) * (moving ? 1 : a.turning ? 0.6 : 0);
  const run = smooth01((sp - 4.5) / 5) * (1 - a.crouch); // 0 walking … 1 running

  // --- legs: thigh swing, knee bend through the swing (heels kick up when running), a little give in the stance,
  //     feet rolling heel → toe; hips at the height the standing leg gives them, plus a bounce when running ---
  const amp = lerp(0.52, 0.8, run) * a.move;
  const kneeStance = lerp(0.08, 0.3, run), kneeSwing = lerp(0.85, 1.8, run);
  let drop0 = 0, drop1 = 0;
  for (let i = 0; i < 2; i++) {
    const ph = a.phase + i * Math.PI, sn = Math.sin(ph);
    let thigh = -sn * amp - run * 0.1 * a.move;
    const swing = Math.pow(Math.max(0, Math.cos(ph - run * 0.5)), 1.3);
    let knee = (kneeStance + (kneeSwing - kneeStance) * swing) * a.move + 0.04;
    let foot = -lerp(0.3, 0.5, run) * Math.sin(ph - 0.35) * a.move;
    // crouch: deep knee bend, short steps
    thigh = lerp(thigh, -0.95 - sn * amp * 0.45, a.crouch);
    knee = lerp(knee, 1.75 + Math.max(0, Math.cos(ph)) * 0.35 * a.move, a.crouch);
    foot = lerp(foot, 0.1 * sn * a.move, a.crouch);
    // landing dip
    thigh -= a.land * 0.45;
    knee += a.land * 0.9;
    // in the air: one knee up, the other trailing
    thigh = lerp(thigh, i ? -0.3 : -0.55, a.air);
    knee = lerp(knee, i ? 0.7 : 1.0, a.air);
    foot = lerp(foot, 0.35, a.air);
    const sway = Math.sin(a.t * 2.2 + i * 1.7);
    thigh = lerp(thigh, 0.1 + sway * 0.06, a.glide);
    knee = lerp(knee, 0.3 + sway * 0.05, a.glide);
    foot = lerp(foot, 0.5, a.glide);
    rig.legs[i].thigh.rotation.x = thigh;
    rig.legs[i].shin.rotation.x = knee;
    rig.legs[i].foot = foot;
    const drop = LEG_UP * Math.cos(thigh) + LEG_LOW * Math.cos(thigh + knee);
    if (i) drop1 = drop; else drop0 = drop;
  }
  const bounce = run * a.move * 0.11 * (0.5 - 0.5 * Math.cos(2 * (a.phase - 0.3)));
  rig.hips.position.y = lerp(Math.max(drop0, drop1) + FOOT + bounce, HIP_REST, Math.max(a.air, a.glide));
  // pelvis: turns with the leg that swings forward, dips on the side of the swinging leg; weight shifts when idle
  const pelvisTwist = Math.sin(a.phase) * lerp(0.1, 0.17, run) * a.move * (1 - a.crouch * 0.6);
  const pelvisRoll = Math.cos(a.phase) * 0.05 * a.move * (1 - run * 0.4) * (1 - a.crouch);
  rig.hips.rotation.order = 'YXZ';
  rig.hips.rotation.set(run * 0.05 * a.move, a.legYaw + pelvisTwist, pelvisRoll);
  rig.hips.position.x = Math.sin(a.phase) * 0.045 * a.move * (1 - run) + Math.sin(a.t * 0.8) * 0.02 * (1 - a.move) * (1 - a.air);

  // --- spine / head (the spine undoes the pelvis' turn so the chest faces the aim; free arms let the shoulders
  //     swing against the hips a little) ---
  const sprint = a.sprint * (1 - a.aim);
  const spineYaw = clamp(rel * 0.45, -0.65, 0.65);
  const headYaw = clamp(rel - spineYaw, -1.1, 1.1);
  const lookPitch = clamp(o.pitch, -0.8, 0.8);
  const breathe = Math.sin(a.t * 1.9) * 0.012 * (1 - a.move * 0.5);
  const spineLean = -lookPitch * 0.22 + lerp(0.06, 0.16, run) * a.move + a.crouch * 0.3 + sprint * 0.2 + a.glide * 0.12 + breathe + a.recoil * 0.04 + a.land * 0.25;
  const shoulders = -pelvisTwist * 0.7 * (1 - a.aim);
  rig.spine.rotation.set(spineLean - run * 0.05 * a.move, spineYaw - a.legYaw - pelvisTwist + shoulders, clamp(-vs * 0.008 * a.move, -0.1, 0.1) - pelvisRoll * 0.8);
  rig.head.rotation.set(-lookPitch * 0.75 - spineLean * 0.5 + Math.sin(a.phase * 2) * 0.02 * run * a.move, headYaw - shoulders * 0.8, 0);

  // --- weapon pose ---
  const armed = !!o.weapon && a.glide < 0.55;
  for (const name in rig.weapons) {
    const show = armed && name === o.weapon;
    rig.weapons[name].visible = show;
    rig.flashes[name].visible = show && a.flash > 0;
    if (show && a.flash > 0) rig.flashes[name].rotation.z = Math.random() * TAU;
  }
  a.flash = Math.max(0, a.flash - dt);
  let px = lerp(-0.4, -0.3, a.aim), py = lerp(-0.3, 0.2, a.aim), pz = lerp(0.45, 0.55, a.aim);
  px = lerp(px, -0.32, sprint); py = lerp(py, -0.62, sprint); pz = lerp(pz, 0.3, sprint);
  const bob = Math.sin(a.phase * 2) * lerp(0.02, 0.035, run) * a.move * (1 - a.aim * 0.7);
  const sway = Math.sin(a.phase) * lerp(0.015, 0.03, run) * a.move;
  const reload = o.reload ?? -1;
  const rlk = reload >= 0 ? Math.sin(reload * Math.PI) : 0;
  const swap = clamp(o.swap ?? 0, 0, 1);
  const melee = !!(WEAPONS[o.weapon] && WEAPONS[o.weapon].melee);
  const item = WEAPONS[o.weapon] && WEAPONS[o.weapon].consumable ? WEAPONS[o.weapon] : null;
  const use = item ? o.use ?? -1 : -1;
  const drinking = use >= 0 && item.kind === 'shield';
  if (item) {
    // heals and shields: carried in front of the chest; potions go up to the mouth, kits get worked on with both hands
    if (drinking) {
      const lift = Math.min(1, use * 6);
      const tip = lift * (1.15 + Math.sin(a.t * 7) * 0.08);
      rig.mount.position.set(lerp(-0.26, -0.1, lift), lerp(-0.24, 0.34, lift), lerp(0.46, 0.3, lift));
      rig.mount.rotation.set(-tip, 0, 0);
    } else if (use >= 0) {
      rig.mount.position.set(-0.04, -0.14 + Math.sin(a.t * 9) * 0.025, 0.52);
      rig.mount.rotation.set(0.3, Math.sin(a.t * 4) * 0.12, 0);
    } else {
      rig.mount.position.set(-0.28 + sway, -0.3 + bob - swap * 0.4, 0.44);
      rig.mount.rotation.set(0.12 + sprint * 0.5 + swap * 0.9, 0, 0);
    }
  } else if (melee) {
    // pickaxe, like Fortnite: both hands on the handle, across the body (head up by the left shoulder); each swing
    // a two-handed chop, alternately from the right shoulder and from the left one, the top hand sliding down to the
    // bottom one, the chest turning with it (see pickaxePose)
    const s = o.swing ?? -1;
    if (s >= 0 && !(a.swingPrev >= 0 && s >= a.swingPrev - 0.05)) a.swingSide = a.swingSide === 1 ? -1 : 1;
    a.swingPrev = s;
    pickaxePose(s, a.swingSide || 1, sprint, bob, sway, swap);
    // the handle (model +y) along U, the pick (+z) along P, the right hand's grip on R
    _pickX.crossVectors(pick.U, pick.P);
    _pickM.makeBasis(_pickX, pick.U, pick.P);
    rig.mount.quaternion.setFromRotationMatrix(_pickM);
    rig.mount.position.copy(pick.R).addScaledVector(pick.U, -PICK_GRIP_Y * 0.72 * WEAPON_HELD_SCALE);
    rig.spine.rotation.y += pick.twist;
    rig.spine.rotation.x += pick.lean;
    rig.head.rotation.y -= pick.twist * 0.85;
    rig.head.rotation.x -= pick.lean * 0.6;
  } else {
    rig.mount.position.set(px + sway, py + bob - rlk * 0.28 - swap * 0.45, pz - a.recoil * 0.18);
    rig.mount.rotation.set(sprint * 0.75 + rlk * 0.55 - a.recoil * 0.08 + swap * 0.9, 0, rlk * 0.35);
  }
  if (!melee) rig.mount.position.multiplyScalar(HAND_REACH);
  // (the pickaxe only follows the look up and down a little: tilted much further, the hands would lose the handle)
  rig.aimPivot.rotation.set(melee ? -clamp(o.pitch, -0.6, 0.6) * 0.3 : -o.pitch * (1 - sprint * 0.6), (rel - spineYaw) * (melee ? 0.35 : 1), 0);
  rig.aimPivot.updateMatrix();
  rig.mount.updateMatrix();

  const grips = weaponGrips[(WEAPONS[o.weapon] || WEAPONS.SIDEARM).model] || weaponGrips.pistol;
  if (melee) {
    // both hands on the handle: the right one at R, the left one further up it
    gripTargetR.copy(pick.R).applyMatrix4(rig.aimPivot.matrix);
    gripTargetL.copy(pick.R).addScaledVector(pick.U, pick.sep).applyMatrix4(rig.aimPivot.matrix);
  } else placeGrip(rig, grips.r, gripTargetR);
  if (melee) {
    // (done above)
  } else if (grips.l) placeGrip(rig, grips.l, gripTargetL);
  else {
    // the free arm swings against the left leg (forward with the right one), more forward than back and never behind
    // the back; running, the elbow bends, the hand comes up and crosses a little towards the middle in front
    const sn = Math.sin(a.phase), fw = Math.max(0, sn), bk = Math.min(0, sn);
    const fwdAmp = lerp(0.17, 0.32, run) * a.move, backAmp = lerp(0.12, 0.17, run) * a.move;
    gripTargetL.set(0.38 - fw * run * 0.1 * a.move - bk * 0.1 * a.move, SHOULDER.y - (ARM_UP + ARM_LOW) * 0.95 + run * 0.3 * a.move + fw * fwdAmp * 0.5 - bk * backAmp * 0.25,
      0.05 + fw * fwdAmp + bk * backAmp);
  }
  if (rlk > 0) gripTargetL.lerp(magPouch, rlk * 0.85);
  if (use >= 0 && !drinking) { gripTargetL.x += Math.sin(a.t * 11) * 0.06; gripTargetL.y += Math.cos(a.t * 11) * 0.04; }
  if (a.glide > 0.01) {
    gripTargetR.lerp(glideHandR, a.glide);
    gripTargetL.lerp(glideHandL, a.glide);
  }
  // how each hand holds what it holds (used to orient the model's hands)
  if (a.glide > 0.5) { rig.handR = 'glide'; rig.handL = 'glide'; }
  else if (item && grips.l) { rig.handR = 'side'; rig.handL = drinking ? 'relaxed' : 'side'; }
  else if (melee) { rig.handR = 'pick'; rig.handL = 'pick'; }
  else { rig.handR = 'grip'; rig.handL = grips.l ? (rlk > 0.3 ? 'relaxed' : 'fore') : 'relaxed'; }
  if (char.userData.skin) placeSkinHands(char, gripTargetR, gripTargetL);
  solveArm(rig.arms[0], gripTargetR);
  solveArm(rig.arms[1], gripTargetL);
  if (char.userData.skin) driveSkin(char, dt);
}

function muzzleWorld(char, weapon, out) {
  const muzzle = char.userData.rig.muzzles[weapon] || char.userData.rig.muzzles[Object.keys(char.userData.rig.muzzles)[0]];
  return muzzle.getWorldPosition(out);
}

/* =====================================================================
   Glider
   ===================================================================== */
const gliderTextures = new Map();
function gliderTexture(color) {
  if (gliderTextures.has(color)) return gliderTextures.get(color);
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 8;
  const ctx = canvas.getContext('2d');
  const base = new THREE.Color(color);
  const dark = base.clone().multiplyScalar(0.62);
  for (let i = 0; i < 16; i++) {
    ctx.fillStyle = `#${(i % 2 ? dark : base).getHexString()}`;
    ctx.fillRect(i * 8, 0, 8, 8);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  gliderTextures.set(color, texture);
  return texture;
}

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

/* =====================================================================
   Battle bus
   ===================================================================== */
const BUS_SCALE = 1.8;
/* The Versus arena is small, so players drop from a flying van: a delivery van with four rotors on outriggers
   and two small jets at the back. Built in the same frame as the bus (+x is the front). */
function makeVan() {
  const van = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color: '#f2b233', roughness: 0.45, metalness: 0.15 });
  const paint2 = new THREE.MeshStandardMaterial({ color: '#2f6db5', roughness: 0.5, metalness: 0.15 });
  const dark = new THREE.MeshStandardMaterial({ color: '#23292d', roughness: 0.7, metalness: 0.3 });
  const chrome = new THREE.MeshStandardMaterial({ color: '#d7dde0', roughness: 0.2, metalness: 0.9 });
  const glass = new THREE.MeshStandardMaterial({ color: '#9fd8e6', emissive: '#3f8d9c', emissiveIntensity: 0.45, roughness: 0.08, metalness: 0.3 });
  const rubber = new THREE.MeshStandardMaterial({ color: '#1c1f22', roughness: 0.9 });
  const light = new THREE.MeshStandardMaterial({ color: '#fff6d8', emissive: '#ffe7a3', emissiveIntensity: 1.6, roughness: 0.2 });
  const add = (geometry, material, x, y, z, parent = van) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };
  const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const W = 2.6;
  // body: tall box with a sloped nose
  const profile = new THREE.Shape();
  profile.moveTo(-3, -1.1);
  profile.lineTo(2.6, -1.1);
  profile.quadraticCurveTo(3.1, -1.1, 3.1, -0.5);
  profile.lineTo(3.1, 0.1);
  profile.lineTo(2.3, 1.5);
  profile.lineTo(-2.8, 1.5);
  profile.quadraticCurveTo(-3, 1.5, -3, 1.3);
  profile.lineTo(-3, -1.1);
  const bodyGeometry = new THREE.ExtrudeGeometry(profile, { depth: W, bevelEnabled: true, bevelSize: 0.12, bevelThickness: 0.12, bevelSegments: 2, curveSegments: 6 });
  bodyGeometry.translate(0, 0, -W / 2);
  add(bodyGeometry, paint, 0, 0, 0).castShadow = true;
  const side = W / 2 + 0.13;
  for (const s of [-1, 1]) {
    add(B(5.6, 0.32, 0.04), paint2, -0.2, -0.35, s * side); // stripe
    add(B(1.0, 0.75, 0.04), glass, 1.75, 0.65, s * side); // cab window
    add(B(0.06, 2.1, 0.05), dark, -0.5, 0.2, s * (side + 0.01)); // sliding door seam
  }
  const slant = Math.atan2(0.8, 1.4);
  const screen = add(B(0.06, 1.4, 2.2), glass, 2.72, 0.82, 0);
  screen.rotation.z = slant;
  add(B(0.08, 0.5, 2.0), dark, 3.17, -0.55, 0); // grille
  for (const z of [-0.9, 0.9]) add(new THREE.CylinderGeometry(0.2, 0.2, 0.08, 14).rotateZ(Math.PI / 2), light, 3.2, -0.25, z);
  add(B(0.25, 0.28, W + 0.3), chrome, 3.2, -1.05, 0);
  add(B(0.25, 0.28, W + 0.3), chrome, -3.05, -1.05, 0);
  add(B(0.05, 1.5, 2.2), dark, -3.13, 0.3, 0); // back doors
  for (const x of [-1.9, 2.0]) for (const s of [-1, 1]) {
    add(new THREE.CylinderGeometry(0.52, 0.52, 0.4, 16).rotateX(Math.PI / 2), rubber, x, -1.15, s * (W / 2 - 0.05));
    add(new THREE.CylinderGeometry(0.28, 0.28, 0.42, 12).rotateX(Math.PI / 2), chrome, x, -1.15, s * (W / 2 - 0.05));
  }
  // four rotors on outriggers
  const rotors = [];
  for (const x of [-2.2, 2.0]) for (const s of [-1, 1]) {
    add(B(0.18, 0.14, 1.9), dark, x, 1.35, s * (side + 0.8));
    add(new THREE.CylinderGeometry(0.16, 0.2, 0.5, 10), dark, x, 1.6, s * (side + 1.7));
    const rotor = new THREE.Group();
    rotor.position.set(x, 1.9, s * (side + 1.7));
    add(B(2.6, 0.04, 0.24), dark, 0, 0, 0, rotor);
    add(B(0.24, 0.04, 2.6), dark, 0, 0, 0, rotor);
    add(new THREE.CylinderGeometry(1.45, 1.45, 0.02, 24, 1, true), new THREE.MeshBasicMaterial({ color: '#dfe7ea', transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide }), 0, 0, 0, rotor);
    van.add(rotor);
    rotors.push(rotor);
  }
  // little jets at the back
  const flames = new THREE.Group();
  flames.position.set(-3.6, -0.3, 0);
  const flameMaterial = new THREE.MeshBasicMaterial({ color: '#9fe8ff', transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false });
  for (const z of [-0.8, 0.8]) {
    add(new THREE.CylinderGeometry(0.34, 0.4, 0.9, 14).rotateZ(Math.PI / 2), dark, -3.25, -0.3, z);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.3, 1.6, 10).rotateZ(Math.PI / 2).translate(-0.8, 0, 0), flameMaterial);
    cone.position.z = z;
    flames.add(cone);
  }
  van.add(flames);
  van.userData.rotors = rotors;
  van.userData.flame = flames;
  van.scale.setScalar(1.15);
  return van;
}

function makeBus() {
  // Local axes: +x is the front of the bus, +y up, z across. Built at 1 unit ≈ 1 m, then scaled by BUS_SCALE.
  const group = new THREE.Group();
  const busBody = new THREE.Group(); // the bus itself; the van (Versus) sits in the same group
  group.add(busBody);
  const paint = new THREE.MeshStandardMaterial({ color: '#3d7bb3', roughness: 0.45, metalness: 0.15 });
  const paintDark = new THREE.MeshStandardMaterial({ color: '#2b5a85', roughness: 0.55, metalness: 0.15 });
  const cream = new THREE.MeshStandardMaterial({ color: '#f1e3b8', roughness: 0.6 });
  const trim = new THREE.MeshStandardMaterial({ color: '#d9a441', roughness: 0.4, metalness: 0.35 });
  const chrome = new THREE.MeshStandardMaterial({ color: '#d7dde0', roughness: 0.2, metalness: 0.9 });
  const rubber = new THREE.MeshStandardMaterial({ color: '#1c1f22', roughness: 0.9 });
  const dark = new THREE.MeshStandardMaterial({ color: '#23292d', roughness: 0.7, metalness: 0.3 });
  const glass = new THREE.MeshStandardMaterial({ color: '#9fd8e6', emissive: '#3f8d9c', emissiveIntensity: 0.45, roughness: 0.08, metalness: 0.3 });
  const headlight = new THREE.MeshStandardMaterial({ color: '#fff6d8', emissive: '#ffe7a3', emissiveIntensity: 1.6, roughness: 0.2 });
  const taillight = new THREE.MeshStandardMaterial({ color: '#ff5a4a', emissive: '#e0332a', emissiveIntensity: 1.2, roughness: 0.3 });
  const add = (geometry, material, x, y, z, parent = busBody) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };
  const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);

  // --- body: a side profile (short hood, slanted windscreen, rounded roof edges) extruded across the width ---
  const W = 4.0;
  const profile = new THREE.Shape();
  profile.moveTo(-5.6, -1.5);
  profile.lineTo(5.3, -1.5);
  profile.quadraticCurveTo(6.0, -1.5, 6.0, -0.8);
  profile.lineTo(6.0, -0.15);
  profile.quadraticCurveTo(5.95, 0.25, 5.4, 0.3);
  profile.lineTo(4.95, 0.35);
  profile.lineTo(4.55, 2.0);
  profile.quadraticCurveTo(4.45, 2.35, 4.0, 2.35);
  profile.lineTo(-5.1, 2.35);
  profile.quadraticCurveTo(-5.6, 2.35, -5.6, 1.85);
  profile.lineTo(-5.6, -1.5);
  const bodyGeometry = new THREE.ExtrudeGeometry(profile, { depth: W, bevelEnabled: true, bevelSize: 0.14, bevelThickness: 0.14, bevelSegments: 2, curveSegments: 8 });
  bodyGeometry.translate(0, 0, -W / 2);
  const body = add(bodyGeometry, paint, 0, 0, 0);
  body.castShadow = true;
  const side = W / 2 + 0.15; // just outside the bevelled skin

  // two-tone: cream upper band around the windows, gold pin stripe, darker skirt
  for (const s of [-1, 1]) {
    add(B(9.9, 1.55, 0.05), cream, -0.35, 1.15, s * side);
    add(B(10.9, 0.1, 0.06), trim, 0.1, 0.28, s * (side + 0.01));
    add(B(10.9, 0.55, 0.05), paintDark, 0.1, -1.15, s * side);
  }
  // side windows with dark frames
  for (const s of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      const x = -4.35 + i * 1.62;
      if (s > 0 && i === 4) continue; // door goes here on the right side
      add(B(1.42, 1.2, 0.04), dark, x, 1.2, s * (side + 0.02));
      add(B(1.24, 1.02, 0.05), glass, x, 1.22, s * (side + 0.03));
    }
  }
  // folding door (right side, front)
  add(B(1.3, 2.3, 0.05), dark, 2.13, 0.55, side + 0.02);
  for (const dx of [-0.31, 0.31]) add(B(0.52, 0.95, 0.05), glass, 2.13 + dx, 1.15, side + 0.04);
  for (const dx of [-0.31, 0.31]) add(B(0.52, 0.8, 0.05), glass, 2.13 + dx, 0.0, side + 0.04);
  add(B(0.06, 2.25, 0.07), chrome, 2.13, 0.55, side + 0.05);
  // windscreen (follows the slant) with a centre pillar and wipers
  const slant = Math.atan2(4.95 - 4.55, 2.0 - 0.35);
  const screen = add(B(0.06, 1.55, 3.6), glass, 4.78, 1.18, 0);
  screen.rotation.z = slant;
  const pillar = add(B(0.08, 1.6, 0.12), dark, 4.8, 1.18, 0);
  pillar.rotation.z = slant;
  for (const z of [-0.9, 0.9]) {
    const wiper = add(B(0.05, 0.05, 1.1), dark, 4.98, 0.5, z);
    wiper.rotation.x = z > 0 ? 0.5 : -0.5;
  }
  // rear window + tail lights + ladder
  add(B(0.05, 1.0, 3.0), dark, -5.76, 1.25, 0);
  add(B(0.06, 0.85, 2.8), glass, -5.78, 1.27, 0);
  for (const z of [-1.6, 1.6]) add(B(0.08, 0.5, 0.36), taillight, -5.77, -0.55, z);
  for (const z of [-0.5, 0.5]) add(B(0.06, 2.6, 0.06), chrome, -5.82, 0.9, z);
  for (let i = 0; i < 5; i++) add(B(0.06, 0.05, 1.0), chrome, -5.82, -0.2 + i * 0.5, 0);

  // --- front: grille, headlights, bumper, number plate ---
  add(B(0.08, 0.75, 2.2), dark, 6.12, -0.55, 0);
  for (let i = 0; i < 5; i++) add(B(0.05, 0.05, 2.1), chrome, 6.17, -0.82 + i * 0.14, 0);
  for (const z of [-1.45, 1.45]) {
    const lamp = add(new THREE.CylinderGeometry(0.3, 0.3, 0.14, 16).rotateZ(Math.PI / 2), chrome, 6.1, -0.4, z);
    lamp.castShadow = false;
    add(new THREE.CylinderGeometry(0.23, 0.23, 0.05, 16).rotateZ(Math.PI / 2), headlight, 6.18, -0.4, z);
  }
  add(B(0.3, 0.32, W + 0.5), chrome, 6.15, -1.38, 0);
  add(B(0.3, 0.32, W + 0.5), chrome, -5.75, -1.38, 0);
  add(B(0.04, 0.24, 0.7), cream, 6.31, -1.38, 0);
  // mirrors on stalks
  for (const s of [-1, 1]) {
    add(B(0.6, 0.05, 0.05), dark, 5.35, 1.0, s * (side + 0.25));
    add(B(0.1, 0.5, 0.3), dark, 5.62, 0.9, s * (side + 0.45));
  }

  // --- wheels in dark arches ---
  for (const x of [-3.5, 3.55]) {
    for (const s of [-1, 1]) {
      add(B(1.9, 0.9, 0.08), rubber, x, -1.2, s * (side + 0.01));
      const tyre = add(new THREE.CylinderGeometry(0.78, 0.78, 0.55, 20).rotateX(Math.PI / 2), rubber, x, -1.55, s * (W / 2 - 0.1));
      tyre.castShadow = true;
      add(new THREE.CylinderGeometry(0.42, 0.42, 0.58, 14).rotateX(Math.PI / 2), chrome, x, -1.55, s * (W / 2 - 0.1));
      add(new THREE.CylinderGeometry(0.14, 0.14, 0.62, 8).rotateX(Math.PI / 2), trim, x, -1.55, s * (W / 2 - 0.1));
    }
  }

  // --- roof: rack with luggage, roof lights ---
  for (const s of [-1, 1]) add(B(8.2, 0.12, 0.12), chrome, -0.6, 2.75, s * 1.55);
  for (let i = 0; i < 5; i++) add(B(0.1, 0.4, 3.2), chrome, -4.4 + i * 1.9, 2.6, 0);
  add(B(1.6, 0.7, 1.1), new THREE.MeshStandardMaterial({ color: '#9a6b42', roughness: 0.8 }), -3.2, 2.95, 0.6);
  add(B(1.1, 0.55, 0.9), new THREE.MeshStandardMaterial({ color: '#6f8d55', roughness: 0.8 }), -1.6, 2.88, -0.7);
  add(new THREE.CylinderGeometry(0.4, 0.4, 1.4, 12).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#c95b47', roughness: 0.8 }), 0.4, 2.98, 0.5);
  for (const z of [-1.4, -0.7, 0.7, 1.4]) add(B(0.18, 0.12, 0.3), z === -0.7 || z === 0.7 ? headlight : taillight, 4.05, 2.45, z);

  // --- jet engines on the back, with the flames the bus flies on ---
  const flames = new THREE.Group();
  flames.position.set(-6.3, -0.6, 0);
  const flameMaterial = new THREE.MeshBasicMaterial({ color: '#9fe8ff', transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false });
  const coreMaterial = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
  for (const z of [-1.35, 1.35]) {
    add(new THREE.CylinderGeometry(0.62, 0.7, 1.6, 18).rotateZ(Math.PI / 2), paintDark, -5.75, -0.6, z);
    add(new THREE.TorusGeometry(0.62, 0.1, 8, 20).rotateY(Math.PI / 2), chrome, -6.55, -0.6, z);
    add(new THREE.CylinderGeometry(0.5, 0.5, 0.05, 18).rotateZ(Math.PI / 2), dark, -6.52, -0.6, z);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.5, 2.8, 12).rotateZ(Math.PI / 2).translate(-1.4, 0, 0), flameMaterial);
    cone.position.z = z;
    flames.add(cone);
    const core = new THREE.Mesh(new THREE.ConeGeometry(0.25, 1.6, 10).rotateZ(Math.PI / 2).translate(-0.8, 0, 0), coreMaterial);
    core.position.z = z;
    flames.add(core);
  }
  busBody.add(flames);
  group.userData.flame = flames;
  const thruster = new THREE.PointLight('#a3e6ee', 5, 14);
  thruster.position.set(-7, -0.6, 0);
  busBody.add(thruster);

  // --- the balloon: striped envelope (gores), a skirt and ropes down to the roof ---
  const balloon = new THREE.Group();
  balloon.position.set(-0.4, 3.0, 0);
  const envelopePoints = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16; // 0 = bottom mouth, 1 = crown
    const y = 4.2 + t * 7.6;
    const r = t < 0.55 ? lerp(1.1, 4.6, Math.sin((t / 0.55) * Math.PI / 2)) : 4.6 * Math.cos(((t - 0.55) / 0.45) * Math.PI / 2) ** 0.75;
    envelopePoints.push(new THREE.Vector2(Math.max(0.02, r), y));
  }
  const gores = 14;
  const goreColors = ['#e85b4a', '#f4e2b2', '#3f86c4', '#f4e2b2'];
  for (let i = 0; i < gores; i++) {
    const gore = new THREE.Mesh(
      new THREE.LatheGeometry(envelopePoints, 3, (i / gores) * TAU, TAU / gores),
      new THREE.MeshStandardMaterial({ color: goreColors[i % goreColors.length], roughness: 0.75, side: THREE.DoubleSide }),
    );
    gore.castShadow = true;
    balloon.add(gore);
  }
  add(new THREE.SphereGeometry(0.75, 12, 8), trim, 0, 11.75, 0, balloon); // crown cap
  add(new THREE.TorusGeometry(1.15, 0.12, 8, 24).rotateX(Math.PI / 2), dark, 0, 4.2, 0, balloon);
  add(new THREE.CylinderGeometry(1.15, 0.9, 0.7, 16, 1, true), new THREE.MeshStandardMaterial({ color: '#3a3f44', roughness: 0.9, side: THREE.DoubleSide }), 0, 3.85, 0, balloon);
  // load band around the widest part
  add(new THREE.TorusGeometry(4.55, 0.07, 6, 40).rotateX(Math.PI / 2), trim, 0, 4.2 + 0.55 * 7.6, 0, balloon);
  busBody.add(balloon);
  const ropeMaterial = new THREE.LineBasicMaterial({ color: '#efe3c3' });
  const ropePoints = [];
  for (const [x, z] of [[3.6, 1.7], [3.6, -1.7], [-4.6, 1.7], [-4.6, -1.7], [-0.4, 1.9], [-0.4, -1.9]]) {
    const dx = x + 0.4, l = Math.hypot(dx, z) || 1;
    ropePoints.push(new THREE.Vector3(x, 2.45, z), new THREE.Vector3(-0.4 + (dx / l) * 1.1, 3.0 + 4.2, (z / l) * 1.1));
  }
  busBody.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(ropePoints), ropeMaterial));
  group.userData.balloon = balloon;

  // a little pennant on the roof
  const flag = add(new THREE.PlaneGeometry(1.0, 0.55).translate(-0.5, 0, 0), new THREE.MeshStandardMaterial({ color: '#cfe87a', roughness: 0.7, side: THREE.DoubleSide }), -5.0, 3.85, 0);
  add(new THREE.CylinderGeometry(0.04, 0.04, 1.4, 6), chrome, -5.0, 3.4, 0);
  group.userData.flag = flag;

  group.rotation.order = 'YXZ';
  group.scale.setScalar(BUS_SCALE);
  const van = makeVan();
  van.visible = false;
  group.add(van);
  group.userData.body = busBody;
  group.userData.van = van;
  group.userData.rotors = van.userData.rotors;
  group.userData.vanFlame = van.userData.flame;
  scene.add(group);
  return group;
}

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

/* =====================================================================
   Audio (tiny procedural SFX, created on the first user gesture)
   ===================================================================== */
let audioCtx = null;
let noiseBuffer = null;
function initAudio() {
  if (audioCtx) { audioCtx.resume?.(); return; }
  try {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    noiseBuffer = audioCtx.createBuffer(1, audioCtx.sampleRate * 0.4, audioCtx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  } catch { audioCtx = null; }
  if (audioCtx) loadSounds();
}

/* ---- recorded sounds (public/sounds): pistol and rifle shots, reload, the bus engine ---- */
const SOUND_FILES = {
  pistol: './sounds/pistol.mp3', rifle: './sounds/rifle.mp3', burst: './sounds/burst.mp3', shotgun: './sounds/shotgun.mp3',
  pickaxe: './sounds/pickaxe.mp3', pickhit: './sounds/pickhit.mp3', dry: './sounds/dry.mp3', equip: './sounds/equip.mp3',
  reload: './sounds/reload.mp3', bus: './sounds/bus.mp3',
};
const sounds = {};
let soundsRequested = false;
function loadSounds() {
  if (soundsRequested) return;
  soundsRequested = true;
  for (const [name, path] of Object.entries(SOUND_FILES)) {
    let url;
    try { url = new URL(path, document.baseURI).href; } catch { continue; }
    loadBinary(url)
      .then((data) => new Promise((resolve, reject) => audioCtx.decodeAudioData(data, resolve, reject)))
      .then((buffer) => { sounds[name] = buffer; })
      .catch(() => { /* keep the built-in synthesized sound */ });
  }
}
/** Play a recorded sound (or part of it). Far sounds are quieter and muffled. Returns the source, or null. */
let voices = 0;
function playSample(name, { volume = 1, rate = 1, offset = 0, duration, when = 0, distance = 0 } = {}) {
  const buffer = sounds[name];
  if (!audioCtx || !buffer || volume <= 0.005) return null;
  // a big fight far away can fire dozens of shots a second: past a few voices, quiet ones are skipped (phones' audio crackles otherwise)
  if (voices > 24 && volume < 0.35) return null;
  voices++;
  const t = audioCtx.currentTime + when;
  const src = audioCtx.createBufferSource();
  src.buffer = buffer;
  src.playbackRate.value = rate;
  const gain = audioCtx.createGain();
  gain.gain.value = volume;
  let node = src;
  if (distance > 12) {
    // distance: the crack fades first
    const filter = audioCtx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = clamp(16000 * Math.pow(0.965, distance - 12), 900, 16000);
    node = node.connect(filter);
  }
  node.connect(gain).connect(audioOut());
  src.onended = () => { voices--; src.disconnect(); gain.disconnect(); };
  if (duration) src.start(t, offset, duration); else src.start(t, offset);
  return src;
}
// every weapon's shot (made from the recorded pistol, rifle and reload sounds); the shotgun's includes the pump
const SHOT_SOUND = { SIDEARM: 'pistol', 'RANGER AR': 'rifle', 'BURST RIFLE': 'burst', 'PUMP SHOTGUN': 'shotgun' };
const SHOT_GAIN = { pistol: 3, rifle: 3, burst: 2.8, shotgun: 3.4 };
/** A gunshot: your own at full volume, others' fading with distance (falls back to the synthesized one). */
function playGunshot(weaponName, volume, distance = 0) {
  if (volume <= 0.005) return;
  if (weaponName === 'PICKAXE') { playSwing(volume * 0.5, false, distance); return; }
  const name = SHOT_SOUND[weaponName];
  if (!name || !sounds[name]) { playShot(volume, weaponName === 'PUMP SHOTGUN'); return; }
  playSample(name, { volume: Math.min(1, volume * SHOT_GAIN[name]), rate: 0.97 + Math.random() * 0.06, distance });
}
/** Pickaxe: a whoosh, and a thud when it connects. */
function playSwing(volume, hit = false, distance = 0) {
  if (!sounds.pickaxe) { playShot(volume, true); return; }
  playSample('pickaxe', { volume: Math.min(1, volume * 5), rate: 0.92 + Math.random() * 0.16, distance });
  if (hit) playSample('pickhit', { volume: Math.min(1, volume * 6), rate: 0.95 + Math.random() * 0.1, when: 0.12, distance });
}
/* reload: magazine out at the start, a few quiet handling clicks in the middle, magazine in at the end */
let reloadSources = [];
function playReloadSound(duration) {
  stopReloadSound();
  if (!sounds.reload) { playTone(240, 0.07, 0.1, 'square'); return; }
  const add = (src) => { if (src) reloadSources.push(src); };
  add(playSample('reload', { volume: 0.75, offset: 0, duration: 0.3 }));
  for (let t = 0.5; t < duration - 0.5; t += 0.45) {
    add(playSample('reload', { volume: 0.22, offset: 0.12 + Math.random() * 0.08, duration: 0.14, when: t, rate: 0.9 + Math.random() * 0.25 }));
  }
  add(playSample('reload', { volume: 0.85, offset: 0.3, duration: 0.3, when: Math.max(0.3, duration - 0.3) }));
}
function stopReloadSound() {
  for (const src of reloadSources) { try { src.stop(); } catch { /* already over */ } }
  reloadSources = [];
}
/** Stop reloading without finishing (swap, drop, new match). */
function cancelReload() {
  player.reloading = false;
  stopReloadSound();
}
/* the bus engine: loops while you ride, then fades as it flies away */
let busSound = null;
function updateBusSound() {
  if (!audioCtx || !sounds.bus) return;
  const flying = bus.visible && (state === 'bus' || state === 'gliding' || state === 'ground' || state === 'spectate');
  const d = flying ? camera.position.distanceTo(bus.position) : Infinity;
  const volume = !flying ? 0 : state === 'bus' ? 0.5 : 0.5 * clamp(1 - (d - 25) / 260, 0, 1);
  if (volume > 0.004 && !busSound) {
    const src = audioCtx.createBufferSource();
    src.buffer = sounds.bus;
    src.loop = true;
    src.loopStart = 0.05;
    src.loopEnd = sounds.bus.duration - 0.05;
    const gain = audioCtx.createGain();
    gain.gain.value = 0;
    src.connect(gain).connect(audioOut());
    src.start(audioCtx.currentTime, 0.05);
    busSound = { src, gain, target: -1 };
  }
  if (!busSound) return;
  // (only when it changes: a new automation event every frame piles up in the audio thread)
  if (Math.abs(volume - busSound.target) > 0.008 || (volume === 0 && busSound.target !== 0)) {
    busSound.target = volume;
    busSound.gain.gain.setTargetAtTime(volume, audioCtx.currentTime, 0.25);
  }
  if (volume <= 0.004 && busSound.gain.gain.value < 0.006) {
    try { busSound.src.stop(); } catch { /* already stopped */ }
    busSound = null;
  }
}
/* ---- player options (saved in this browser) ---- */
const SETTINGS_KEY = 'skyfall-settings';
const DEFAULT_SETTINGS = { sens: 1, aimSens: 0.6, fov: 64, volume: 0.8, invert: false, hints: false, graphics: 'high' };
const settings = { ...DEFAULT_SETTINGS };
try { Object.assign(settings, JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}')); } catch { /* storage unavailable */ }
function applyGraphics() {
  if (!(settings.graphics in GRAPHICS)) settings.graphics = 'high';
  if (graphicsLevel === settings.graphics && renderer.getPixelRatio() === renderPixelRatio()) return;
  graphicsLevel = settings.graphics;
  renderer.setPixelRatio(renderPixelRatio());
  renderer.setSize(innerWidth, innerHeight);
}
applyGraphics();
function saveSettings() {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch { /* storage unavailable */ }
}
let masterGain = null;
const audioOut = () => {
  if (!masterGain) {
    masterGain = audioCtx.createGain();
    masterGain.connect(audioCtx.destination);
  }
  masterGain.gain.value = settings.volume;
  return masterGain;
};

function playShot(volume = 0.3, heavy = false) {
  if (!audioCtx || volume <= 0.01) return;
  const t = audioCtx.currentTime;
  const src = audioCtx.createBufferSource();
  src.buffer = noiseBuffer;
  const filter = audioCtx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(heavy ? 1400 : 2400, t);
  filter.frequency.exponentialRampToValueAtTime(220, t + (heavy ? 0.26 : 0.14));
  const gain = audioCtx.createGain();
  gain.gain.setValueAtTime(volume, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + (heavy ? 0.28 : 0.15));
  src.connect(filter).connect(gain).connect(audioOut());
  src.start(t);
  src.stop(t + 0.3);
}
function playTone(freq, duration = 0.08, volume = 0.12, type = 'square') {
  if (!audioCtx) return;
  const t = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  const gain = audioCtx.createGain();
  gain.gain.setValueAtTime(volume, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
  osc.connect(gain).connect(audioOut());
  osc.start(t);
  osc.stop(t + duration + 0.02);
}

/* =====================================================================
   Clouds (give the bus flight a strong sense of speed)
   ===================================================================== */
const cloudCount = 150;
const clouds = new THREE.InstancedMesh(
  new THREE.IcosahedronGeometry(1, 1),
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

/* =====================================================================
   Storm: zone data + visuals
   ===================================================================== */
const STORM_START = MAX_COAST * 1.2;
/* Which island this match is on: the big one, or the Versus arena (own storm, own vehicle). */
let matchIsland = ISLANDS.main;
// quicker phases: a match lasts about 7 minutes (the storm alone ~6½)
const stormPhases = [
  { wait: 60, shrink: 65, radius: 400, damage: 1 },
  { wait: 42, shrink: 40, radius: 255, damage: 2 },
  { wait: 32, shrink: 30, radius: 148, damage: 3 },
  { wait: 25, shrink: 24, radius: 76, damage: 5 },
  { wait: 18, shrink: 18, radius: 30, damage: 8 },
  { wait: 14, shrink: 15, radius: 5, damage: 10 },
];
const arenaPhases = [
  { wait: 45, shrink: 35, radius: 120, damage: 1 },
  { wait: 35, shrink: 30, radius: 75, damage: 2 },
  { wait: 30, shrink: 25, radius: 42, damage: 4 },
  { wait: 25, shrink: 20, radius: 20, damage: 6 },
  { wait: 20, shrink: 18, radius: 8, damage: 8 },
  { wait: 15, shrink: 15, radius: 2, damage: 10 },
];
let activePhases = stormPhases;
let stormStart = STORM_START;
/** Storm, vehicle and route settings for the island the next match is on. */
function setMatchIsland(isl) {
  matchIsland = isl;
  const arena = isl === ISLANDS.arena;
  activePhases = arena ? arenaPhases : stormPhases;
  stormStart = arena ? isl.max * 1.35 : STORM_START;
  busLength = arena ? 26 : 66;
  busAltitude = arena ? 72 : 92;
  bus.userData.body.visible = !arena;
  bus.userData.van.visible = arena;
  setText(document.querySelector('#bus-banner b'), arena ? 'THE VAN IS FLYING' : 'THE BUS IS MOVING');
  setText(document.getElementById('map-title'), isl.name);
  setText(document.getElementById('result-eyebrow'), isl.name);
  setText(document.getElementById('lg-route'), arena ? 'VAN ROUTE' : 'BUS ROUTE');
}
const storm = {
  index: 0, stage: 'wait', stageTime: 0, remaining: 0, radius: STORM_START, damage: 0,
  center: new THREE.Vector2(0, 0), nextCenter: new THREE.Vector2(0, 0), nextRadius: 140,
  fromCenter: new THREE.Vector2(0, 0), fromRadius: STORM_START,
};

function makeStormTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createLinearGradient(0, 0, 0, 256);
  gradient.addColorStop(0, 'rgba(255,255,255,0)');
  gradient.addColorStop(0.55, 'rgba(255,255,255,0.35)');
  gradient.addColorStop(1, 'rgba(255,255,255,0.95)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 512, 256);
  // soft swirling bands (no hard stripes)
  for (let i = 0; i < 26; i++) {
    const y = Math.random() * 256, h = 18 + Math.random() * 40;
    const band = ctx.createLinearGradient(0, y - h, 0, y + h);
    band.addColorStop(0, 'rgba(255,255,255,0)');
    band.addColorStop(0.5, `rgba(255,255,255,${0.06 + Math.random() * 0.12})`);
    band.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = band;
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= 512; x += 32) ctx.lineTo(x, y + Math.sin(x * 0.02 + i) * 12 - h);
    for (let x = 512; x >= 0; x -= 32) ctx.lineTo(x, y + Math.sin(x * 0.02 + i) * 12 + h);
    ctx.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
const stormTexture = makeStormTexture();
const stormWall = new THREE.Mesh(
  new THREE.CylinderGeometry(1, 1, 150, 160, 1, true),
  new THREE.MeshBasicMaterial({ map: stormTexture, color: '#9a5cff', transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false, fog: true }),
);
stormWall.position.y = 55;
stormWall.visible = false;
stormWall.renderOrder = 2;
scene.add(stormWall);

function makeGlowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createLinearGradient(0, 0, 0, 64);
  gradient.addColorStop(0, 'rgba(255,255,255,0)');
  gradient.addColorStop(1, 'rgba(255,255,255,1)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 4, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
const nextZoneRing = new THREE.Mesh(
  new THREE.CylinderGeometry(1, 1, 70, 96, 1, true),
  new THREE.MeshBasicMaterial({ map: makeGlowTexture(), color: '#ffffff', transparent: true, opacity: 0.4, side: THREE.DoubleSide, depthWrite: false, fog: false }),
);
nextZoneRing.position.y = 25;
nextZoneRing.visible = false;
scene.add(nextZoneRing);

const markerColors = ['#ffd84a'];
const markerBeams = markerColors.map((color) => {
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.4, 0.4, 150, 8, 1, true),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide }),
  );
  beam.visible = false;
  scene.add(beam);
  return beam;
});

function pickNextZone() {
  const phase = activePhases[Math.min(storm.index, activePhases.length - 1)];
  const maxOffset = Math.max(0, storm.radius - phase.radius) * 0.8;
  // the next circle always ends up over land (the coast has deep bays)
  for (let tries = 0; tries < 60; tries++) {
    const angle = Math.random() * TAU, offset = Math.sqrt(Math.random()) * maxOffset;
    storm.nextCenter.set(storm.center.x + Math.cos(angle) * offset, storm.center.y + Math.sin(angle) * offset);
    if (landEdge(storm.nextCenter.x, storm.nextCenter.y) < (storm.index === 0 ? 0.45 : 0.7)) break;
    if (tries === 59) storm.nextCenter.set(storm.center.x * 0.5, storm.center.y * 0.5);
  }
  storm.nextRadius = phase.radius;
}

function resetStorm() {
  storm.index = 0;
  storm.stage = 'wait';
  storm.stageTime = 0;
  storm.center.set(matchIsland.x, matchIsland.z);
  storm.radius = stormStart;
  storm.fromCenter.set(matchIsland.x, matchIsland.z);
  storm.fromRadius = stormStart;
  pickNextZone();
  storm.damage = activePhases[0].damage;
  storm.remaining = activePhases[0].wait;
  stormWall.visible = true;
  nextZoneRing.visible = false;
}

const inCircle = (x, z, cx, cz, r) => Math.hypot(x - cx, z - cz) <= r;
const outsideStorm = (x, z) => !inCircle(x, z, storm.center.x, storm.center.y, storm.radius);

/* =====================================================================
   World, bus, player & bots
   ===================================================================== */
makeWorld();
const bus = skipWhenHidden(makeBus());
bus.visible = false;
loadPlayerModel();
const playerMesh = makeCharacter(DEFAULT_SKINS[0], Object.keys(WEAPONS));
scene.add(playerMesh);
const playerGlider = makeGlider('#4f9cc4');
playerGlider.visible = false;
scene.add(playerGlider);
setCharacterVisible(playerMesh, false);

const botOutfits = DEFAULT_SKINS.slice(1);
// what bots land with (they upgrade from chests); per-weapon bot handling: range, damage per hit, shots per burst,
// time between shots in a burst, rest between bursts, magazine and reload time
const botWeaponPool = ['SIDEARM', 'SIDEARM', 'RANGER AR', 'PUMP SHOTGUN', 'SIDEARM', 'RANGER AR'];
const botWeaponStats = {
  PICKAXE: { range: 3.2, damage: 20, burst: 1, gap: 0, rest: [0.6, 0.8], mag: Infinity, reload: 0, tier: -1, melee: true },
  SIDEARM: { range: 36, damage: 9, burst: 3, gap: 0.17, rest: [0.45, 0.85], mag: 12, reload: 1.2, tier: 0 },
  'RANGER AR': { range: 58, damage: 7.5, burst: 5, gap: 0.12, rest: [0.5, 1.0], mag: 30, reload: 1.8, tier: 1 },
  'PUMP SHOTGUN': { range: 19, damage: 36, burst: 1, gap: 0, rest: [0.85, 1.15], mag: 8, reload: 2.4, tier: 1, shotgun: true },
  'BURST RIFLE': { range: 58, damage: 8, burst: 3, gap: 0.08, rest: [0.4, 0.75], mag: 30, reload: 1.9, tier: 2 },
};
const BOT_VS_BOT = 0.28; // bots hurt each other a bit less than they hurt you, so the island doesn't empty in minutes
const MATCH_PLAYERS = 30; // you + 29 bots (friends take bots' places)
const bots = Array.from({ length: MATCH_PLAYERS - 1 }, (_, index) => {
  const weapon = botWeaponPool[index % botWeaponPool.length];
  const mesh = makeCharacter(botOutfits[index % botOutfits.length], WEAPON_NAMES, 1 + (index % (OUTFIT_VARIANTS.length - 1)));
  scene.add(mesh);
  const glider = makeGlider(['#c9604a', '#7a62b8', '#d9a636', '#4aa37a', '#b8b8c4'][index % 5]);
  glider.visible = false;
  scene.add(glider);
  const bot = {
    id: index + 1, mesh, glider, weapon, held: weapon, stats: botWeaponStats[weapon],
    heals: Object.fromEntries(CONSUMABLES.map((name) => [name, 0])), using: null, magLeft: 12, reloadUntil: 0,
    noise: null, retreat: null, lootChest: null, lootScan: 0, lootSince: 0, banned: new Map(), lastSeen: -99,
    strafeT: 0, strafeDir: 1, jumpT: 1, grounded: true, skill: 1, airborne: false,
    pos: new THREE.Vector3(), target: new THREE.Vector3(), wander: new THREE.Vector3(),
    dropAt: 0, status: 'bus', health: 100, cooldown: 1, burstLeft: 0, scan: 0, enemy: null,
    facing: 0, zoneIndex: -1, smart: Math.random(), engaged: 0, vy: 0, stuck: 0, detour: 0, detours: 0, detourTarget: new THREE.Vector3(), entering: null, watchX: 0, watchZ: 0, watchT: 0,
  };
  mesh.userData.hitBoxes.forEach((box) => { box.userData.bot = bot; });
  setCharacterVisible(mesh, false);
  return bot;
});

const player = {
  pos: new THREE.Vector3(0, 60, 0), yaw: 0, pitch: -0.3, jumpVelocity: 0, grounded: false,
  health: 100, shield: 0, alive: true, eliminations: 0,
  slots: [null, null, null, null, null], active: -1, pools: { light: 0, medium: 0, shells: 0 },
  lastShot: -10, using: null, reloading: false, bloom: 0, reloadStart: 0, reloadEnd: 0, swapStart: -10, swingStart: -10,
  aiming: false, sprinting: false, crouching: false, stormTick: 0, deathCause: '',
  mats: 0, build: null, // materials, and the piece in your hands in build mode ('wall' | 'floor' | 'ramp')
};
// the held item: the pickaxe (active = -1) or one of the five weapon slots
const activeSlot = () => (player.active >= 0 ? player.slots[player.active] : null);
Object.defineProperties(player, {
  weapon: { get: () => (activeSlot() ? activeSlot().name : 'PICKAXE') },
  ammo: {
    get: () => (activeSlot() ? activeSlot().ammo : 0),
    set: (value) => { if (activeSlot()) activeSlot().ammo = value; },
  },
  reserve: {
    get: () => player.pools[WEAPONS[player.weapon].ammo] ?? 0,
    set: (value) => { const type = WEAPONS[player.weapon].ammo; if (type) player.pools[type] = value; },
  },
});

/* ---- match state ---- */
let busAltitude = 92; // high enough to glide a long way across the big island
let busLength = 66;
const busRoute = { start: new THREE.Vector3(), end: new THREE.Vector3(), dir: new THREE.Vector3(1, 0, 0), dropIn: 0, dropOut: busLength, done: false };
let state = 'menu';
let mode = 'solo'; // lobby choice: 'solo' | 'squad' | 'versus' (you and your friends against each other)
let matchMode = 'solo'; // the mode of the match being played
const isParty = (m = mode) => m === 'squad' || m === 'versus';
const VERSUS_MAX = 8;
const partyMax = () => (mode === 'versus' ? VERSUS_MAX : SQUAD_MAX);
let matchTime = 0;
let busTime = 0;
let cameraDistance = 6.6;
const shoulderOffset = 2.0;
let insideHouse = null;
let locked = false;
let toastTimer = 0;
let resultSet = false;
let fireHeld = false;
let aimHeld = false;
let hitMarkerTimer = 0;
let aliveCount = MATCH_PLAYERS;
let mapOpen = false;
let lockFailed = false;
let dragging = false;
const markers = [];
// how far you can look down / up (radians): on foot almost straight down at your feet, and well up at the sky
const pitchMin = () => (state === 'ground' ? -1.3 : -1.2);
const pitchMax = () => (state === 'ground' ? 1.15 : 0.9);
const forward = new THREE.Vector3();
const right = new THREE.Vector3();
const move = new THREE.Vector3();
const desiredCamera = new THREE.Vector3();
const cameraLook = new THREE.Vector3();
const moveSpeed = 11;
const muzzlePoint = new THREE.Vector3();
const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
const tmpC = new THREE.Vector3();
const upAxis = new THREE.Vector3(0, 1, 0);

const ui = {};
for (const id of ['menu', 'hud', 'toast', 'phase-label', 'phase-subtitle', 'bus-banner', 'bus-sub', 'drop-button', 'landed-banner', 'health-bar', 'health-value',
  'shield-bar', 'shield-value', 'elimination-count', 'ammo-count', 'weapon-name', 'weapon-glyph', 'use-progress', 'use-label', 'use-bar', 'use-time', 'players-alive', 'map-location', 'damage-numbers',
  'interact-prompt', 'crosshair', 'damage-flash', 'result-screen', 'result-title', 'result-copy', 'result-place', 'touch-controls', 'map-canvas', 'reload-bar',
  'map-overlay', 'map-full', 'map-clear', 'map-close', 'waypoints', 'hotbar', 'crouch-tag', 'squad-hud', 'mate-tags', 'storm-phase', 'storm-label', 'storm-time', 'storm-progress', 'storm-detail', 'storm-overlay', 'storm-warning', 'storm-panel',
  'mats-count', 'build-bar', 'piece-hp', 'piece-name', 'piece-bar', 'piece-value']) {
  ui[id] = document.getElementById(id);
}
const mapCtx = ui['map-canvas'].getContext('2d');
const hotbarSlots = [...document.querySelectorAll('#hotbar .slot')];
const fullMapCtx = ui['map-full'].getContext('2d');
const FULL_MAP = 720;
const setText = (el, text) => { if (el._text !== text) { el._text = text; el.textContent = text; } };
/** The drawing of an item for the hotbar and the inventory (the old symbol if there's none). */
const itemIcon = (info) => (info ? ITEM_ICONS[info.model] || info.glyph : '');
const setHTML = (el, html) => { if (el._html !== html) { el._html = html; el.innerHTML = html; } };
/** Per-frame style writes: only touch the DOM when the value really changes. */
const setStyle = (el, prop, value) => { const k = `_s_${prop}`; if (el[k] !== value) { el[k] = value; el.style[prop] = value; } };

/* =====================================================================
   HUD helpers
   ===================================================================== */
function tryLock() {
  if (!matchMedia('(pointer: fine)').matches || locked || mapOpen || invOpen || pauseOpen || state === 'menu') return;
  try {
    const result = renderer.domElement.requestPointerLock?.();
    result?.catch?.(() => { lockFailed = true; });
  } catch { lockFailed = true; }
}
function showToast(message) {
  ui.toast.textContent = message;
  ui.toast.classList.add('visible');
  toastTimer = 2.1;
}
function updatePhase(label, subtitle) {
  setText(ui['phase-label'], label);
  setText(ui['phase-subtitle'], subtitle);
  // no hints up there any more: only who you're watching, once you're out
  const show = label === 'ELIMINATED';
  ui['phase-label'].classList.toggle('hidden', !show);
  ui['phase-subtitle'].classList.toggle('hidden', !show);
}
const formatClock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
function countAlive() {
  let n = player.alive ? 1 : 0;
  for (const rec of net.remote.values()) if (rec.alive && !rec.left) n++;
  for (const bot of bots) if (bot.status !== 'dead') n++;
  return n;
}
function syncHud() {
  const weapon = WEAPONS[player.weapon];
  ui['health-bar'].style.width = `${player.health}%`;
  setText(ui['health-value'], String(Math.ceil(player.health)));
  ui['shield-bar'].style.width = `${clamp(player.shield, 0, 100)}%`;
  setText(ui['shield-value'], String(Math.ceil(player.shield)));
  setText(ui['elimination-count'], String(player.eliminations));
  setText(ui['ammo-count'], weapon.melee ? 'MELEE'
    : weapon.consumable ? (player.using ? `${weapon.label}…` : `×${activeSlot().count} · CLICK TO USE · ${weapon.kind === 'shield' ? `+${weapon.amount} SHIELD` : `+${weapon.amount} HP`}${weapon.cap < 100 ? ` (MAX ${weapon.cap})` : ''}`)
      : player.reloading ? 'RELOADING…' : `${player.ammo} / ${player.reserve} ${AMMO_NAMES[weapon.ammo]}`);
  setText(ui['weapon-name'], edit.b ? `EDIT · ${edit.b.label}` : player.build ? `BUILD · ${BUILD_LABELS[player.build]}` : player.weapon);
  if (edit.b) setText(ui['ammo-count'], !matchMedia('(pointer: fine)').matches ? 'TAP TILES · OK TO CONFIRM' : 'CLICK TILES · G CONFIRM · RIGHT CLICK RESET');
  else if (player.build) setText(ui['ammo-count'], `${BUILD_COST} MATS · CLICK TO PLACE`);
  setHTML(ui['weapon-glyph'], itemIcon(weapon));
  setText(ui['mats-count'], String(player.mats));
  ui['mats-count'].parentElement.classList.toggle('low', player.mats < BUILD_COST);
  for (const el of ui['build-bar'].children) el.classList.toggle('active', el.dataset.build === player.build);
  $('#touch-build').classList.toggle('active', !!player.build);
  $('#touch-edit').classList.toggle('active', !!edit.b);
  setText($('#touch-edit'), edit.b ? 'OK' : 'EDIT');
  ui.hud.classList.toggle('editing', !!edit.b);
  setText($('#touch-build'), player.build ? BUILD_LABELS[player.build] : 'BUILD');
  ui.hud.classList.toggle('building', !!player.build);
  for (const el of hotbarSlots) {
    const index = Number(el.dataset.slot);
    const item = index < 0 ? { name: 'PICKAXE' } : player.slots[index];
    const info = item && WEAPONS[item.name];
    el.classList.toggle('active', index === player.active && !player.build);
    el.classList.toggle('empty', !item);
    el.dataset.rarity = info ? info.rarity : '';
    el.title = item ? item.name : `Slot ${index + 1} (empty)`;
    setHTML(el.querySelector('.glyph'), itemIcon(info));
    const small = el.querySelector('small');
    if (small) setText(small, !info || info.melee ? '' : info.consumable ? `×${item.count}` : String(item.ammo));
    el.classList.toggle('consumable', !!(info && info.consumable));
  }
  aliveCount = countAlive();
  setText(ui['players-alive'], String(aliveCount));
  if (invOpen) renderInventory();
}

/* =====================================================================
   Bus
   ===================================================================== */
function planBusRoute() {
  const angle = Math.random() * TAU;
  const dir = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
  const perp = new THREE.Vector3(-dir.z, 0, dir.x);
  const offset = (Math.random() - 0.5) * 140;
  const isl = matchIsland, edge = isl.max + 40;
  busRoute.dir.copy(dir);
  busRoute.start.copy(dir).multiplyScalar(-edge).addScaledVector(perp, offset * (isl.max / MAX_COAST));
  busRoute.end.copy(dir).multiplyScalar(edge).addScaledVector(perp, offset * (isl.max / MAX_COAST));
  busRoute.start.x += isl.x; busRoute.start.z += isl.z;
  busRoute.end.x += isl.x; busRoute.end.z += isl.z;
  // the doors are open only over the island itself: inside the edge of the play area (jumping before it used to
  // throw you onto the edge, in front of the bus)
  let first = -1, last = -1;
  for (let i = 0; i <= 400; i++) {
    const t = i / 400;
    const x = lerp(busRoute.start.x, busRoute.end.x, t), z = lerp(busRoute.start.z, busRoute.end.z, t);
    if (landEdge(x, z) < PLAY_EDGE - 0.05) { if (first < 0) first = t; last = t; }
  }
  if (first < 0) { first = 0.3; last = 0.7; }
  busRoute.dropIn = first * busLength;
  busRoute.dropOut = last * busLength;
  busRoute.autoDrop = Math.max(busRoute.dropIn + 4, busRoute.dropOut - 0.8);
  busRoute.done = false;
  busRoute.left = false;
}

function updateBus(dt) {
  if (!bus.visible) return;
  busTime += dt;
  const t = Math.min(busTime / busLength, 1);
  bus.position.lerpVectors(busRoute.start, busRoute.end, t);
  bus.position.y = busAltitude + Math.sin(busTime * 0.7) * 0.5;
  bus.rotation.set(0, -Math.atan2(busRoute.dir.z, busRoute.dir.x), Math.sin(busTime * 0.9) * 0.02);
  bus.userData.flame.scale.x = 1 + Math.sin(busTime * 31) * 0.18;
  bus.userData.balloon.rotation.z = Math.sin(busTime * 0.8) * 0.035;
  bus.userData.balloon.rotation.x = Math.sin(busTime * 0.55 + 1) * 0.03;
  bus.userData.flag.rotation.y = Math.sin(busTime * 9) * 0.35;
  for (const rotor of bus.userData.rotors) rotor.rotation.y += dt * 38;
  bus.userData.vanFlame.scale.x = 1 + Math.sin(busTime * 27) * 0.2;
  if (!busRoute.done && busTime >= busRoute.autoDrop) {
    busRoute.done = true;
    if (!isClient()) bots.forEach(dropBot);
    if (state === 'bus') beginDrop(true);
    showToast(matchIsland === ISLANDS.arena ? 'THE VAN HAS LEFT THE ISLAND' : 'THE BUS HAS LEFT THE ISLAND');
  }
  if (busTime >= busLength) {
    // The bus keeps flying off the map, climbs and vanishes.
    const over = busTime - busLength;
    bus.position.addScaledVector(busRoute.dir, over * 26);
    bus.position.y += over * over * 4;
    const k = clamp(over / 3, 0, 1);
    bus.scale.setScalar(BUS_SCALE * Math.max(0.001, 1 - k * k));
    if (k >= 1) { bus.visible = false; bus.scale.setScalar(BUS_SCALE); }
  }
}

const busDoorsOpen = () => busTime >= busRoute.dropIn;
function beginDrop(auto = false) {
  if (state !== 'bus') return;
  if (!auto && !busDoorsOpen()) {
    showToast(`DOORS OPEN IN ${Math.max(1, Math.ceil(busRoute.dropIn - busTime))}S · WAIT TO BE OVER THE ISLAND`);
    return;
  }
  state = 'gliding';
  player.pos.copy(bus.position);
  player.pos.y -= 3.5 * BUS_SCALE;
  if (auto) {
    player.yaw = Math.atan2(player.pos.x - matchIsland.x, player.pos.z - matchIsland.z);
    player.pitch = -0.3;
  }
  player.pitch = clamp(player.pitch, -1.2, 0.9);
  player.grounded = false;
  setCharacterVisible(playerMesh, true);
  playerGlider.visible = true;
  playerMesh.position.copy(player.pos);
  resetRig(playerMesh, player.pos.x, player.pos.z, player.yaw + Math.PI);
  ui['bus-banner'].classList.add('hidden');
  ui['landed-banner'].classList.remove('hidden');
  updatePhase('GLIDE TO THE ISLAND', 'Steer toward a landing spot');
  showToast('GLIDER DEPLOYED');
  if (!isClient()) bots.forEach((bot) => { if (bot.mate) dropBot(bot); });
}

/* =====================================================================
   Match flow
   ===================================================================== */
function startMatch(netStart = null) {
  initAudio();
  const guest = !!(netStart && netStart.t === 'start');
  matchMode = guest ? netStart.mode || 'squad' : mode;
  const versus = matchMode === 'versus';
  setMatchIsland(versus ? ISLANDS.arena : ISLANDS.main);
  const friends = !guest && isParty(matchMode) && net.role === 'host'
    ? squad.members.filter((m) => m.friend && net.conns.get(m.id) && net.conns.get(m.id).open) : [];
  net.online = guest || friends.length > 0;
  player.place = null;
  player.killer = '';
  net.fx.length = 0;
  net.sendClock = 0;
  clearRemotes();
  state = 'bus';
  matchTime = 0;
  busTime = 0;
  resultSet = false;
  fireHeld = false;
  aimHeld = false;
  clearDrops();
  resetDestruction(); // every wall and tree back up, no builds
  player.mats = 0;
  player.build = null;
  pieceView.piece = null;
  pieceView.until = 0;
  spawnFloorLoot();
  setInventoryOpen(false);
  ui['use-progress'].classList.add('hidden');
  if (guest) {
    const r = netStart.route;
    busRoute.start.set(r[0], r[1], r[2]);
    busRoute.end.set(r[3], r[4], r[5]);
    busRoute.dir.set(r[6], r[7], r[8]);
    busRoute.dropIn = r[9];
    busRoute.dropOut = r[10];
    busRoute.autoDrop = r[11];
    busRoute.done = false;
    busRoute.left = false;
  } else planBusRoute();
  Object.assign(player, {
    health: 100, shield: 0, alive: true, eliminations: 0, using: null,
    slots: [null, null, null, null, null], active: -1, pools: { light: 0, medium: 0, shells: 0 }, // like Fortnite: just the pickaxe
    pitch: -0.35, jumpVelocity: 0, grounded: false, reloading: false, lastShot: -10, swapStart: -10, swingStart: -10,
    aiming: false, sprinting: false, crouching: false, stormTick: 0, deathCause: '',
    yaw: Math.atan2(-busRoute.dir.x, -busRoute.dir.z) + 0.55,
  });
  player.pos.copy(busRoute.start);
  player.pos.y = busAltitude;
  const window = Math.max(4, busRoute.autoDrop - busRoute.dropIn - 1.5);
  // squads: your AI teammates are team 0 with you; everyone else plays in squads of 4 (or alone in solo)
  // versus: only the AI opponents added in the lobby play, everyone for themselves
  const mates = matchMode === 'squad' && !guest ? squad.members.filter((member) => member.bot) : [];
  const rivals = versus && !guest ? squad.members.filter((member) => member.bot) : [];
  const humans = isParty(matchMode) && !guest ? 1 + friends.length : 1;
  bots.forEach((bot, index) => {
    if (guest) {
      const e = netStart.bots[index];
      bot.team = e[0];
      bot.mate = !!e[1];
      bot.name = e[2];
      bot.colorIndex = e[3] >= 0 ? e[3] : undefined;
      bot.mateIndex = e[4];
    } else {
      bot.mate = index < mates.length;
      bot.mateIndex = index;
      bot.name = bot.mate ? mates[index].name : versus && rivals[index] ? rivals[index].name : `PLAYER ${bot.id}`;
      bot.colorIndex = bot.mate ? squad.members.indexOf(mates[index]) : undefined;
      // humans + AI mates fill team 0; everyone else plays in squads of 4 (or alone in solo)
      bot.team = bot.mate ? 0 : matchMode === 'squad' ? 1 + Math.floor((index - mates.length) / 4) : 1 + index;
    }
    bot.netTarget = null;
    bot.status = 'bus';
    bot.health = 100;
    // like you, bots land with no shield and just a pickaxe, then loot chests for weapons, heals and shields
    bot.shield = 0;
    setBotWeapon(bot, 'PICKAXE');
    for (const name of CONSUMABLES) bot.heals[name] = 0;
    bot.skill = bot.mate ? 1.05 : rand(0.85, 1.12);
    bot.mats = Math.round(rand(60, 140)); // (enough for a few panic walls; more from chests)
    bot.lastBuild = -99;
    bot.coverSeen = -99;
    bot.rush = null;
    bot.rushNext = 0;
    bot.fallPeak = null;
    Object.assign(bot, { using: null, noise: null, assist: null, buddy: null, buddyKey: '', retreat: null, revenge: null, lootChest: null, lootScan: rand(0, 2), lastSeen: -99, reloadUntil: 0, swingStart: -9, vy: 0, grounded: true, airborne: false });
    bot.banned.clear();
    bot.dropAt = bot.mate ? Infinity : busRoute.dropIn + 0.6 + (index / (bots.length - 1)) * window + (Math.random() - 0.5) * 0.8;
    bot.cooldown = 1 + Math.random() * 2;
    bot.burstLeft = 0;
    bot.enemy = null;
    bot.scan = Math.random() * 0.3;
    bot.zoneIndex = -1;
    bot.wander.set(0, 0, 0);
    setCharacterVisible(bot.mesh, false);
    bot.glider.visible = false;
  });
  // keep the match at MATCH_PLAYERS: each friend who joins takes a bot's place
  if (!guest) {
    bots.forEach((bot, index) => {
      if (versus ? index >= rivals.length : index >= bots.length + 1 - humans) { bot.status = 'dead'; bot.dropAt = Infinity; }
    });
  }
  chests.forEach((chest) => { chest.opened = false; updateChestInstances(chest); });
  resetStorm();
  clearMarkers();
  setMapOpen(false, false);
  bus.visible = true;
  bus.scale.setScalar(BUS_SCALE);
  bus.position.copy(busRoute.start);
  bus.position.y = busAltitude;
  setCharacterVisible(playerMesh, false);
  playerGlider.visible = false;
  ui.menu.classList.add('hidden');
  ui['result-screen'].classList.add('hidden');
  ui.hud.classList.remove('hidden');
  closePause();
  setHintsOpen(settings.hints);
  ui['bus-banner'].classList.remove('hidden');
  ui['landed-banner'].classList.add('hidden');
  ui['touch-controls'].classList.toggle('hidden', matchMedia('(pointer: fine)').matches);
  ui['storm-overlay'].classList.remove('active');
  ui['storm-warning'].classList.add('hidden');
  updatePhase(matchMode === 'versus' ? 'VAN IN FLIGHT' : 'BUS IN FLIGHT', 'Look around, then choose your drop');
  if (guest) {
    for (const human of netStart.players) if (human.id !== net.myId) makeRemote(human.id, human.name, human.color);
  } else if (net.online) {
    for (const friend of friends) makeRemote(friend.id, friend.name, squad.members.indexOf(friend));
    const players = [{ id: net.myId, name: squad.members[0].name, color: 0 },
      ...friends.map((friend) => ({ id: friend.id, name: friend.name, color: squad.members.indexOf(friend) }))];
    const v = (vec) => [r2(vec.x), r2(vec.y), r2(vec.z)];
    broadcast({
      t: 'start',
      mode: matchMode,
      route: [...v(busRoute.start), ...v(busRoute.end), ...v(busRoute.dir), busRoute.dropIn, busRoute.dropOut, busRoute.autoDrop],
      bots: bots.map((bot) => [bot.team, bot.mate ? 1 : 0, bot.name, bot.colorIndex ?? -1, bot.mateIndex]),
      players,
    });
  }
  buildSquadHud();
  syncHud();
  tryLock();
}

function toMenu() {
  closePause();
  if (net.online) {
    const inMatch = state === 'bus' || state === 'gliding' || state === 'ground' || state === 'spectate';
    if (inMatch && net.role === 'host') broadcast({ t: 'end', won: false, place: 0, cause: 'leader-left' });
    if (inMatch && net.role === 'client' && net.hostConn && net.hostConn.open) net.hostConn.send({ t: 'quit' });
  }
  net.online = false;
  clearRemotes();
  setInventoryOpen(false);
  clearDrops();
  player.using = null;
  state = 'menu';
  setMapOpen(false, false);
  clearMarkers();
  document.exitPointerLock?.();
  fireHeld = false;
  aimHeld = false;
  ui.hud.classList.add('hidden');
  ui['result-screen'].classList.add('hidden');
  ui.menu.classList.remove('hidden');
  ui['interact-prompt'].classList.add('hidden');
  ui['storm-overlay'].classList.remove('active');
  ui['mate-tags'].textContent = '';
  mateTagEls.clear();
  bus.visible = false;
  playerGlider.visible = false;
  setCharacterVisible(playerMesh, false);
  bots.forEach((bot) => { setCharacterVisible(bot.mesh, false); bot.glider.visible = false; });
  stormWall.visible = false;
  nextZoneRing.visible = false;
  tracerPool.forEach((mesh) => { mesh.visible = false; });
  renderLobby();
}

function finishMatch(won, cause = '', place = null) {
  if (resultSet) return;
  resultSet = true;
  closePause();
  setInventoryOpen(false);
  state = 'result';
  setMapOpen(false, false);
  document.exitPointerLock?.();
  const rivals = new Set(bots.filter((bot) => bot.status !== 'dead' && !bot.mate).map((bot) => bot.team));
  const squadGame = matchMode !== 'versus' && (bots.some((bot) => bot.mate) || net.remote.size > 0);
  const placed = place || rivals.size + 1;
  ui['result-place'].textContent = cause === 'leader-left' ? '' : `#${won ? 1 : placed}`;
  ui['result-screen'].classList.toggle('won', !!won && cause !== 'leader-left');
  ui['result-title'].textContent = cause === 'leader-left' ? 'MATCH ENDED' : won ? (squadGame ? 'SQUAD VICTORY' : matchMode === 'versus' ? 'LAST ONE STANDING' : 'ISLAND CHAMPION') : cause === 'the storm' ? 'LOST TO THE STORM' : cause === 'fall' ? 'FELL TO YOUR DEATH' : 'ELIMINATED';
  const by = !won && player.killer ? `Eliminated by ${player.killer}. ` : '';
  ui['result-copy'].textContent = cause === 'leader-left' ? 'The squad leader left the match.'
    : won ? `${squadGame ? 'Your squad' : 'You'} outlasted ${matchMode === 'versus' ? 'everyone' : 'the island'}. ${player.eliminations} eliminations.`
      : `${by}${squadGame ? 'Your squad' : 'You'} placed ${ordinal(placed)}. ${player.eliminations} eliminations.`;
  ui['result-screen'].classList.remove('hidden');
  ui['storm-overlay'].classList.remove('active');
}

/* =====================================================================
   Loot, weapons, healing
   ===================================================================== */
/** Select the pickaxe (-1) or slot 0-4. Empty slots can't be selected. */
function selectSlot(index, force = false) {
  if (index >= 0 && !player.slots[index]) { playTone(150, 0.05, 0.05, 'square'); return false; }
  const wasBuilding = !!player.build;
  player.build = null; // a weapon key puts the blueprints away
  if (index === player.active && !force) { if (wasBuilding) syncHud(); return false; }
  cancelUse();
  player.active = index;
  cancelReload();
  player.swapStart = matchTime;
  if (sounds.equip) playSample('equip', { volume: 0.6, rate: index < 0 ? 0.85 : 1 });
  else playTone(index < 0 ? 360 : 520, 0.04, 0.06, 'triangle');
  syncHud();
  return true;
}
function cycleSlot(step) {
  const order = [-1, 0, 1, 2, 3, 4].filter((i) => i < 0 || player.slots[i]);
  const at = order.indexOf(player.active);
  selectSlot(order[(at + step + order.length) % order.length]);
}
/** The best thing to hold after the held stack runs out: a gun if there is one, else the pickaxe. */
function fallbackSlot() {
  const gun = player.slots.findIndex((slot) => slot && !WEAPONS[slot.name].consumable);
  if (gun >= 0) return gun;
  return player.slots.findIndex((slot) => slot);
}
/**
 * Put a weapon in the first free slot. Duplicates just give ammo. With a full inventory the weapon
 * replaces the held slot (the old item drops at your feet); holding the pickaxe it stays on the ground.
 */
function giveWeapon(name, ammo = 0, loaded = null) {
  const info = WEAPONS[name];
  if (info.ammo) player.pools[info.ammo] += ammo;
  const existing = player.slots.findIndex((slot) => slot && slot.name === name);
  if (existing >= 0) {
    if (loaded && info.ammo) player.pools[info.ammo] += loaded;
    return { index: existing, duplicate: true };
  }
  let index = player.slots.findIndex((slot) => !slot);
  let replaced = null;
  if (index < 0) {
    if (player.active < 0) return { full: true };
    index = player.active;
    replaced = player.slots[index];
    dropItem(replaced, player.pos);
  }
  player.slots[index] = { name, ammo: loaded ?? info.mag };
  if (player.active < 0 || index === player.active) selectSlot(index, true);
  return { index, replaced: replaced && replaced.name };
}
function equipWeapon(name, ammo) { return giveWeapon(name, ammo); }
/** Stack heals / shields into the inventory. Returns how many didn't fit. */
function giveItem(name, count) {
  const info = WEAPONS[name];
  let left = count;
  for (const slot of player.slots) {
    if (!left) break;
    if (slot && slot.name === name && slot.count < info.stack) {
      const add = Math.min(left, info.stack - slot.count);
      slot.count += add;
      left -= add;
    }
  }
  while (left > 0) {
    const free = player.slots.findIndex((slot) => !slot);
    if (free < 0) break;
    const add = Math.min(left, info.stack);
    player.slots[free] = { name, count: add };
    left -= add;
  }
  return left;
}

/* ---- loot lying on the ground: chest loot, floor loot, swapped and dropped items, ammo boxes ---- */
const drops = [];
const RARITY_COLORS = { common: '#cfd6c8', uncommon: '#7ee06a', rare: '#5fb4ff', epic: '#c780ff' };
const dropRingGeometry = new THREE.RingGeometry(0.5, 0.78, 28).rotateX(-Math.PI / 2);
const dropBeamGeometry = new THREE.CylinderGeometry(0.06, 0.32, 3.2, 10, 1, true).translate(0, 1.6, 0);
const dropMaterials = {};
function dropMaterial(rarity, opacity) {
  const key = `${rarity}|${opacity}`;
  if (!dropMaterials[key]) {
    dropMaterials[key] = new THREE.MeshBasicMaterial({ color: RARITY_COLORS[rarity] || '#ffffff', transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
  }
  return dropMaterials[key];
}
const AMMO_BOX = { light: ['#c9cfc0', 0.34, 0.22, 0.26], medium: ['#7f9a5a', 0.44, 0.28, 0.3], shells: ['#c4453a', 0.4, 0.26, 0.3] };
const AMMO_AMOUNT = { light: 24, medium: 30, shells: 8 };
const ammoProtos = {};
function ammoModel(type) {
  if (!ammoProtos[type]) {
    const [color, w, h, d] = AMMO_BOX[type];
    ammoProtos[type] = new THREE.Mesh(bakeParts([
      [new THREE.BoxGeometry(w, h, d), color],
      [new THREE.BoxGeometry(w + 0.02, 0.05, d + 0.02), '#2b302d', 0, h * 0.25, 0],
      [new THREE.BoxGeometry(w * 0.5, 0.03, d * 0.4), '#e8b857', 0, h / 2 + 0.01, 0],
    ]), gunMatteMaterial);
  }
  return ammoProtos[type].clone();
}
/**
 * Put an item on the ground near `at`. item = { name, ammo } (weapon), { name, count } (heal/shield)
 * or { ammoType, amount } (ammo box). With `fling` it pops out in an arc (chest loot) towards `toward`.
 */
function dropItem(item, at, spread = 1.4, fling = false, toward = null) {
  if (!item) return null;
  const kind = item.ammoType ? 'ammo' : WEAPONS[item.name].consumable ? 'item' : 'weapon';
  const info = kind === 'ammo' ? null : WEAPONS[item.name];
  let angle = Math.random() * TAU;
  if (toward) angle = Math.atan2(toward.z - at.z, toward.x - at.x) + rand(-0.9, 0.9);
  const tx = at.x + Math.cos(angle) * spread, tz = at.z + Math.sin(angle) * spread;
  const group = skipWhenHidden(new THREE.Group()); // (loot far away is hidden: no matrix updates for it)
  const model = kind === 'ammo' ? ammoModel(item.ammoType) : getWeaponModel(info.model);
  model.position.y = kind === 'ammo' ? 0.2 : 0.6;
  if (kind === 'weapon') model.rotation.z = Math.PI / 2;
  group.add(model);
  if (kind !== 'ammo') {
    const ring = new THREE.Mesh(dropRingGeometry, dropMaterial(info.rarity, 0.5));
    ring.position.y = 0.06;
    group.add(ring);
    group.add(new THREE.Mesh(dropBeamGeometry, dropMaterial(info.rarity, 0.3)));
  }
  scene.add(group);
  const drop = { item: { ...item }, kind, group, model, x: tx, y: 0, z: tz, vx: 0, vy: 0, vz: 0, flying: false, spin: Math.random() * TAU };
  if (fling) {
    // pop out of the chest and land ~spread metres away
    const T = 0.65;
    drop.x = at.x; drop.z = at.z; drop.y = at.y + 1.3;
    drop.vx = (tx - at.x) / T; drop.vz = (tz - at.z) / T; drop.vy = 6.5;
    drop.flying = true;
  } else drop.y = groundAt(tx, tz, at.y + 1);
  group.position.set(drop.x, drop.y, drop.z);
  drops.push(drop);
  if (drops.length > 220) removeDrop(drops.find((d) => d.kind === 'ammo') || drops[0]);
  return drop;
}
function removeDrop(drop) {
  const i = drops.indexOf(drop);
  if (i < 0) return;
  scene.remove(drop.group);
  drops.splice(i, 1);
}
function clearDrops() {
  while (drops.length) removeDrop(drops[drops.length - 1]);
}
function updateDrops(dt) {
  const cx = camera.position.x, cz = camera.position.z;
  for (let i = drops.length - 1; i >= 0; i--) {
    const drop = drops[i];
    if (drop.flying) {
      drop.vy -= 24 * dt;
      drop.x += drop.vx * dt;
      drop.z += drop.vz * dt;
      drop.y += drop.vy * dt;
      const ground = groundAt(drop.x, drop.z, drop.y + 0.6);
      if (drop.vy < 0 && drop.y <= ground) { drop.y = ground; drop.flying = false; }
      drop.group.position.set(drop.x, drop.y, drop.z);
    }
    const visible = Math.abs(drop.x - cx) < 95 && Math.abs(drop.z - cz) < 95;
    drop.group.visible = visible;
    if (visible) {
      drop.spin += dt * 1.6;
      drop.model.rotation.y = drop.spin;
      if (drop.kind !== 'ammo') drop.model.position.y = 0.6 + Math.sin(matchTime * 2.4 + drop.x) * 0.08;
    }
    // ammo is picked up just by walking over it
    if (drop.kind === 'ammo' && !drop.flying && state === 'ground' && player.alive
      && Math.abs(drop.x - player.pos.x) < 1.9 && Math.abs(drop.z - player.pos.z) < 1.9 && Math.abs(drop.y - player.pos.y) < 2.5) {
      player.pools[drop.item.ammoType] += drop.item.amount;
      showToast(`+${drop.item.amount} ${AMMO_NAMES[drop.item.ammoType]} AMMO`);
      playTone(480, 0.05, 0.05, 'triangle');
      removeDrop(drop);
      syncHud();
    }
  }
}
/**
 * The item you'd pick up with E: within reach, and the one closest to the spot on the ground under your crosshair
 * (so in a pile of loot you get what you're looking at, not whatever lies under your feet).
 */
const lookSpot = new THREE.Vector3();
const lookRay = new THREE.Raycaster();
const LOOK_CENTER = new THREE.Vector2(0, 0);
function crosshairGroundSpot() {
  const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
  lookRay.setFromCamera(LOOK_CENTER, camera);
  const { origin, direction } = lookRay.ray;
  const floor = player.pos.y + 0.15;
  const t = direction.y < -0.02 ? (floor - origin.y) / direction.y : -1;
  if (t > 0) {
    lookSpot.copy(origin).addScaledVector(direction, t);
    const dx = lookSpot.x - player.pos.x, dz = lookSpot.z - player.pos.z, d = Math.hypot(dx, dz);
    // looking down at the floor within reach: the item there is the one you mean
    if (dx * fx + dz * fz > -0.2 && d <= 3.2) return lookSpot;
  }
  // looking ahead (or the spot is out of reach): just the closest thing in front of you
  return lookSpot.set(player.pos.x + fx * 0.9, floor, player.pos.z + fz * 0.9);
}
function nearestDrop() {
  let best = null, bestScore = Infinity;
  const spot = crosshairGroundSpot();
  for (const drop of drops) {
    if (drop.kind === 'ammo' || drop.flying || Math.abs(drop.y - player.pos.y) > 2.5) continue;
    const d = Math.hypot(drop.x - player.pos.x, drop.z - player.pos.z);
    if (d > 2.8) continue;
    // things behind you only win if there's nothing in front (or you look right at them)
    const behind = d > 0.5 && (drop.x - player.pos.x) * -Math.sin(player.yaw) + (drop.z - player.pos.z) * -Math.cos(player.yaw) < -0.2 * d;
    const score = Math.hypot(drop.x - spot.x, drop.z - spot.z) + d * 0.25 + (behind ? 1.5 : 0);
    if (score < bestScore) { bestScore = score; best = drop; }
  }
  return best;
}
const dropSpot = new THREE.Vector3();
/** Where things you throw away land: just in front of you. */
function frontOfPlayer() {
  return dropSpot.set(player.pos.x - Math.sin(player.yaw) * 1.6, player.pos.y, player.pos.z - Math.cos(player.yaw) * 1.6);
}
function pickUpDrop(drop) {
  const { item } = drop;
  const info = WEAPONS[item.name];
  if (info.consumable) {
    const left = giveItem(item.name, item.count);
    if (left === item.count) {
      if (player.active < 0) { showToast('INVENTORY FULL · HOLD A SLOT TO SWAP IT'); return; }
      const old = player.slots[player.active];
      player.slots[player.active] = { name: item.name, count: item.count };
      removeDrop(drop);
      dropItem(old, frontOfPlayer(), 0.5);
      cancelUse();
      cancelReload();
      player.swapStart = matchTime;
      showToast(`SWAPPED ${old.name} FOR ${item.name}`);
    } else {
      showToast(`+${item.count - left} ${item.name}`);
      if (left > 0) drop.item.count = left;
      else removeDrop(drop);
    }
  } else {
    const result = giveWeapon(item.name, 0, item.ammo);
    if (result.full) { showToast('INVENTORY FULL · HOLD A SLOT TO SWAP IT'); return; }
    removeDrop(drop);
    if (result.duplicate) showToast(`${item.name} ALREADY OWNED · +${item.ammo} ${AMMO_NAMES[info.ammo]} AMMO`);
    else showToast(result.replaced ? `SWAPPED ${result.replaced} FOR ${item.name}` : `${info.rarity.toUpperCase()} ${item.name} · SLOT ${result.index + 1}`);
  }
  playTone(560, 0.08, 0.08, 'triangle');
  syncHud();
}

/** Floor loot inside buildings, like in Fortnite (spawned fresh for every match). */
function spawnFloorLoot() {
  for (const house of houses) {
    if (islandAt(house.x, house.z) !== matchIsland || Math.random() > 0.6) continue;
    // in tall buildings: on any floor, in the room (not on the stairs)
    const S = house.storeys;
    const level = S ? Math.floor(Math.random() * S.n) : 0;
    const local = S ? houseLocal(house, rand(-house.w / 2 + 2.5, house.w / 2 - 4), S.roomZ + rand(-0.6, 0.6))
      : houseLocal(house, rand(-house.w / 4, house.w / 4), rand(-house.d / 5, house.d / 5));
    const at = { x: local.x, y: house.floorY + level * STOREY + 0.5, z: local.z };
    const item = Math.random() < 0.6 ? rollWeapon(true) : rollConsumable();
    dropItem(item, at, 0);
    if (!WEAPONS[item.name].consumable) dropItem({ ammoType: WEAPONS[item.name].ammo, amount: AMMO_AMOUNT[WEAPONS[item.name].ammo] }, at, 1.2);
  }
}

function markChestOpened(chest) {
  chest.opened = true;
  updateChestInstances(chest);
}

/* ---- what a chest holds (shared by players and bots) ---- */
const LOOT_WEAPONS = { chest: [['BURST RIFLE', 0.18], ['RANGER AR', 0.32], ['PUMP SHOTGUN', 0.25], ['SIDEARM', 0.25]], floor: [['SIDEARM', 0.4], ['RANGER AR', 0.3], ['PUMP SHOTGUN', 0.22], ['BURST RIFLE', 0.08]] };
const LOOT_ITEMS = [['SMALL SHIELD', 0.3, 2, 3], ['SHIELD POTION', 0.24, 1, 1], ['BANDAGES', 0.26, 3, 5], ['MEDKIT', 0.2, 1, 1]];
function rollConsumable() {
  let r = Math.random();
  for (const [name, chance, min, max] of LOOT_ITEMS) {
    if (r < chance) return { name, count: min + Math.floor(Math.random() * (max - min + 1)) };
    r -= chance;
  }
  return { name: 'BANDAGES', count: 3 };
}
function rollWeapon(floor = false) {
  let r = Math.random();
  for (const [name, chance] of LOOT_WEAPONS[floor ? 'floor' : 'chest']) {
    if (r < chance) return { name, ammo: WEAPONS[name].mag };
    r -= chance;
  }
  return { name: 'SIDEARM', ammo: WEAPONS.SIDEARM.mag };
}
/** A chest always has a weapon, usually a heal or shield too, plus ammo. */
function rollChest() {
  const items = [rollWeapon()];
  if (Math.random() < 0.85) items.push(rollConsumable());
  return items;
}

function openChest(chest) {
  markChestOpened(chest);
  playTone(660, 0.12, 0.1, 'triangle');
  // like Fortnite: the loot pops out onto the floor in front of you; pick it up with E (ammo by walking over it)
  for (const item of rollChest()) {
    dropItem(item, chest.position, rand(1.7, 2.5), true, player.pos);
    const info = WEAPONS[item.name];
    if (!info.consumable) dropItem({ ammoType: info.ammo, amount: AMMO_AMOUNT[info.ammo] }, chest.position, rand(1.4, 2.1), true, player.pos);
  }
  const extra = ['light', 'medium', 'shells'][Math.floor(Math.random() * 3)];
  dropItem({ ammoType: extra, amount: Math.round(AMMO_AMOUNT[extra] * 0.6) }, chest.position, rand(1.4, 2.1), true, player.pos);
  showToast('CHEST OPENED · PRESS E TO PICK UP');
  syncHud();
}

function nearestChest() {
  let nearest = null, distance = 4;
  for (const chest of chests) {
    if (chest.opened || Math.abs(player.pos.y - chest.position.y) > 2.6) continue; // (not the one a floor up or down)
    const d = Math.hypot(player.pos.x - chest.position.x, player.pos.z - chest.position.z);
    if (d < distance) { distance = d; nearest = chest; }
  }
  return nearest;
}

/* ---- inventory screen (Tab): move items between slots, drop them ---- */
let invOpen = false;
let invSel = -1;
let invDrag = null;
const invEl = document.getElementById('inventory');
const invSlotsEl = document.getElementById('inv-slots');
const invDetailEl = document.getElementById('inv-detail');
const invAmmoEl = document.getElementById('inv-ammo');
const invBinEl = document.getElementById('inv-bin');

function setInventoryOpen(open) {
  if (open && !(state === 'ground' || state === 'gliding')) return;
  if (invOpen === open) return;
  invOpen = open;
  invEl.classList.toggle('hidden', !open);
  if (open) {
    if (mapOpen) setMapOpen(false, false);
    fireHeld = false;
    aimHeld = false;
    invSel = player.active;
    document.exitPointerLock?.();
    renderInventory();
  } else {
    invDrag?.ghost?.remove();
    invDrag = null;
    tryLock();
  }
}

function itemLine(item) {
  const info = WEAPONS[item.name];
  if (info.melee) return 'Always with you. Breaks nothing, hits hard up close.';
  if (info.consumable) {
    const what = info.kind === 'shield' ? 'shield' : 'health';
    return `+${info.amount} ${what}${info.cap < 100 ? ` (up to ${info.cap})` : ''} · ${info.use}s to use · stacks to ${info.stack}`;
  }
  const dmg = info.pellets > 1 ? `${info.damage} × ${info.pellets}` : info.damage;
  return `Damage ${dmg} · ${info.auto ? 'automatic' : 'single shot'} · magazine ${info.mag} · ${AMMO_NAMES[info.ammo]} ammo`;
}

function renderInventory() {
  if (!invOpen) return;
  const cells = [-1, 'gap', 0, 1, 2, 3, 4];
  invSlotsEl.textContent = '';
  for (const i of cells) {
    if (i === 'gap') { invSlotsEl.appendChild(Object.assign(document.createElement('span'), { className: 'inv-gap' })); continue; }
    const item = i < 0 ? { name: 'PICKAXE' } : player.slots[i];
    const info = item && WEAPONS[item.name];
    const el = document.createElement('div');
    el.className = `inv-slot${item ? '' : ' empty'}${i < 0 ? ' fixed' : ''}${i === invSel ? ' selected' : ''}${i === player.active ? ' held' : ''}`;
    el.dataset.i = String(i);
    if (info) el.dataset.rarity = info.rarity;
    const qty = !info || info.melee ? '' : info.consumable ? `×${item.count}` : `${item.ammo}/${info.mag}`;
    el.innerHTML = `<kbd>${i < 0 ? 'F' : i + 1}</kbd><span class="glyph">${itemIcon(info)}</span><span class="name">${item ? item.name : 'EMPTY'}</span><span class="qty">${qty}</span>`;
    invSlotsEl.appendChild(el);
  }
  const item = invSel < 0 ? { name: 'PICKAXE' } : player.slots[invSel];
  if (item) {
    const info = WEAPONS[item.name];
    invDetailEl.innerHTML = `<span class="rar ${info.rarity}">${info.rarity.toUpperCase()}${info.consumable ? ' · HEALING' : info.melee ? ' · TOOL' : ' · WEAPON'}</span><h3>${item.name}</h3>${itemLine(item)}`;
  } else invDetailEl.innerHTML = '<h3>EMPTY SLOT</h3>Drag an item here to move it.';
  invAmmoEl.innerHTML = Object.keys(AMMO_NAMES).map((type) => `<div><b>${player.pools[type]}</b>${AMMO_NAMES[type]}</div>`).join('');
  const movable = invSel >= 0 && !!player.slots[invSel];
  document.getElementById('inv-drop').disabled = !movable;
  document.getElementById('inv-drop-one').disabled = !(movable && WEAPONS[player.slots[invSel].name].consumable && player.slots[invSel].count > 1);
  document.getElementById('inv-equip').disabled = invSel === player.active || (invSel >= 0 && !player.slots[invSel]);
}

/** Swap two slots; whatever you were holding stays in your hands. */
function swapSlots(a, b) {
  if (a === b || a < 0 || b < 0) return;
  [player.slots[a], player.slots[b]] = [player.slots[b], player.slots[a]];
  if (player.active === a) player.active = b;
  else if (player.active === b) player.active = a;
  if (player.using) {
    if (player.using.slot === a) player.using.slot = b;
    else if (player.using.slot === b) player.using.slot = a;
  }
  invSel = b;
  playTone(420, 0.04, 0.05, 'triangle');
  syncHud();
}

/** Throw an item (or one of a stack) on the ground in front of you. */
function dropFromSlot(i, one = false) {
  const item = player.slots[i];
  if (!item) return;
  if (state !== 'ground') { showToast('LAND FIRST TO DROP ITEMS'); return; }
  const info = WEAPONS[item.name];
  let dropped;
  if (info.consumable && one && item.count > 1) {
    item.count--;
    dropped = { name: item.name, count: 1 };
  } else {
    dropped = { ...item };
    player.slots[i] = null;
    if (player.using && player.using.slot === i) cancelUse();
    if (player.active === i) { player.active = -1; cancelReload(); player.swapStart = matchTime; }
  }
  dropItem(dropped, frontOfPlayer(), 0.6);
  playTone(300, 0.06, 0.06, 'triangle');
  syncHud();
}

invSlotsEl.addEventListener('pointerdown', (event) => {
  const el = event.target.closest('.inv-slot');
  if (!el) return;
  event.preventDefault();
  const i = Number(el.dataset.i);
  invSel = i;
  if (i >= 0 && player.slots[i]) invDrag = { i, x: event.clientX, y: event.clientY, ghost: null, source: el };
  renderInventory();
});
function invTargetAt(x, y) {
  const hit = document.elementFromPoint(x, y);
  if (!hit) return null;
  const slot = hit.closest('.inv-slot');
  if (slot && Number(slot.dataset.i) >= 0) return { slot: Number(slot.dataset.i), el: slot };
  if (hit.closest('#inv-bin') || !hit.closest('.inv-panel')) return { bin: true, el: invBinEl };
  return null;
}
window.addEventListener('pointermove', (event) => {
  if (!invDrag) return;
  if (!invDrag.ghost && Math.hypot(event.clientX - invDrag.x, event.clientY - invDrag.y) > 6) {
    const source = invSlotsEl.querySelector(`.inv-slot[data-i="${invDrag.i}"]`);
    if (!source) return;
    invDrag.ghost = source.cloneNode(true);
    invDrag.ghost.classList.add('inv-ghost');
    document.body.appendChild(invDrag.ghost);
    source.classList.add('dragging');
  }
  if (!invDrag.ghost) return;
  invDrag.ghost.style.left = `${event.clientX}px`;
  invDrag.ghost.style.top = `${event.clientY}px`;
  for (const el of document.querySelectorAll('.inv-slot.target, .inv-bin.target')) el.classList.remove('target');
  const target = invTargetAt(event.clientX, event.clientY);
  if (target) target.el.classList.add('target');
});
window.addEventListener('pointerup', (event) => {
  if (!invDrag) return;
  const drag = invDrag;
  invDrag = null;
  if (drag.ghost) {
    drag.ghost.remove();
    const target = invTargetAt(event.clientX, event.clientY);
    if (target && target.slot != null) swapSlots(drag.i, target.slot);
    else if (target && target.bin) { dropFromSlot(drag.i); invSel = -1; }
  }
  renderInventory();
});
document.getElementById('inv-close').addEventListener('click', () => setInventoryOpen(false));
document.getElementById('inv-drop').addEventListener('click', () => { dropFromSlot(invSel); renderInventory(); });
document.getElementById('inv-drop-one').addEventListener('click', () => { dropFromSlot(invSel, true); renderInventory(); });
document.getElementById('inv-equip').addEventListener('click', () => { selectSlot(invSel); renderInventory(); });
document.getElementById('touch-inv').addEventListener('pointerdown', (event) => { event.preventDefault(); setInventoryOpen(!invOpen); });

/* ---- using heals and shields (hold the item, click, wait) ---- */
/**
 * How far shots can stray (radians) right now: wide while running and very wide in the air,
 * tighter when aiming and tightest when crouched and aiming. Shooting adds bloom that settles back.
 */
function playerSpread(weapon = WEAPONS[player.weapon]) {
  if (!weapon.spread) return 0;
  const anim = playerMesh.userData.anim;
  // shotguns barely care about moving or jumping (like in Fortnite) and don't bloom
  const shotgun = weapon.pellets > 1;
  const moving = anim.speed > 1 ? (shotgun ? 1.06 : player.sprinting ? 1.5 : 1.25) : 1;
  const air = player.grounded ? 1 : shotgun ? 1.15 : 1.7;
  const aim = 1 - (shotgun ? 0.3 : 0.62) * anim.aim;
  const crouch = player.crouching ? (shotgun ? 0.9 : anim.aim > 0.5 ? 0.55 : 0.8) : 1;
  return weapon.spread * moving * air * aim * crouch * (shotgun ? 1 : 1 + player.bloom * 0.9);
}

/* ---- crosshair: a different one for the pickaxe, guns, the shotgun and items; it opens and closes with the spread ---- */
let crosshairGap = 8, crosshairMode = '';
function updateCrosshair(dt) {
  const el = ui.crosshair;
  const show = state === 'ground' && !invOpen;
  el.classList.toggle('hidden', !show);
  el.classList.toggle('hit', hitMarkerTimer > 0);
  player.bloom = Math.max(0, player.bloom - dt * (matchTime - player.lastShot < 0.12 ? 0.4 : 2.6));
  if (!show) return;
  const weapon = WEAPONS[player.weapon];
  const mode = weapon.melee ? 'melee' : weapon.consumable ? 'item' : weapon.pellets > 1 ? 'shotgun' : 'gun';
  if (mode !== crosshairMode) {
    crosshairMode = mode;
    el.dataset.mode = mode;
  }
  // the gap is the real spread projected on screen, so the crosshair shows where shots can land
  const focal = (innerHeight / 2) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const target = mode === 'melee' ? 12 : mode === 'item' ? 0 : Math.max(mode === 'shotgun' ? 9 : 3, playerSpread(weapon) * focal);
  crosshairGap += (target - crosshairGap) * Math.min(1, dt * 14);
  const rounded = Math.round(crosshairGap * 2) / 2;
  if (rounded !== el._gap) {
    el._gap = rounded;
    el.style.setProperty('--gap', `${rounded}px`);
  }
}

function startUse() {
  if (state !== 'ground' || player.using || !player.alive) return;
  const slot = activeSlot();
  const info = slot && WEAPONS[slot.name];
  if (!info || !info.consumable || slot.count <= 0) return;
  if (info.kind === 'shield' && player.shield >= info.cap) { showToast(info.cap < 100 ? 'SMALL SHIELDS ONLY GO UP TO 50' : 'SHIELD IS ALREADY FULL'); return; }
  if (info.kind === 'health' && player.health >= info.cap) { showToast(info.cap < 100 ? 'BANDAGES ONLY HEAL UP TO 75' : 'HEALTH IS ALREADY FULL'); return; }
  if (player.sprinting) return;
  player.using = { slot: player.active, name: slot.name, start: matchTime, end: matchTime + info.use };
  playTone(info.kind === 'shield' ? 520 : 380, 0.1, 0.06, 'sine');
  syncHud();
}
function cancelUse() {
  if (!player.using) return;
  player.using = null;
  ui['use-progress'].classList.add('hidden');
  syncHud();
}
function finishUse() {
  const use = player.using;
  player.using = null;
  ui['use-progress'].classList.add('hidden');
  const slot = player.slots[use.slot];
  if (!slot || slot.name !== use.name) return;
  const info = WEAPONS[use.name];
  if (info.kind === 'shield') {
    const before = player.shield;
    player.shield = Math.max(player.shield, Math.min(info.cap, player.shield + info.amount));
    showToast(`+${Math.round(player.shield - before)} SHIELD`);
    playTone(880, 0.14, 0.08, 'sine');
  } else {
    const before = player.health;
    player.health = Math.max(player.health, Math.min(info.cap, player.health + info.amount));
    showToast(`+${Math.round(player.health - before)} HEALTH`);
    playTone(700, 0.14, 0.08, 'sine');
  }
  slot.count--;
  if (slot.count <= 0) {
    player.slots[use.slot] = null;
    selectSlot(fallbackSlot(), true);
  }
  syncHud();
}
function updateUse() {
  const use = player.using;
  if (!use) return;
  const info = WEAPONS[use.name];
  const t = clamp((matchTime - use.start) / (use.end - use.start), 0, 1);
  ui['use-progress'].classList.remove('hidden');
  ui['use-progress'].classList.toggle('shield', info.kind === 'shield');
  setText(ui['use-label'], `${info.label} · ${use.name}`);
  ui['use-bar'].style.width = `${t * 100}%`;
  setText(ui['use-time'], Math.max(0, use.end - matchTime).toFixed(1));
  if (matchTime >= use.end) finishUse();
}

function interact() {
  if (state !== 'ground') return;
  const drop = nearestDrop();
  const chest = nearestChest();
  if (drop && (!chest || Math.hypot(player.pos.x - drop.x, player.pos.z - drop.z) < Math.hypot(player.pos.x - chest.position.x, player.pos.z - chest.position.z))) {
    pickUpDrop(drop);
    return;
  }
  if (chest) {
    if (isClient()) {
      // the host decides who gets a chest when two people open it at once
      if (!chest.pending && net.hostConn && net.hostConn.open) {
        chest.pending = true;
        net.hostConn.send({ t: 'chest', i: chest.index });
        setTimeout(() => { chest.pending = false; }, 2000);
      }
      return;
    }
    openChest(chest);
    if (isOnlineHost()) broadcast({ t: 'chestOpen', i: chest.index });
  }
}

function startReload() {
  if (state !== 'ground' || player.reloading) return;
  const weapon = WEAPONS[player.weapon];
  if (weapon.melee || weapon.consumable) return;
  if (player.ammo >= weapon.mag) return;
  if (player.reserve <= 0) { showToast('OUT OF AMMO'); return; }
  player.reloading = true;
  player.reloadStart = matchTime;
  player.reloadEnd = matchTime + weapon.reload;
  playReloadSound(weapon.reload);
  syncHud();
}

function finishReload() {
  const weapon = WEAPONS[player.weapon];
  const take = Math.min(weapon.mag - player.ammo, player.reserve);
  player.ammo += take;
  player.reserve -= take;
  player.reloading = false;
  reloadSources = []; // the "magazine in" click is already playing
  if (!sounds.reload) playTone(420, 0.07, 0.1, 'square');
  syncHud();
}

const screenCenter = new THREE.Vector2(0, 0);
const shotOrigin = new THREE.Vector3();
const shotRight = new THREE.Vector3(), shotUp = new THREE.Vector3();
const shotDir = new THREE.Vector3();
const shotBase = new THREE.Vector3();
const shotEnd = new THREE.Vector3();

/** Bullets lose some punch at range; shotgun pellets a lot. */
const damageFalloff = (weapon, distance) => (weapon.pellets > 1
  ? 1 - 0.6 * clamp(distance / weapon.range, 0, 1)
  : 1 - 0.35 * clamp((distance - weapon.range * 0.35) / (weapon.range * 0.65), 0, 1));
const eyeHeight = () => 2.6 - playerMesh.userData.anim.crouch * 0.95;
const enemyHitBoxes = () => {
  const targets = [];
  // hidden characters (over 250 m away) are out of every weapon's reach, and their matrices aren't kept up to date
  for (const bot of bots) if (bot.status === 'alive' && !bot.mate && bot.mesh.visible) targets.push(...bot.mesh.userData.hitBoxes);
  // versus: your friends are fair game too
  if (matchMode === 'versus') for (const rec of pvpTargets()) if (rec.avatar.mesh.visible) targets.push(...rec.avatar.mesh.userData.hitBoxes);
  return targets;
};

/** Versus: the other humans you can hit right now. */
function pvpTargets() {
  if (matchMode !== 'versus' || !net.online) return [];
  return [...net.remote.values()].filter((rec) => rec.alive && !rec.left && rec.seen && rec.s === STATE_CODES.ground);
}

/* =====================================================================
   Breaking things and building (gameplay): materials, piece health on screen, build mode
   ===================================================================== */
const MATS_PER_DAMAGE = 1 / 5; // a full pickaxe hit (50) gives 10, one build
const pieceView = { piece: null, until: 0, scanAt: 0 };
let lastBuildAt = -1, lastNoMatsToast = -10;
const pieceById = (id) => (id >= 1e6 || id < 0 ? builds.get(id) : pieces[id]) || null;

/** Damage a piece here (no networking). Returns true if that broke it. */
function applyPieceDamage(p, amount) {
  if (!p || p.broken) return false;
  p.hp = Math.max(0, p.hp - amount);
  if (p.build) {
    if (p.hp <= 0) {
      const around = buildNeighbors(p);
      destroyBuild(p);
      settleBuilds(around); // what hung on it comes down
      return true;
    }
    tintBuild(p);
    return false;
  }
  if (p.hp > 0) return false;
  breakPiece(p);
  return true;
}
/** What the host says a piece's health is now. */
function setPieceHealth(p, hp) {
  if (!p || p.broken) return;
  p.hp = hp;
  if (hp > 0) { if (p.build) tintBuild(p); return; }
  if (p.build) destroyBuild(p);
  else breakPiece(p);
}
/** Someone here (you, or a bot on the host) hits a piece: online, the host keeps the score. */
function hitPiece(p, amount, point = null, mine = false) {
  if (!p || p.broken || !(amount > 0)) return false;
  const before = p.hp;
  const broke = applyPieceDamage(p, amount);
  if (isClient()) net.hostConn?.open && net.hostConn.send({ t: 'pk', i: p.id, d: r2(amount) });
  else if (isOnlineHost()) broadcast({ t: 'ph', i: p.id, hp: r2(p.hp) });
  if (mine) {
    pieceView.piece = p;
    pieceView.until = matchTime + 2.5;
    if (point) spawnDamageNumber(point, amount, 'struct');
    if (broke && !p.build && point) for (let i = 0; i < 5; i++) spawnImpact(point.clone().add(new THREE.Vector3(rand(-1.2, 1.2), rand(-1, 1.4), rand(-1.2, 1.2))), '#cdbb93');
  }
  return { broke, dealt: Math.min(before, amount) };
}

/** The piece the pickaxe would hit (under the crosshair, or the tree / rock / bit of furniture right in front of you). */
const pickRay = new THREE.Raycaster();
function pickaxeTarget() {
  const weapon = WEAPONS.PICKAXE;
  camera.updateMatrixWorld();
  pickRay.setFromCamera(screenCenter, camera);
  const origin = pickRay.ray.origin, dir = pickRay.ray.direction;
  tmpC.set(player.pos.x, player.pos.y + eyeHeight(), player.pos.z).sub(origin);
  origin.addScaledVector(dir, Math.max(0, tmpC.dot(dir)));
  pickRay.far = weapon.range + 1;
  const hit = occluderHit(pickRay);
  if (hit) return hit.piece && !hit.piece.broken ? { piece: hit.piece, point: hit.point } : null;
  // nothing under the crosshair: whatever breakable thing is right in front of you
  const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
  const list = collGrid.get(cellKey(Math.floor(player.pos.x / COLL_CELL), Math.floor(player.pos.z / COLL_CELL)));
  let best = null, bestD = weapon.range - 0.6;
  for (const c of list || []) {
    if (!c.piece || c.dead || c.piece.broken) continue;
    if (player.pos.y + 3.4 < c.y0 || player.pos.y > c.y1 - 0.3) continue;
    let ex, ez;
    if (c.type === 'circle') {
      const dx = c.x - player.pos.x, dz = c.z - player.pos.z, d = Math.hypot(dx, dz) || 1e-4;
      ex = dx - (dx / d) * Math.min(c.r, d); ez = dz - (dz / d) * Math.min(c.r, d);
    } else {
      const dx = player.pos.x - c.x, dz = player.pos.z - c.z;
      const lx = dx * c.c - dz * c.s, lz = dx * c.s + dz * c.c;
      const qx = clamp(lx, -c.hx, c.hx), qz = clamp(lz, -c.hz, c.hz);
      // closest point of the box, back in world space, relative to the player
      const wx = c.x + qx * c.c + qz * c.s, wz = c.z - qx * c.s + qz * c.c;
      ex = wx - player.pos.x; ez = wz - player.pos.z;
    }
    const d = Math.hypot(ex, ez);
    if (d > bestD || (d > 0.3 && (ex * fx + ez * fz) / d < 0.55)) continue;
    bestD = d;
    best = { piece: c.piece, point: new THREE.Vector3(player.pos.x + ex, player.pos.y + 2.2, player.pos.z + ez) };
  }
  for (const b of bushGrid.get(cellKey(Math.floor(player.pos.x / COLL_CELL), Math.floor(player.pos.z / COLL_CELL))) || []) {
    if (b.broken || Math.abs(b.y - player.pos.y) > 2.5) continue;
    const dx = b.x - player.pos.x, dz = b.z - player.pos.z, c = Math.hypot(dx, dz) || 1e-4, d = Math.max(0, c - b.r);
    if (d > bestD || (c > b.r && (dx * fx + dz * fz) / c < 0.55)) continue;
    bestD = d;
    best = { piece: b, point: new THREE.Vector3(b.x - (dx / c) * Math.min(b.r, c) * 0.6, b.y + 0.9, b.z - (dz / c) * Math.min(b.r, c) * 0.6) };
  }
  return best;
}

/** Health of the piece you're about to hit (or just hit) under the crosshair. */
function updatePieceHud() {
  let show = null;
  if (state === 'ground' && player.alive && player.weapon === 'PICKAXE' && !player.build) {
    if (matchTime >= pieceView.scanAt) {
      pieceView.scanAt = matchTime + 0.12;
      pieceView.aimed = pickaxeTarget()?.piece || null;
    }
    show = pieceView.aimed;
  }
  if (!show && matchTime < pieceView.until) show = pieceView.piece;
  if (show && show.broken) show = null;
  ui['piece-hp'].classList.toggle('hidden', !show);
  if (!show) return;
  setText(ui['piece-name'], show.label);
  setText(ui['piece-value'], `${Math.ceil(show.hp)} / ${show.maxHp}`);
  setStyle(ui['piece-bar'], 'width', `${((show.hp / show.maxHp) * 100).toFixed(1)}%`);
  ui['piece-hp'].classList.toggle('mine', !!show.build);
}

/* ---------- build mode ---------- */
const ghostMat = new THREE.MeshBasicMaterial({ color: '#59b8ff', transparent: true, opacity: 0.38, depthWrite: false });
const ghostEdgeMat = new THREE.LineBasicMaterial({ color: '#c9ecff', transparent: true, opacity: 0.85 });
const ghosts = {};
for (const kind of BUILD_KINDS) {
  const group = new THREE.Group();
  const [panel, frame] = buildGeo[kind];
  group.add(new THREE.Mesh(panel, ghostMat), new THREE.Mesh(frame, ghostMat));
  const outline = new THREE.Box3().setFromBufferAttribute(panel.attributes.position);
  const size = outline.getSize(new THREE.Vector3()), mid = outline.getCenter(new THREE.Vector3());
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(size.x, size.y, size.z)), ghostEdgeMat);
  edges.position.copy(mid);
  if (kind === 'ramp') { // (the ramp's outline is its tilted slab)
    edges.geometry = new THREE.EdgesGeometry(new THREE.BoxGeometry(Math.hypot(BUILD_G, BUILD_H), 0.3, BUILD_G - 0.2));
    edges.position.set(0, BUILD_H / 2 - 0.15, 0);
    edges.rotation.z = Math.atan2(BUILD_H, BUILD_G);
  }
  group.add(edges);
  group.visible = false;
  group.matrixAutoUpdate = false;
  group.renderOrder = 4;
  scene.add(group);
  ghosts[kind] = group;
}
/** The grid's height phase near you: the level of a build close by, or your feet. */
function buildPhase(ix, iz, feet) {
  let best = null, bestD = Infinity;
  for (let ox = -3; ox <= 3; ox++) {
    for (let oz = -3; oz <= 3; oz++) {
      const list = buildCols.get(colKey(ix + ox, iz + oz));
      if (!list) continue;
      for (const b of list) {
        const d = Math.abs(ox) + Math.abs(oz) + Math.abs(b.y0 - feet) / BUILD_H;
        if (d < bestD && Math.abs(b.y0 - feet) < BUILD_H * 3) { bestD = d; best = b; }
      }
    }
  }
  const base = best ? best.y0 : feet;
  return ((base % BUILD_H) + BUILD_H) % BUILD_H;
}
/** Where the piece you're holding would go: in front of you, snapped to the grid. */
function buildPlan(kind) {
  const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
  const dir = Math.abs(fx) > Math.abs(fz) ? (fx > 0 ? 0 : 2) : (fz > 0 ? 1 : 3);
  return buildPlanAt(kind, player.pos.x, player.pos.z, player.pos.y, dir, player.pitch);
}
/** The same for anyone standing at (px, pz) with their feet at `feet`, facing grid direction `dir` (the bots too). */
function buildPlanAt(kind, px, pz, feet, dir, pitch = 0) {
  const G = BUILD_G, H = BUILD_H;
  const [dx, dz] = DIRS[dir];
  const ix = Math.floor(px / G), iz = Math.floor(pz / G);
  const phase = buildPhase(ix, iz, feet);
  const level = Math.round((phase + Math.floor((feet - phase + 0.6) / H) * H) * 100) / 100; // (rounded like the pieces' own levels)
  const up = pitch > 0.5, down = pitch < -0.75;
  // the wall on the far edge (the side you look at) of a cell, at a level
  const wallOf = (cx, cz, y) => (dir === 0 ? { k: 0, x: cx + 1, z: cz, y, d: 1 } : dir === 2 ? { k: 0, x: cx, z: cz, y, d: 1 }
    : dir === 1 ? { k: 0, x: cx, z: cz + 1, y, d: 0 } : { k: 0, x: cx, z: cz, y, d: 0 });
  const on = rampUnder(px, pz, feet), climbing = on && on.spec.d === dir;
  let spec;
  if (kind === 'wall') {
    if (climbing) {
      // on a ramp, going up it ("/|/|" ramp rush): the wall at the top of this ramp if it isn't there yet,
      // else the one the next ramp leans on (one cell on, one level up)
      const own = wallOf(on.spec.x, on.spec.z, on.y0);
      const nextRamp = buildKeys.has(buildKey({ k: 2, x: on.spec.x + dx, z: on.spec.z + dz, y: on.y0 + H, d: dir }));
      spec = !nextRamp && !buildKeys.has(buildKey(own)) ? own : wallOf(on.spec.x + dx, on.spec.z + dz, on.y0 + H);
    } else spec = wallOf(ix, iz, level + (up ? H : 0)); // on the edge of the cell you're in (one level up if you look up)
  } else if (kind === 'floor') {
    // in front of you; over your head if you look up, under your feet if you look down
    if (up) spec = { k: 1, x: ix, z: iz, y: level + H, d: 0 };
    else if (down) spec = { k: 1, x: ix, z: iz, y: level, d: 0 };
    else spec = { k: 1, x: ix + dx, z: iz + dz, y: level, d: 0 };
  } else if (climbing) spec = { k: 2, x: on.spec.x + dx, z: on.spec.z + dz, y: on.y0 + H, d: dir }; // the next one up
  else {
    // in your own cell when you're near its back edge (you walk straight onto it) or when a wall of yours stands
    // on its far edge (the ramp leans on it, "/|"; you're lifted onto it); else in the next one
    const u = (px - (ix * G + G / 2)) * dx + (pz - (iz * G + G / 2)) * dz + G / 2;
    const here = u < G * 0.35 || buildKeys.has(buildKey(wallOf(ix, iz, level)));
    spec = { k: 2, x: here ? ix : ix + dx, z: here ? iz : iz + dz, y: level, d: dir };
  }
  spec.y = Math.round(spec.y * 100) / 100;
  return spec;
}
function setBuildMode(kind) {
  if (kind && (state !== 'ground' || !player.alive)) return;
  const next = kind && player.build === kind ? null : kind || null; // the same key again puts the blueprints away
  if (next === player.build) return;
  player.build = next;
  if (next) { cancelUse(); cancelReload(); player.aiming = false; }
  playTone(next ? 640 : 420, 0.04, 0.05, 'triangle');
  syncHud();
}
function updateBuildGhost() {
  for (const kind of BUILD_KINDS) ghosts[kind].visible = false;
  // (online, a build of ours the host never confirmed — the message lost, or the host gone — goes, materials back)
  if (tempBuildSeq && isClient() && Math.floor(matchTime * 2) !== Math.floor((matchTime - 1 / 30) * 2)) {
    for (const b of builds.values()) {
      if (b.temp && matchTime - b.sentAt > 5) { destroyBuild(b, false); player.mats = Math.min(MATS_MAX, player.mats + BUILD_COST); syncHud(); }
    }
  }
  updateEdit();
  if (!player.build || edit.b) return;
  if (state !== 'ground' || !player.alive) { player.build = null; syncHud(); return; }
  const spec = buildPlan(player.build);
  const ghost = ghosts[player.build];
  ghost.matrix.copy(buildFrame(spec));
  ghost.matrixWorldNeedsUpdate = true;
  ghost.visible = !buildKeys.has(buildKey(spec));
  const ok = player.mats >= BUILD_COST;
  ghostMat.color.set(ok ? '#59b8ff' : '#ff5a5a');
  ghostEdgeMat.color.set(ok ? '#c9ecff' : '#ffc4c4');
}
/** Click in build mode: put the piece up (online, the host hands out its id). */
function tryBuild(held = false) {
  // a click builds at once; holding the button keeps building ~11 pieces a second (turbo building)
  if (!player.build || state !== 'ground' || !player.alive || matchTime - lastBuildAt < (held ? 0.09 : 0.03)) return;
  const spec = buildPlan(player.build);
  if (buildKeys.has(buildKey(spec))) return;
  if (player.mats < BUILD_COST) {
    if (matchTime - lastNoMatsToast > 1.5) { showToast('NOT ENOUGH MATERIALS · BREAK THINGS WITH THE PICKAXE'); lastNoMatsToast = matchTime; playTone(150, 0.05, 0.05, 'square'); }
    return;
  }
  let b;
  if (isClient()) {
    const q = ++tempBuildSeq;
    b = createBuild(spec, -q, net.myId);
    if (b) { b.temp = q; b.sentAt = matchTime; net.hostConn?.open && net.hostConn.send({ t: 'bd', ...spec, q }); }
  } else {
    b = createBuild(spec, nextBuildId++, net.myId || 'me');
    if (b && isOnlineHost()) broadcast({ t: 'bo', id: b.id, ...spec, by: net.myId });
  }
  if (!b) { if (builds.size >= BUILD_LIMIT) showToast('TOO MANY BUILDS STANDING'); return; }
  lastBuildAt = matchTime;
  player.mats -= BUILD_COST;
  if (b.type === 'ramp' && liftOntoRamp(player.pos, b)) {
    // a ramp built where you stand puts you on it (also from under its high end)
    player.grounded = true;
    player.jumpVelocity = 0;
  }
  playTone(260 + spec.k * 60, 0.06, 0.09, 'triangle');
  syncHud();
}
/** Someone standing where a ramp was just built goes up onto it (true if they did). */
function liftOntoRamp(pos, b) {
  const u = (pos.x - b.cx) * b.ux + (pos.z - b.cz) * b.uz + BUILD_G / 2, v = -(pos.x - b.cx) * b.uz + (pos.z - b.cz) * b.ux;
  const y = b.y0 + (BUILD_H * clamp(u, 0, BUILD_G)) / BUILD_G;
  if (!(u > 0 && u < BUILD_G && Math.abs(v) < BUILD_G / 2 && y > pos.y + 0.05 && y < pos.y + BUILD_H + 1)) return false;
  pos.y = y;
  return true;
}
/** Online: the host's answer to a build (yours or anyone's). */

/* ---------- editing builds: a 3×3 grid on the piece, click (or drag) the tiles to knock out, G to confirm ---------- */
const edit = { b: null, mask: 0, hover: -1, dragTo: null, aimWas: false };
const editOverlays = {};
const editColors = { keep: new THREE.Color('#59b8ff'), gone: new THREE.Color('#ff5a5a') };
function editOverlay(type) {
  if (editOverlays[type]) return editOverlays[type];
  const group = new THREE.Group();
  group.matrixAutoUpdate = false;
  group.renderOrder = 5;
  group.visible = false;
  group.tiles = [];
  for (const box of tileBoxes(type, 0)) {
    const size = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3());
    // a little inside the tile in its plane, a little proud of the piece across it
    if (type === 'wall') { size.x -= 0.16; size.y -= 0.16; size.z = 0.62; } else { size.x -= 0.16; size.z -= 0.16; size.y = 0.62; mid.y = type === 'floor' ? -0.12 : -0.15; }
    const mat = new THREE.MeshBasicMaterial({ color: editColors.keep, transparent: true, opacity: 0.22, depthWrite: false });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(size.x, size.y, size.z), mat);
    mesh.position.copy(mid);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry), new THREE.LineBasicMaterial({ color: '#d6f0ff', transparent: true, opacity: 0.9 }));
    mesh.add(edges);
    mesh.tile = box.tile;
    mesh.edges = edges;
    group.add(mesh);
    group.tiles.push(mesh);
  }
  scene.add(group);
  return (editOverlays[type] = group);
}
const myOwnerId = () => net.myId || 'me';
/** The square the edit grid covers (a bit thicker than the piece, so aiming at it from close by still finds it). */
const editHoverBox = Object.fromEntries(BUILD_KINDS.map((k) => {
  const box = BUILD_BOX[k].clone();
  if (k === 'wall') { box.min.z -= 0.4; box.max.z += 0.4; } else { box.min.y -= 0.4; box.max.y += 0.4; }
  return [k, box];
}));
/** Your builds (online: your squad's; in Versus only your own). */
const canEdit = (b) => !!b && builds.has(b.id) && !b.temp && editAllowed(b, myOwnerId());
/** Who may edit a build: in Versus only whoever built it; in a squad game the squad's (yours, your friends', your AI teammates'), not the enemy bots'. */
function editAllowed(b, who) {
  if (matchMode === 'versus') return b.owner === who;
  return !String(b.owner).startsWith('bot:') || b.owner === 'bot:0';
}
const editRay = new THREE.Raycaster();
function aimRay(far) {
  camera.updateMatrixWorld();
  editRay.setFromCamera(screenCenter, camera);
  const origin = editRay.ray.origin, dir = editRay.ray.direction;
  tmpC.set(player.pos.x, player.pos.y + eyeHeight(), player.pos.z).sub(origin);
  origin.addScaledVector(dir, Math.max(0, tmpC.dot(dir)));
  editRay.far = far;
  return editRay;
}
/** The build under the crosshair within reach (its whole square counts, holes too), or null. */
function editTarget() {
  const rc = aimRay(9);
  const map = occluderHit(rc, false, false);
  const hit = buildRayHit(rc.ray, map ? map.distance : rc.far, true);
  return hit ? hit.piece : null;
}
function startEdit() {
  if (state !== 'ground' || !player.alive || edit.b) return;
  const b = editTarget();
  if (!b) { showToast('AIM AT A BUILD TO EDIT IT'); return; }
  if (!canEdit(b)) { showToast(b.temp ? 'ONE MOMENT…' : "YOU CAN ONLY EDIT YOUR OWN BUILDS"); return; }
  edit.b = b;
  edit.mask = b.mask;
  edit.hover = -1;
  edit.dragTo = null;
  edit.aimWas = aimHeld;
  cancelUse();
  cancelReload();
  player.aiming = false;
  playTone(720, 0.04, 0.05, 'triangle');
  syncHud();
}
function closeEdit() {
  if (!edit.b) return;
  const overlay = editOverlays[edit.b.type];
  if (overlay) overlay.visible = false;
  edit.b = null;
  syncHud();
}
/** G again: the tiles you picked go. */
function confirmEdit() {
  const b = edit.b;
  if (!b) return;
  if (edit.mask === ALL_TILES) { showToast('KEEP AT LEAST ONE TILE'); playTone(150, 0.05, 0.05, 'square'); return; }
  if (edit.mask !== b.mask && builds.has(b.id)) {
    editBuild(b, edit.mask);
    if (isClient()) net.hostConn?.open && net.hostConn.send({ t: 'be', i: b.id, m: edit.mask });
    else if (isOnlineHost()) broadcast({ t: 'be', i: b.id, m: edit.mask });
    playTone(520, 0.06, 0.08, 'triangle');
  }
  closeEdit();
}
/** A click in edit mode: the tile under the crosshair flips (and holding the button, every tile you sweep over follows). */
function editClick() {
  if (!edit.b || edit.hover < 0) return;
  const bit = 1 << edit.hover, gone = !(edit.mask & bit);
  edit.mask = gone ? edit.mask | bit : edit.mask & ~bit;
  edit.dragTo = gone;
  playTone(gone ? 380 : 560, 0.03, 0.05, 'triangle');
}
function updateEdit() {
  const b = edit.b;
  if (!b) return;
  if (!builds.has(b.id) || state !== 'ground' || !player.alive || Math.hypot(b.cx - player.pos.x, b.cz - player.pos.z) > 15) { closeEdit(); return; }
  const overlay = editOverlay(b.type);
  overlay.visible = true;
  overlay.matrix.copy(b.test);
  overlay.matrixWorldNeedsUpdate = true;
  overlay.updateMatrixWorld(true);
  // which tile the crosshair is on (where the ray meets the piece's square, in its own plane: no gaps between tiles)
  edit.hover = -1;
  _bRay.copy(aimRay(14).ray).applyMatrix4(b.inv);
  const box = editHoverBox[b.type];
  if (_bRay.intersectBox(box, _bPoint) && _bRay.origin.distanceTo(_bPoint) < 14) {
    const { a0, A, b0, B } = tileSpan(b.type), along = b.type === 'wall' ? _bPoint.y : _bPoint.z;
    const i = clamp(Math.floor(((_bPoint.x - a0) / A) * 3), 0, 2), j = clamp(Math.floor(((along - b0) / B) * 3), 0, 2);
    edit.hover = j * 3 + i;
  }
  if (!fireHeld) edit.dragTo = null;
  else if (edit.dragTo !== null && edit.hover >= 0) edit.mask = edit.dragTo ? edit.mask | (1 << edit.hover) : edit.mask & ~(1 << edit.hover);
  // right click: everything back
  if (aimHeld && !edit.aimWas) edit.mask = 0;
  edit.aimWas = aimHeld;
  for (const mesh of overlay.tiles) {
    const gone = (edit.mask >> mesh.tile) & 1, hover = mesh.tile === edit.hover;
    mesh.material.color.copy(gone ? editColors.gone : editColors.keep);
    mesh.material.opacity = (gone ? 0.5 : 0.22) + (hover ? 0.2 : 0);
    mesh.edges.material.color.set(gone ? '#ffb3b3' : '#d6f0ff');
    mesh.edges.material.opacity = gone ? 0.45 : 0.9;
  }
}

/** Online: the host's answer to a build (yours or anyone's). */
function receiveBuild(msg) {
  const spec = { k: msg.k, x: msg.x, z: msg.z, y: msg.y, d: msg.d };
  if (!validSpec(spec) || !(msg.id >= 1e6)) return;
  if (msg.by === net.myId && msg.q) {
    const mine = [...builds.values()].find((b) => b.temp === msg.q);
    if (mine) {
      builds.delete(mine.id);
      mine.id = msg.id;
      mine.temp = 0;
      builds.set(mine.id, mine);
      return;
    }
  }
  const taken = buildKeys.get(buildKey(spec));
  if (taken && taken.temp) destroyBuild(taken, false); // our guess lost the race: the host says this one stands there
  createBuild(spec, msg.id, msg.by);
}

function swingPickaxe() {
  const weapon = WEAPONS.PICKAXE;
  if (matchTime - player.lastShot < weapon.rate) return;
  player.lastShot = matchTime;
  player.swingStart = matchTime;
  playSwing(0.12);
  camera.updateMatrixWorld();
  raycaster.setFromCamera(screenCenter, camera);
  shotOrigin.copy(raycaster.ray.origin);
  shotBase.copy(raycaster.ray.direction);
  tmpA.set(player.pos.x, player.pos.y + eyeHeight(), player.pos.z).sub(shotOrigin);
  shotOrigin.addScaledVector(shotBase, Math.max(0, tmpA.dot(shotBase)));
  // melee uses a short cone in front of the character (an over-the-shoulder crosshair ray would miss
  // anyone standing right in front of you), with a wall check so you can't hit through walls
  const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
  let target = null, best = Infinity;
  for (const bot of bots) {
    if (bot.status !== 'alive' || bot.mate) continue;
    const dx = bot.pos.x - player.pos.x, dz = bot.pos.z - player.pos.z, d = Math.hypot(dx, dz);
    if (d > weapon.range || Math.abs(bot.pos.y - player.pos.y) > 2.6) continue;
    if (d > 0.4 && (dx * fx + dz * fz) / d < 0.8) continue;
    if (d < best && hasLineOfSight(player.pos, bot.pos)) { best = d; target = bot; }
  }
  for (const rec of pvpTargets()) {
    const dx = rec.view.x - player.pos.x, dz = rec.view.z - player.pos.z, d = Math.hypot(dx, dz);
    if (d > weapon.range || Math.abs(rec.view.y - player.pos.y) > 2.6) continue;
    if (d > 0.4 && (dx * fx + dz * fz) / d < 0.8) continue;
    if (d < best && hasLineOfSight(player.pos, rec.view)) { best = d; target = rec; }
  }
  if (target) {
    if (sounds.pickhit) playSample('pickhit', { volume: 0.7, rate: 0.95 + Math.random() * 0.1, when: 0.1 });
    const at = target.remoteId ? target.view : target.pos;
    tmpB.set(at.x - fx * 0.5, at.y + 2.2, at.z - fz * 0.5);
    spawnImpact(tmpB, '#ff6a5a');
    hitMarkerTimer = 0.14;
    const hadShield = (target.shield || 0) > 0;
    const killed = target.remoteId ? hitHuman(target, weapon.damage) : hitBot(target, weapon.damage);
    spawnDamageNumber(tmpB, weapon.damage, hadShield ? 'shield' : '');
    playTone(killed ? 1100 : 700, 0.05, 0.1, 'triangle');
    if (killed) showToast('PICKAXE ELIMINATION');
    return;
  }
  // walls, floors, stairs, furniture, trees, rocks, props and builds: 50 a hit, and materials for what isn't a build
  const thing = pickaxeTarget();
  if (thing) {
    spawnImpact(thing.point, '#e8e2c8');
    if (sounds.pickhit) playSample('pickhit', { volume: 0.5, rate: 0.7 + Math.random() * 0.1, when: 0.1 });
    else playTone(110, 0.08, 0.12, 'square');
    const res = hitPiece(thing.piece, PICKAXE_PIECE_DAMAGE, thing.point, true);
    if (res && !thing.piece.build) {
      const gain = Math.round(res.dealt * MATS_PER_DAMAGE);
      if (gain > 0 && player.mats < MATS_MAX) {
        player.mats = Math.min(MATS_MAX, player.mats + gain);
        bumpMats(gain);
      }
    }
    if (res && res.broke) playTone(80, 0.18, 0.14, 'sawtooth');
    syncHud();
    return;
  }
  raycaster.set(shotOrigin, shotBase);
  raycaster.far = weapon.range + 1;
  const wall = occluderHit(raycaster);
  if (wall) {
    spawnImpact(wall.point, '#e8e2c8');
    playTone(110, 0.08, 0.12, 'square');
  }
}
const PICKAXE_PIECE_DAMAGE = 50;
/** "+10" next to the materials counter. */
function bumpMats(gain) {
  const el = ui['mats-count'].parentElement;
  el.dataset.gain = `+${gain}`;
  el.classList.remove('gain');
  void el.offsetWidth;
  el.classList.add('gain');
}

function tryShoot(held = false) {
  if (!player.alive || state !== 'ground' || player.reloading || mapOpen) return;
  if (matchTime - player.swapStart < 0.3) return;
  if (edit.b) { editClick(); return; }
  if (player.build) { tryBuild(held); return; }
  const weapon = WEAPONS[player.weapon];
  if (weapon.consumable) { startUse(); return; }
  if (weapon.melee) { swingPickaxe(); return; }
  if (matchTime - player.lastShot < weapon.rate) return;
  if (player.ammo <= 0) {
    player.lastShot = matchTime;
    if (sounds.dry) playSample('dry', { volume: 0.7 });
    startReload();
    return;
  }
  player.lastShot = matchTime;
  player.ammo--;
  fireFx(playerMesh);
  botNoise(player.pos.x, player.pos.z, 0, 125);
  playGunshot(player.weapon, 0.3);
  camera.updateMatrixWorld();
  raycaster.setFromCamera(screenCenter, camera);
  shotOrigin.copy(raycaster.ray.origin);
  shotBase.copy(raycaster.ray.direction);
  tmpA.set(player.pos.x, player.pos.y + eyeHeight(), player.pos.z).sub(shotOrigin);
  shotOrigin.addScaledVector(shotBase, Math.max(0, tmpA.dot(shotBase)));
  muzzleWorld(playerMesh, player.weapon, muzzlePoint);
  const spread = playerSpread(weapon);
  if (weapon.pellets === 1) player.bloom = Math.min(1, player.bloom + (weapon.auto ? 0.16 : 0.3)); // every bullet opens the spread a little
  // the spread is a circle around the crosshair (camera right / up), so the crosshair shows exactly where shots can land
  shotRight.crossVectors(shotBase, camera.up).normalize();
  shotUp.crossVectors(shotRight, shotBase).normalize();
  const patternTurn = Math.random() * TAU;
  const targets = enemyHitBoxes();
  const reach = weapon.range + 8;
  let hitAny = false, killed = false, headshot = false;
  const hitsByBot = new Map(), hitsByBuild = new Map();
  for (let pellet = 0; pellet < weapon.pellets; pellet++) {
    shotDir.copy(shotBase);
    if (spread > 0) {
      let r, a;
      if (weapon.pellets > 1) {
        // shotgun: a fixed-ish pattern, one pellet dead centre and the rest on a ring, so a centred shot always lands
        r = pellet === 0 ? spread * 0.08 * Math.random() : spread * (0.4 + 0.6 * Math.random());
        a = patternTurn + (pellet / (weapon.pellets - 1)) * TAU + rand(-0.3, 0.3);
      } else {
        r = spread * Math.sqrt(Math.random());
        a = Math.random() * TAU;
      }
      shotDir.addScaledVector(shotRight, Math.cos(a) * r).addScaledVector(shotUp, Math.sin(a) * r).normalize();
    }
    raycaster.set(shotOrigin, shotDir);
    raycaster.far = reach;
    const hit = targets.length ? raycaster.intersectObjects(targets, false)[0] : undefined;
    const wall = occluderHit(raycaster);
    shotEnd.copy(shotOrigin).addScaledVector(shotDir, reach);
    if (wall && (!hit || wall.distance < hit.distance)) {
      shotEnd.copy(wall.point);
      spawnImpact(wall.point, '#d8d1b0');
      if (wall.piece && wall.piece.build) {
        const entry = hitsByBuild.get(wall.piece) || { damage: 0, point: wall.point };
        entry.damage += weapon.damage * damageFalloff(weapon, wall.distance);
        hitsByBuild.set(wall.piece, entry);
      }
    } else if (hit) {
      shotEnd.copy(hit.point);
      const bot = hit.object.userData.bot || hit.object.userData.rec;
      const isHead = hit.object.userData.zone === 'head';
      const damage = weapon.damage * (isHead ? 1.5 : 1) * damageFalloff(weapon, hit.distance);
      spawnImpact(hit.point, isHead ? '#ffe36a' : '#ff6a5a');
      hitAny = true;
      if (isHead) headshot = true;
      if (bot && (bot.remoteId ? bot.alive : bot.status === 'alive')) {
        const entry = hitsByBot.get(bot) || { damage: 0, head: false, point: new THREE.Vector3() };
        entry.damage += damage;
        entry.head = entry.head || isHead;
        entry.point.copy(hit.point);
        hitsByBot.set(bot, entry);
      }
    }
    spawnTracer(muzzlePoint, shotEnd);
    if (pellet === 0) shareShot(shotEnd);
  }
  for (const [build, entry] of hitsByBuild) hitPiece(build, entry.damage, entry.point, true);
  for (const [bot, entry] of hitsByBot) {
    const hadShield = (bot.shield || 0) > 0;
    if (bot.remoteId ? hitHuman(bot, entry.damage) : hitBot(bot, entry.damage)) killed = true;
    spawnDamageNumber(entry.point, entry.damage, entry.head ? 'head' : hadShield ? 'shield' : '');
  }
  if (hitAny) {
    hitMarkerTimer = 0.14;
    playTone(killed ? 1100 : 820, 0.05, 0.1, 'triangle');
  }
  if (killed) showToast(headshot ? 'HEADSHOT ELIMINATION' : 'ELIMINATION CONFIRMED');
  syncHud();
}

/* =====================================================================
   Damage
   ===================================================================== */
// falls: up to 13 m (two storeys of builds and a bit) are free, then 5 health a metre (about 33 m kills from full)
const FALL_SAFE = 13, FALL_RATE = 5;
function fallDamage(drop) {
  return drop > FALL_SAFE ? Math.round((drop - FALL_SAFE) * FALL_RATE) : 0;
}
function damagePlayer(amount, source = 'bot', by = '', byName = '') {
  if (!player.alive || player.god) return;
  if (source === 'player' && matchMode !== 'versus') return;
  // the storm and falls ignore shields and go straight for health (like Fortnite)
  const shieldDamage = source === 'the storm' || source === 'fall' ? 0 : Math.min(player.shield, amount);
  player.shield -= shieldDamage;
  player.health = Math.max(0, player.health - (amount - shieldDamage));
  ui['damage-flash'].classList.remove('flash');
  void ui['damage-flash'].offsetWidth;
  ui['damage-flash'].classList.add('flash');
  playTone(140, 0.12, 0.14, 'sawtooth');
  syncHud();
  if (player.health <= 0) {
    player.alive = false;
    player.deathCause = source;
    player.killer = source === 'bot' && byName && !byName.startsWith('PLAYER ') ? byName : '';
    if (by) {
      const killer = net.remote.get(by);
      player.killer = killer ? killer.name : '';
      if (isClient()) net.hostConn?.open && net.hostConn.send({ t: 'died', by });
      else creditElimination(by, net.myId);
    }
    cancelUse();
    // your squad fights on (friends or AI teammates still alive): spectate them
    if ((net.online && (isClient() || humansAlive() > 0 || matchMode === 'versus')) || matesAlive() > 0) enterSpectate();
    else if (isOnlineHost()) hostEnd(false, source);
    else finishMatch(false, source);
  }
}

function killBot(bot, byPlayer = false) {
  bot.status = 'dead';
  dropBotLoot(bot);
  if (bot.mate && state !== 'menu') showToast(`${bot.name} WAS ELIMINATED`);
  setCharacterVisible(bot.mesh, false);
  bot.glider.visible = false;
  if (byPlayer) player.eliminations++;
  syncHud();
}

function damageBot(bot, amount, byPlayer = false, from = null, healthOnly = false) {
  // getting shot makes a bot look for (and go after) whoever did it
  if (from) {
    bot.scan = Math.min(bot.scan, 0.05);
    if (!bot.enemy) bot.noise = { x: from.x, z: from.z, until: matchTime + 9 };
  }
  const absorbed = healthOnly ? 0 : Math.min(bot.shield || 0, amount);
  bot.shield = (bot.shield || 0) - absorbed;
  bot.health -= amount - absorbed;
  if (bot.health <= 0) { killBot(bot, byPlayer); return true; }
  if (from) botPanicBuild(bot, from);
  return false;
}

/**
 * Shot at, a bot sometimes builds cover like a player would: a wall between it and the shooter, a ramp leaning on
 * that wall (it ends up on top), or — hurt — a box of four walls. Its materials run out (chests give more).
 */
function botPanicBuild(bot, from) {
  if (bot.status !== 'alive' || !bot.grounded || isClient() || bot.rush || (bot.mats || 0) < BUILD_COST) return;
  if (matchTime - (bot.lastBuild ?? -99) < 3.6 / bot.skill) return;
  const dx = from.x - bot.pos.x, dz = from.z - bot.pos.z, dist = Math.hypot(dx, dz);
  if (dist < 5 || dist > 140 || Math.random() > (bot.health < 50 ? 0.7 : 0.42)) return;
  bot.lastBuild = matchTime;
  const G = BUILD_G, H = BUILD_H, ix = Math.floor(bot.pos.x / G), iz = Math.floor(bot.pos.z / G), feet = bot.pos.y;
  const dir = Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 0 : 2) : (dz > 0 ? 1 : 3);
  const phase = buildPhase(ix, iz, feet);
  const level = Math.round((phase + Math.floor((feet - phase + 0.6) / H) * H) * 100) / 100;
  const wallTo = (d) => (d === 0 ? { k: 0, x: ix + 1, z: iz, y: level, d: 1 } : d === 2 ? { k: 0, x: ix, z: iz, y: level, d: 1 }
    : d === 1 ? { k: 0, x: ix, z: iz + 1, y: level, d: 0 } : { k: 0, x: ix, z: iz, y: level, d: 0 });
  const r = Math.random(), plan = [wallTo(dir)];
  if (bot.health < 55 && r < 0.4) plan.push(wallTo((dir + 1) % 4), wallTo((dir + 2) % 4), wallTo((dir + 3) % 4)); // a box
  else if (r < 0.45) plan.push({ k: 2, x: ix, z: iz, y: level, d: dir }); // "/|": up onto a ramp behind the wall
  let made = 0;
  for (const spec of plan) {
    if (bot.mats < BUILD_COST) break;
    const b = createBuild(spec, nextBuildId++, `bot:${bot.team}`);
    if (!b) continue;
    bot.mats -= BUILD_COST;
    made++;
    if (isOnlineHost()) broadcast({ t: 'bo', id: b.id, ...spec, by: b.owner });
  }
  if (made) {
    const d = Math.hypot(bot.pos.x - player.pos.x, bot.pos.z - player.pos.z);
    if (d < 70) playTone(280, 0.06, 0.08 * (1 - d / 70), 'triangle');
  }
}

/** A bot puts up a piece of its own (host / offline); false if it can't (no materials, or no room there). */
function botBuild(bot, spec) {
  if ((bot.mats || 0) < BUILD_COST) return false;
  if (buildKeys.has(buildKey(spec))) return true;
  const b = createBuild(spec, nextBuildId++, `bot:${bot.team}`);
  if (!b) return false;
  bot.mats -= BUILD_COST;
  bot.lastBuild = matchTime;
  if (b.type === 'ramp' && liftOntoRamp(bot.pos, b)) { bot.vy = 0; bot.grounded = true; }
  if (isOnlineHost()) broadcast({ t: 'bo', id: b.id, ...spec, by: b.owner });
  const d = Math.hypot(bot.pos.x - player.pos.x, bot.pos.z - player.pos.z);
  if (d < 60) playTone(260 + spec.k * 60, 0.05, 0.07 * (1 - d / 60), 'triangle');
  return true;
}

/**
 * Ramp rush: someone up on builds or on a roof, out of reach on foot. A bot with the materials runs at them building
 * ramps one level up at a time (with a wall under each when it has plenty: "/|/|"), then a floor or two across to
 * them, and fights from up there — like a player would, instead of shooting at their builds from below.
 */
function botMayRush(bot, enemy, dist) {
  if (bot.rush || !bot.grounded || bot.frozen || bot.using || isClient() || matchTime < (bot.rushNext || 0)) return false;
  if ((bot.mats || 0) < BUILD_COST * 3 || matchTime - (bot.lastBuild ?? -99) < 1) return false;
  const dy = enemy.pos.y - bot.pos.y;
  if (dy < 4.5 || dy > BUILD_H * 7 || dist < 3 || dist > 55) return false;
  bot.rushNext = matchTime + rand(1.5, 3);
  // only for someone up on something (builds, a roof, a tower) — a hill you just walk up
  if (enemy.pos.y - terrainY(enemy.pos.x, enemy.pos.z) < 3.5) return false;
  if (houseAt(bot.pos.x, bot.pos.z, bot.pos.y + 0.5) || houseAt(enemy.pos.x, enemy.pos.z, enemy.pos.y + 0.5)) return false;
  if (Math.random() > 0.3 + 0.55 * bot.smart) return false;
  const dx = enemy.pos.x - bot.pos.x, dz = enemy.pos.z - bot.pos.z;
  const dir = Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 0 : 2) : (dz > 0 ? 1 : 3);
  const [ux, uz] = DIRS[dir];
  // the way up has to be clear of the map: nothing (a house, its roof) where the ramps would go
  const along = dx * ux + dz * uz, slope = BUILD_H / BUILD_G;
  for (let t = 2; t < along - 3; t += 2.5) {
    const x = bot.pos.x + ux * t, z = bot.pos.z + uz * t, y = bot.pos.y + Math.min(dy, t * slope);
    if (houseAt(x, z, y + 1) || mapGround(x, z, y + 2.5) > y + 1.2) return false;
  }
  // up the column of cells they're in (lined up first if it's off to the side), so it comes out right next to them
  const G = BUILD_G, col = dir % 2 === 0 ? Math.floor(enemy.pos.z / G) : Math.floor(enemy.pos.x / G);
  const myCol = dir % 2 === 0 ? Math.floor(bot.pos.z / G) : Math.floor(bot.pos.x / G);
  if (Math.abs(col - myCol) > 3) return false;
  const need = Math.ceil((dy - 0.8) / BUILD_H); // ramps (one cell each) to get level with them
  bot.rush = { target: enemy, dir, col, need, phase: rushRoom(bot, enemy, dir) > need && col === myCol ? 'climb' : 'back', since: matchTime, until: matchTime + 20,
    backUntil: matchTime + 4.5, bestY: bot.pos.y, upAt: matchTime, nextAt: matchTime, walls: bot.mats >= 80 && bot.smart > 0.35 };
  bot.detour = 0;
  return true;
}
/** Whole cells between a bot and its target along a grid direction (the ramps have to fit in before them). */
function rushRoom(bot, enemy, dir) {
  const G = BUILD_G;
  return dir === 0 ? Math.floor(enemy.pos.x / G) - Math.floor(bot.pos.x / G) : dir === 2 ? Math.floor(bot.pos.x / G) - Math.floor(enemy.pos.x / G)
    : dir === 1 ? Math.floor(enemy.pos.z / G) - Math.floor(bot.pos.z / G) : Math.floor(bot.pos.z / G) - Math.floor(enemy.pos.z / G);
}
function endRush(bot, wait = 5, why = '') {
  bot.rush = null;
  bot.rushWhy = why; // (for the tests)
  bot.rushNext = matchTime + wait;
}
/** One frame of a ramp rush: where to go (sets bot.rushDir) and what to build. Returns false once it's over. */
function botRushStep(bot, enemy, dt) {
  const r = bot.rush, G = BUILD_G, [ux, uz] = DIRS[r.dir];
  if (enemy && enemy !== r.target && r.phase !== 'hold') r.target = enemy;
  const t = r.target;
  const alive = t === player ? player.alive && state === 'ground' : t.remoteId ? t.alive && !t.left : t.status === 'alive';
  if (!alive || matchTime - bot.lastSeen > 5 || ((bot.mats || 0) < BUILD_COST && r.phase !== 'hold') || matchTime > r.until) { endRush(bot, 5, 'lost'); return false; }
  enemy = t;
  if (bot.pos.y > r.bestY + 0.4) { r.bestY = bot.pos.y; r.upAt = matchTime; }
  const ahead = (enemy.pos.x - bot.pos.x) * ux + (enemy.pos.z - bot.pos.z) * uz;
  const dy = enemy.pos.y - bot.pos.y;
  if (!bot.grounded && bot.vy < -7) { endRush(bot, 6, 'fell'); return false; } // knocked off (a ramp shot away)
  const chopping = matchTime - (bot.buildHitAt || -9) < 0.9; // (knocking down a build in the way)
  if (chopping) r.upAt = matchTime;
  // across to their column of cells / how far from its middle
  const lat = (r.col + 0.5) * G - (r.dir % 2 === 0 ? bot.pos.z : bot.pos.x);
  const room = rushRoom(bot, t, r.dir) > r.need;
  if (r.phase === 'back') {
    // too close to get up in time, or off to the side: back off / step across first, to line the ramps up
    if (room && Math.abs(lat) < 1.5) { r.phase = 'climb'; r.upAt = matchTime; }
    else if (matchTime > r.backUntil || (bot.stuck > 0.5 && !chopping)) { endRush(bot, 5, 'no room'); return false; }
  }
  if (r.phase === 'climb') {
    if (dy < 0.8) { r.phase = 'hold'; r.holdUntil = matchTime + rand(4, 7); } // (level with them already)
    else if (ahead < -G || matchTime - r.upAt > 2.6 || (bot.stuck > 0.5 && !chopping)) { endRush(bot, 5, 'stalled'); return false; } // ran past them, or not getting any higher
  }
  if (r.phase === 'bridge') {
    // (it may still be walking up its last ramps: then it ends like the climb, when it stops getting higher)
    if ((dy > 2 && (matchTime - r.upAt > 2.6 || (bot.stuck > 0.5 && !chopping))) || matchTime > r.bridgeUntil) { endRush(bot, 3, 'bridge'); return false; }
    if (dy < 2 && (ahead < G * 0.9 || (bot.stuck > 0.5 && !chopping))) { r.phase = 'hold'; r.holdUntil = matchTime + rand(4, 7); }
  }
  if (r.phase === 'hold') {
    // up there with them: stand and fight (strafing about would walk it off the edge)
    bot.rushDir = null;
    if (matchTime > r.holdUntil || dy > 3 || dy < -6) { endRush(bot, 3, 'held'); return false; }
    return true;
  }
  // along its line of cells, kept in the middle of the column
  const side = clamp(lat * 0.6, r.phase === 'back' ? -1 : -0.7, r.phase === 'back' ? 1 : 0.7);
  const fwd = r.phase === 'back' ? (room ? 0 : -1) : 1;
  bot.rushDir = r.dir % 2 === 0 ? [ux * fwd, side] : [side, uz * fwd];
  if (r.phase === 'back') return true;
  // the ramps go one after the other up its column, the next one put up as soon as it reaches the cell of the last
  // (a whole cell ahead of it, however low the frame rate)
  const feet = bot.pos.y, H = BUILD_H;
  const along = (cx, cz) => (r.dir === 0 ? cx : r.dir === 2 ? -cx : r.dir === 1 ? cz : -cz);
  const ready = matchTime >= r.nextAt;
  const done = () => { r.nextAt = matchTime + 0.1 + 0.16 / bot.skill; return true; };
  const lvl = (y) => Math.round(y * 100) / 100;
  if (!r.last) {
    // the first ramp — or the one it's already on, going the right way
    const on = rampUnder(bot.pos.x, bot.pos.z, feet);
    if (on && on.spec.d === r.dir) { r.last = { x: on.spec.x, z: on.spec.z, y: on.y0 }; return true; }
    if (!bot.grounded || !ready) return true;
    if (r.walls) {
      // "/|": the wall first, then the ramp leaning on it in this very cell (it's lifted onto it)
      const wall = buildPlanAt('wall', bot.pos.x, bot.pos.z, feet, r.dir, 0);
      if (!buildKeys.has(buildKey(wall))) { if (!botBuild(bot, wall)) r.walls = false; return done(); }
    }
    const ramp = buildPlanAt('ramp', bot.pos.x, bot.pos.z, feet, r.dir, 0);
    if (!botBuild(bot, ramp)) { endRush(bot, 5, 'no first ramp'); return false; }
    r.last = { x: ramp.x, z: ramp.z, y: ramp.y };
    return done();
  }
  const L = r.last, top = lvl(L.y + H);
  const reached = along(Math.floor(bot.pos.x / G), Math.floor(bot.pos.z / G)) >= along(L.x, L.z);
  // its last ramp comes out level with them (a metre below is fine: a step up): no more ramps, floors across instead
  if (r.phase === 'climb' && top + 0.05 >= t.pos.y - RAMP_STEP) { r.phase = 'bridge'; r.bridgeUntil = matchTime + 9; r.topY = top; }
  if (r.phase === 'bridge') {
    if (!reached) return true;
    const spec = { k: 1, x: L.x + ux, z: L.z + uz, y: r.topY, d: 0 };
    r.last = { x: spec.x, z: spec.z, y: lvl(r.topY - H) };
    // (something to step onto there already — their floor, a roof — no floor of its own)
    const cx = (spec.x + 0.5) * G, cz = (spec.z + 0.5) * G;
    if (buildKeys.has(buildKey(spec)) || Math.abs(groundAt(cx, cz, spec.y + RAMP_STEP) - spec.y) < RAMP_STEP) return true;
    if (!botBuild(bot, spec)) { r.phase = 'hold'; r.holdUntil = matchTime + rand(3, 6); }
    return done();
  }
  if (reached) {
    const spec = { k: 2, x: L.x + ux, z: L.z + uz, y: top, d: r.dir };
    if (!buildKeys.has(buildKey(spec)) && !botBuild(bot, spec)) { endRush(bot, 5, 'no ramp'); return false; }
    r.last = { x: spec.x, z: spec.z, y: spec.y };
    return done();
  }
  if (r.walls && ready && bot.mats >= BUILD_COST * 2) {
    // the wall under the top of its last ramp ("/|/|"), when there are materials to spare
    const wall = r.dir === 0 ? { k: 0, x: L.x + 1, z: L.z, y: L.y, d: 1 } : r.dir === 2 ? { k: 0, x: L.x, z: L.z, y: L.y, d: 1 }
      : r.dir === 1 ? { k: 0, x: L.x, z: L.z + 1, y: L.y, d: 0 } : { k: 0, x: L.x, z: L.z, y: L.y, d: 0 };
    if (!buildKeys.has(buildKey(wall))) { botBuild(bot, wall); return done(); }
  }
  return true;
}

/* =====================================================================
   Bots
   ===================================================================== */
const mateSpotOut = { x: 0, z: 0 };
/** Where a teammate likes to be: a loose arc around the squad member it is with. */
const MATE_ANGLES = [1.5, -1.5, 2.5]; // left flank, right flank, ahead-left: never between you and the camera or in your line of fire
function mateSpot(bot, radius = 6, anchor = bot.buddy) {
  const a = anchor.yaw + MATE_ANGLES[bot.mateIndex % 3];
  mateSpotOut.x = anchor.pos.x + Math.sin(a) * radius;
  mateSpotOut.z = anchor.pos.z + Math.cos(a) * radius;
  return mateSpotOut;
}

/* ---- AI teammates: each one picks a squad member to play alongside (you or an online friend), spreading out
   between you; they still loot, heal, and run to help whoever in the squad is being shot at. If no human of the
   squad is left on the island, they carry on as a squad of their own, following the first of them. ---- */
const anchorPool = [];
function anchorFor(i) { return anchorPool[i] || (anchorPool[i] = { key: '', pos: null, yaw: 0, gliding: false }); }
function assignBuddies() {
  const mates = [];
  for (const bot of bots) if (bot.mate && (bot.status === 'alive' || bot.status === 'gliding')) mates.push(bot);
  if (!mates.length) return 0;
  let n = 0;
  const addAnchor = (key, pos, yaw, gliding) => { const a = anchorFor(n++); a.key = key; a.pos = pos; a.yaw = yaw; a.gliding = gliding; };
  if (player.alive && (state === 'ground' || state === 'gliding')) addAnchor('me', player.pos, player.yaw, state === 'gliding');
  if (matchMode === 'squad') {
    for (const rec of net.remote.values()) {
      if (!rec.alive || rec.left || !rec.seen || (rec.s !== STATE_CODES.ground && rec.s !== STATE_CODES.gliding)) continue;
      addAnchor(rec.id, rec.pos, rec.yaw, rec.s === STATE_CODES.gliding);
    }
  }
  if (n) {
    // nearest human, but spread out (a busy human counts as further away) and loyal to the current one
    const load = new Map();
    mates.sort((a, b) => a.mateIndex - b.mateIndex);
    for (const bot of mates) {
      let best = null, bestScore = Infinity;
      for (let i = 0; i < n; i++) {
        const h = anchorPool[i];
        const score = Math.hypot(h.pos.x - bot.pos.x, h.pos.z - bot.pos.z) + (load.get(h.key) || 0) * 120 - (bot.buddyKey === h.key ? 45 : 0);
        if (score < bestScore) { bestScore = score; best = h; }
      }
      bot.buddy = best;
      bot.buddyKey = best.key;
      load.set(best.key, (load.get(best.key) || 0) + 1);
    }
  } else {
    // no human of the squad on the island: the first bot plays on its own, the others stick with it
    const lead = mates.find((bot) => bot.status === 'alive') || mates[0];
    const a = anchorFor(0);
    a.key = `bot${lead.id}`; a.pos = lead.pos; a.yaw = lead.facing + Math.PI; a.gliding = lead.status === 'gliding';
    for (const bot of mates) { bot.buddy = bot === lead ? null : a; bot.buddyKey = bot === lead ? '' : a.key; }
  }
  return n;
}

/** Someone in the squad is being shot at: teammate bots nearby come and help. */
function callSquad(x, z) {
  for (const mate of bots) {
    if (!mate.mate || mate.status !== 'alive' || mate.enemy) continue;
    if (Math.abs(mate.pos.x - x) > 110 || Math.abs(mate.pos.z - z) > 110) continue;
    if (mate.buddy) mate.assist = { x, z, until: matchTime + 10 };
    else mate.noise = { x, z, until: matchTime + 10 };
  }
}

function dropBot(bot) {
  if (bot.status !== 'bus') return;
  bot.status = 'gliding';
  bot.pos.copy(bus.position);
  bot.pos.x += rand(-3, 3);
  bot.pos.z += rand(-3, 3);
  bot.pos.y -= 3.5 * BUS_SCALE;
  // Aim for a point of interest within reach, or somewhere random nearby.
  let nearest = { x: matchIsland.x, z: matchIsland.z }, best = Infinity;
  for (const place of locations) {
    if (place.island !== matchIsland.id) continue;
    const d = Math.hypot(place.x - bot.pos.x, place.z - bot.pos.z);
    if (d < best) { best = d; nearest = place; }
  }
  if (Math.random() < 0.55) {
    const reach = Math.min(best, 140) / (best || 1);
    bot.target.set(bot.pos.x + (nearest.x - bot.pos.x) * reach + rand(-12, 12), 0, bot.pos.z + (nearest.z - bot.pos.z) * reach + rand(-12, 12));
  } else {
    bot.target.set(bot.pos.x + rand(-35, 35), 0, bot.pos.z + rand(-35, 35));
  }
  clampToIsland(bot.target, 20);
  bot.facing = Math.atan2(bot.target.x - bot.pos.x, bot.target.z - bot.pos.z);
  bot.mesh.position.copy(bot.pos);
  resetRig(bot.mesh, bot.pos.x, bot.pos.z, bot.facing);
  setCharacterVisible(bot.mesh, true);
  bot.glider.visible = true;
}

/** The closest opponent (you, a friend or a bot of another team) within maxDistance — bots go hunting. */
function nearestOpponent(bot, maxDistance) {
  let best = null, bestD = maxDistance;
  const consider = (target, pos, human) => {
    const d = Math.hypot(pos.x - bot.pos.x, pos.z - bot.pos.z) * (human ? 1 : 1.8);
    if (d < bestD) { bestD = d; best = target; }
  };
  if (bot.team !== 0) {
    if (player.alive && state === 'ground') consider(player, player.pos, true);
    for (const rec of net.remote.values()) if (rec.status === 'alive') consider(rec, rec.pos, true);
  }
  for (const other of bots) if (other !== bot && other.status === 'alive' && other.team !== bot.team) consider(other, other.pos);
  return best;
}

function chooseBotWander(bot, centerX = bot.pos.x, centerZ = bot.pos.z, spread = 85) {
  bot.detours = 0;
  // hunters: a good share of the time, head roughly to where the nearest opponent is
  if (!(bot.mate && bot.buddy) && Math.random() < 0.42) {
    const prey = nearestOpponent(bot, 170);
    if (prey && !outsideStorm(prey.pos.x, prey.pos.z)) {
      bot.wander.set(prey.pos.x + rand(-14, 14), 0, prey.pos.z + rand(-14, 14));
      clampToIsland(bot.wander, 20);
      return;
    }
  }
  bot.wander.set(centerX + rand(-spread, spread), 0, centerZ + rand(-spread, spread));
  clampToIsland(bot.wander, 20);
  if (outsideStorm(bot.wander.x, bot.wander.z)) bot.wander.set(storm.center.x + rand(-6, 6), 0, storm.center.y + rand(-6, 6));
  // like players, bots like to loot houses
  if (Math.random() < 0.35) {
    let nearest = null, best = 110;
    for (const house of houses) {
      const d = Math.hypot(house.x - centerX, house.z - centerZ);
      if (d < best && !outsideStorm(house.x, house.z)) { best = d; nearest = house; }
    }
    if (nearest) {
      // the doorway, then the room behind it
      const inside = Math.random() < 0.5;
      const lz = nearest.d / 2 + (inside ? -3 : 4);
      bot.wander.set(nearest.x + lz * nearest.sin, 0, nearest.z + lz * nearest.cos);
    }
  }
}

function landBot(bot) {
  bot.status = 'alive';
  bot.landedAt = matchTime;
  bot.glider.visible = false;
  bot.pos.y = groundAt(bot.pos.x, bot.pos.z, bot.pos.y);
  bot.fallPeak = bot.pos.y;
  bot.vy = 0;
  bot.stuck = 0;
  bot.detour = 0;
  chooseBotWander(bot);
}

/*
 * Sight lines and bullets are checked against walls, trunks and rocks. Testing every one of them for every ray
 * (thousands of tree instances, 200 buildings) was a big share of the frame with 30 players, so the occluders are
 * put on a coarse grid once: a ray only looks at what lies in the cells it crosses, box first, triangles last.
 */
const OCC_CELL = 32;
const occGrid = new Map();
let occBuiltFor = -1, occStamp = 0;
const occKey = (cx, cz) => (cx + 1024) * 2048 + (cz + 1024);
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
// rebuilt if anything was added since (the world is built before the first match, so in practice once)
const occSignature = () => occluders.length * 1e6 + broadTrunks.count + pineTrunks.count * 1e3 + rocks.count * 7;
const occHits = [];
const occProbe = new THREE.Mesh();
const occPoint = new THREE.Vector3(), occEnd = new THREE.Vector3();
/**
 * First wall, trunk, rock or build along the raycaster's ray within its far distance (or, with `any`, just whether
 * there is one). The hit says which breakable piece it is (null for things that don't break, like the ground floor).
 */
function occluderHit(rc, any = false, withBuilds = true) {
  if (occBuiltFor !== occSignature()) buildOccluderGrid();
  const { origin, direction } = rc.ray;
  occEnd.copy(origin).addScaledVector(direction, Math.min(rc.far, 3000)); // (a ray without a far limit: as far as the map goes)
  const x0 = Math.floor(Math.min(origin.x, occEnd.x) / OCC_CELL), x1 = Math.floor(Math.max(origin.x, occEnd.x) / OCC_CELL);
  const z0 = Math.floor(Math.min(origin.z, occEnd.z) / OCC_CELL), z1 = Math.floor(Math.max(origin.z, occEnd.z) / OCC_CELL);
  const stamp = ++occStamp;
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

/** Visible opponents nearby: you're harder to spot when crouched and quiet, or behind the bot. */
function findEnemy(bot) {
  const candidates = [];
  const fx = Math.sin(bot.facing), fz = Math.cos(bot.facing);
  const fresh = matchTime - bot.landedAt < 25; // just landed: loot first, fight only what's close
  const reach = (pos, quiet, human) => {
    const dx = pos.x - bot.pos.x, dz = pos.z - bot.pos.z, d = Math.hypot(dx, dz);
    // bots notice people from further away than they notice each other (so the action finds you)
    let range = quiet ? 40 : human ? 72 : 46;
    if (fresh) range = Math.min(range, human ? 26 : 14);
    if (d > 1 && (dx * fx + dz * fz) / d < -0.25 && matchTime - bot.lastSeen > 3) range *= 0.6; // behind it
    return d < range ? d : -1;
  };
  if (player.alive && state === 'ground' && bot.team !== 0) {
    const d = reach(player.pos, player.crouching && matchTime - player.lastShot > 2, true);
    if (d >= 0) candidates.push([d, player]);
  }
  for (const other of bots) {
    if (other === bot || other.status !== 'alive' || other.team === bot.team) continue;
    const d = reach(other.pos, false);
    if (d >= 0) candidates.push([d, other]);
  }
  if (bot.team !== 0) {
    for (const rec of net.remote.values()) {
      if (rec.status !== 'alive') continue;
      const d = reach(rec.pos, rec.crouching, true);
      if (d >= 0) candidates.push([d, rec]);
    }
  }
  candidates.sort((x, y) => x[0] - y[0]);
  // stick with the current target while it's still visible (no flip-flopping between two); someone behind
  // builds close by counts too (the bot shoots the builds down)
  const seen = (c) => { const s = sightLine(bot.pos, c[1].pos); return s === 0 || (s === 1 && c[0] < 45); };
  const current = bot.enemy && candidates.find((c) => c[1] === bot.enemy);
  if (current && seen(current)) return bot.enemy;
  for (let i = 0; i < Math.min(3, candidates.length); i++) {
    if (seen(candidates[i])) return candidates[i][1];
  }
  return null;
}

/** A build right in front of a bot (that it walks into), or null. */
const aheadRay = new THREE.Raycaster();
function buildAhead(bot, dx, dz) {
  for (const up of [1.0, 2.6]) {
    aheadRay.set(tmpC.set(bot.pos.x, bot.pos.y + up, bot.pos.z), new THREE.Vector3(dx, 0, dz));
    aheadRay.far = 2.6;
    const hit = occluderHit(aheadRay);
    if (hit && hit.piece && hit.piece.build) return hit;
    if (hit) return null;
  }
  return null;
}

/** Gunfire is heard: bots in earshot with nothing better to do go and have a look. */
function botNoise(x, z, team, radius) {
  if (isClient() || outsideStorm(x, z)) return;
  if (team === 0) callSquad(x, z);
  for (const bot of bots) {
    if (bot.status !== 'alive' || (bot.mate && bot.buddy) || bot.team === team || bot.enemy || bot.using) continue;
    if (Math.abs(bot.pos.x - x) > radius || Math.abs(bot.pos.z - z) > radius) continue;
    if (bot.noise && matchTime < bot.noise.until - 5) continue;
    const d = Math.hypot(bot.pos.x - x, bot.pos.z - z);
    if (d > radius || d < 5 || Math.random() > 0.5) continue;
    bot.noise = { x: x + rand(-7, 7), z: z + rand(-7, 7), until: matchTime + rand(7, 12) };
  }
}

function botSwing(bot, enemy, distance) {
  bot.swingStart = matchTime;
  if (enemy === player || enemy.remoteId || enemy.mate) callSquad(bot.pos.x, bot.pos.z);
  const toPlayer = Math.hypot(player.pos.x - bot.pos.x, player.pos.z - bot.pos.z);
  playSwing(Math.max(0, 0.1 * (1 - toPlayer / 40)), distance <= bot.stats.range, toPlayer);
  const sight = sightLine(bot.pos, enemy.pos);
  if (sight === 1 && sightLine.build && sightLine.point.distanceTo(tmpC.set(bot.pos.x, bot.pos.y + 2.7, bot.pos.z)) < 5.5) {
    hitPiece(sightLine.build, PICKAXE_PIECE_DAMAGE, sightLine.point); // a build in the way: knock it down
    return;
  }
  if (distance > bot.stats.range || sight !== 0 || Math.random() > 0.85 * bot.skill) return;
  const damage = bot.stats.damage * rand(0.9, 1.1);
  if (enemy === player) damagePlayer(damage, 'bot', '', bot.name);
  else if (enemy.remoteId) sendTo(enemy.id, { t: 'dmg', a: r2(damage), n: bot.name });
  else damageBot(enemy, damage * BOT_VS_BOT * 1.6, false, bot.pos);
}

function botShoot(bot, enemy, distance) {
  if (bot.stats.melee) { botSwing(bot, enemy, distance); return; }
  // every bullet checks its path: walls (castle walls included), rocks and trees stop it; builds take the bullets
  const sight = sightLine(bot.pos, enemy.pos);
  if (sight === 1 && sightLine.build && sightLine.build.owner === `bot:${bot.team}`) {
    // its own (or its team's) cover in the way: no shot; it stays behind it a moment (heal, reload), then pickaxes
    // out of it (close by) or, still stuck after a while, shoots it down like any build
    if (matchTime - (bot.coverSeen ?? -99) > 1.5) bot.coverSince = matchTime; // (a new spell behind cover)
    bot.coverSeen = matchTime;
    const behind = matchTime - bot.coverSince;
    if (behind > 2.5 && Math.hypot(sightLine.point.x - bot.pos.x, sightLine.point.z - bot.pos.z) < 6) {
      bot.swingStart = matchTime;
      hitPiece(sightLine.build, PICKAXE_PIECE_DAMAGE * 3, sightLine.point);
      bot.coverSince = matchTime;
      return;
    }
    if (behind < 3.5) return;
  }
  if (enemy === player || enemy.remoteId || enemy.mate) callSquad(bot.pos.x, bot.pos.z);
  fireFx(bot.mesh);
  muzzleWorld(bot.mesh, bot.held, tmpA);
  bot.magLeft--;
  const st = bot.stats;
  const isPlayer = enemy === player;
  const isFriend = !!enemy.remoteId;
  const crouched = isPlayer ? player.crouching : isFriend ? enemy.crouching : false;
  const sprinting = isPlayer ? player.sprinting : isFriend ? !!(enemy.flags & 2) : false;
  const jumping = isPlayer ? !player.grounded : isFriend ? !!(enemy.flags & 8) : enemy.airborne;
  // accurate up close, less so far away; moving targets and jumping shooters miss more
  let chance = lerp(0.8, 0.3, clamp((distance - 5) / Math.max(1, st.range - 5), 0, 1));
  if (crouched) chance *= 0.82;
  if (sprinting) chance *= 0.8;
  if (jumping) chance *= 0.8;
  if (bot.airborne) chance *= 0.8;
  chance *= bot.skill;
  if (!isPlayer && !isFriend) chance *= 0.65;
  const clear = sight === 0;
  if (sight === 2) bot.scan = 0; // look again for a target it can actually see
  const build = sight === 1 ? sightLine.build : null;
  const hit = clear && Math.random() < chance;
  tmpB.set(enemy.pos.x, enemy.pos.y + 2, enemy.pos.z);
  if (build) tmpB.copy(sightLine.point);
  else if (!hit) tmpB.add(shotEnd.set(rand(-1.6, 1.6), rand(-0.8, 1.4), rand(-1.6, 1.6)));
  spawnTracer(tmpA, tmpB, '#ffcf8a');
  const toPlayer = Math.hypot(player.pos.x - bot.pos.x, player.pos.z - bot.pos.z);
  playGunshot(bot.held || bot.weapon, Math.max(0, 0.2 * (1 - toPlayer / 110)), toPlayer);
  if (isOnlineHost()) net.fx.push(['b', bot.id - 1, r2(tmpB.x), r2(tmpB.y), r2(tmpB.z)]);
  botNoise(bot.pos.x, bot.pos.z, bot.team, 95);
  if (build) {
    if (Math.random() < 0.9) hitPiece(build, st.damage * (st.shotgun ? 0.8 : 1) * rand(0.85, 1.15), tmpB);
    return;
  }
  if (!hit) return;
  let damage = st.damage * rand(0.85, 1.15);
  if (st.shotgun) damage *= 1 - 0.6 * clamp(distance / st.range, 0, 1);
  else if (Math.random() < 0.12) damage *= 1.5; // the odd headshot
  if (isPlayer) damagePlayer(damage, 'bot', '', bot.name);
  else if (isFriend) sendTo(enemy.id, { t: 'dmg', a: r2(damage), n: bot.name });
  else damageBot(enemy, damage * BOT_VS_BOT, false, bot.pos);
}

/** Bursts, pauses between them, magazines and reloads. */
function botTrigger(bot, enemy, distance, dt) {
  if (bot.using) cancelBotUse(bot);
  bot.held = bot.weapon;
  bot.cooldown = Math.max(-0.1, bot.cooldown - dt);
  if (bot.reloadUntil) {
    if (matchTime < bot.reloadUntil) return;
    bot.reloadUntil = 0;
    bot.magLeft = bot.stats.mag;
  }
  if (bot.cooldown > 0 || distance > bot.stats.range) return;
  if (bot.burstLeft <= 0) bot.burstLeft = bot.stats.burst;
  botShoot(bot, enemy, distance);
  bot.burstLeft--;
  if (bot.magLeft <= 0) {
    bot.reloadUntil = matchTime + bot.stats.reload;
    bot.burstLeft = 0;
    bot.cooldown = 0.15;
    return;
  }
  bot.cooldown = bot.burstLeft > 0 ? bot.stats.gap : rand(bot.stats.rest[0], bot.stats.rest[1]);
}

function setBotWeapon(bot, name) {
  bot.weapon = name;
  bot.held = name;
  bot.stats = botWeaponStats[name];
  bot.magLeft = bot.stats.mag;
  bot.reloadUntil = 0;
  bot.burstLeft = 0;
}
const botHealCount = (bot) => CONSUMABLES.reduce((n, name) => n + bot.heals[name], 0);
/** The heal or shield worth using right now, if any. */
function botPickHeal(bot) {
  const h = bot.heals, shield = bot.shield || 0;
  if (bot.health < 55 && h.MEDKIT) return 'MEDKIT';
  if (bot.health < 70 && h.BANDAGES) return 'BANDAGES';
  if (shield < 50 && h['SMALL SHIELD']) return 'SMALL SHIELD';
  if (shield <= 60 && h['SHIELD POTION']) return 'SHIELD POTION';
  if (bot.health < 85 && h.MEDKIT) return 'MEDKIT';
  return null;
}
function startBotUse(bot, name) {
  bot.using = { name, start: matchTime, end: matchTime + WEAPONS[name].use * rand(1, 1.15) };
  bot.held = name;
  bot.burstLeft = 0;
}
function cancelBotUse(bot) {
  bot.using = null;
  bot.held = bot.weapon;
}
function finishBotUse(bot) {
  const info = WEAPONS[bot.using.name];
  if (info.kind === 'shield') bot.shield = Math.max(bot.shield || 0, Math.min(info.cap, (bot.shield || 0) + info.amount));
  else bot.health = Math.max(bot.health, Math.min(info.cap, bot.health + info.amount));
  bot.heals[bot.using.name] = Math.max(0, bot.heals[bot.using.name] - 1);
  cancelBotUse(bot);
  // patched up after running away: go back for whoever did it
  if (bot.revenge && !botPickHeal(bot) && matchTime - bot.revenge.t < 40) {
    bot.noise = { x: bot.revenge.x, z: bot.revenge.z, until: matchTime + 14 };
    bot.revenge = null;
  }
}

const botWantsLoot = (bot) => bot.stats.tier < 2 || botHealCount(bot) < 3 || bot.health + (bot.shield || 0) < 150;
function nearestBotChest(bot, maxDistance, near = null, nearMax = Infinity) {
  let best = null, bestD = maxDistance;
  for (const chest of chests) {
    if (chest.opened || (bot.banned.get(chest.index) || 0) > matchTime) continue;
    if (near && Math.hypot(chest.position.x - near.x, chest.position.z - near.z) > nearMax) continue;
    const d = Math.hypot(chest.position.x - bot.pos.x, chest.position.z - bot.pos.z);
    if (d < bestD && !outsideStorm(chest.position.x, chest.position.z) && !chestCutOff(chest)) { bestD = d; best = chest; }
  }
  return best;
}
/** An upstairs chest whose stairs were knocked down (bots can't get there). */
function chestCutOff(chest) {
  if (!brokenPieces.some((p) => p.kind === 'STAIRS')) return false;
  if (chest.block === undefined) chest.block = chest.position.y > terrainY(chest.position.x, chest.position.z) + 2 ? blockAt(chest.position.x, chest.position.z, chest.position.y + 0.5) : null;
  const b = chest.block;
  if (!b) return false;
  const level = Math.round((chest.position.y - b.floorY) / STOREY);
  for (let j = 0; j < Math.min(level, b.storeys.flights); j++) if (b.storeys.flightPieces[j].broken) return true;
  return false;
}
function botOpenChest(bot, chest) {
  markChestOpened(chest);
  if (isOnlineHost()) broadcast({ t: 'chestOpen', i: chest.index });
  for (const item of rollChest()) {
    const info = WEAPONS[item.name];
    if (info.consumable) {
      const keep = Math.min(info.stack - bot.heals[item.name], item.count);
      bot.heals[item.name] += keep;
      if (item.count > keep) dropItem({ name: item.name, count: item.count - keep }, chest.position, rand(1.6, 2.4), true);
    } else {
      const st = botWeaponStats[item.name];
      if (st.tier > bot.stats.tier || (st.tier === bot.stats.tier && item.name !== bot.weapon && Math.random() < 0.3)) {
        // upgrade: the old gun is left on the floor
        if (bot.weapon !== 'PICKAXE') dropItem({ name: bot.weapon, ammo: WEAPONS[bot.weapon].mag }, chest.position, rand(1.6, 2.4), true);
        setBotWeapon(bot, item.name);
      } else dropItem(item, chest.position, rand(1.6, 2.4), true); // not wanted: stays on the floor for someone else
    }
  }
  bot.magLeft = bot.stats.mag;
  bot.mats = Math.min(MATS_MAX, (bot.mats || 0) + 30); // (materials too, for cover)
  bot.lootChest = null;
  const d = Math.hypot(player.pos.x - chest.position.x, player.pos.z - chest.position.z);
  if (d < 45 && state === 'ground') playTone(660, 0.1, 0.05 * (1 - d / 45), 'triangle');
}

/** Eliminated players drop their loot, like in Fortnite. */
function dropBotLoot(bot) {
  if (state === 'menu') return;
  if (bot.weapon && bot.weapon !== 'PICKAXE') {
    const info = WEAPONS[bot.weapon];
    dropItem({ name: bot.weapon, ammo: info.mag }, bot.pos, 1.0);
    dropItem({ ammoType: info.ammo, amount: AMMO_AMOUNT[info.ammo] }, bot.pos, 1.3);
  }
  for (const name of CONSUMABLES) if (bot.heals[name] > 0) dropItem({ name, count: bot.heals[name] }, bot.pos, 1.5);
}

/** Hurt: run away from the fight, into a nearby building if there's one on the far side. */
function planRetreat(bot, enemy) {
  const ax = bot.pos.x - enemy.pos.x, az = bot.pos.z - enemy.pos.z, l = Math.hypot(ax, az) || 1;
  let target = null, bestD = 34;
  for (const house of houses) {
    const hx = house.x - bot.pos.x, hz = house.z - bot.pos.z, d = Math.hypot(hx, hz);
    if (d < bestD && d > 3 && (hx * ax + hz * az) / (d * l) > 0.25 && !outsideStorm(house.x, house.z)) { bestD = d; target = { x: house.x, z: house.z }; }
  }
  if (!target) {
    for (const turn of [0, 0.7, -0.7, 1.3, -1.3, 2]) {
      const c = Math.cos(turn), s = Math.sin(turn);
      const x = bot.pos.x + ((ax * c - az * s) / l) * 30, z = bot.pos.z + ((ax * s + az * c) / l) * 30;
      if (landEdge(x, z) > PLAY_EDGE - 0.05 || outsideStorm(x, z)) continue;
      target = { x, z };
      break;
    }
  }
  if (!target) target = { x: storm.center.x + rand(-10, 10), z: storm.center.y + rand(-10, 10) };
  bot.retreat = { ...target, until: matchTime + rand(3.5, 5) };
  bot.revenge = { x: enemy.pos.x, z: enemy.pos.z, t: matchTime };
}

const navPoint = { x: 0, z: 0 };
const houseLocal = (house, lx, lz) => {
  navPoint.x = house.x + lx * house.cos + lz * house.sin;
  navPoint.z = house.z - lx * house.sin + lz * house.cos;
  return navPoint;
};
/**
 * In a building with storeys: the way to another floor (or down to the door). Stairs are taken from the landing
 * at the bottom (reached from the room side, never across the opening of the flight below) to the landing at the top.
 */
function stairRoute(bot, b, level, want) {
  const S = b.storeys;
  const dx = bot.pos.x - b.x, dz = bot.pos.z - b.z;
  const lx = dx * b.cos - dz * b.sin, lz = dx * b.sin + dz * b.cos;
  const up = want > level;
  const j = up ? level : level - 1; // the flight to take
  const lane = j % 2 ? S.zB : S.zA, dir = j % 2 ? -1 : 1;
  const lowX = dir > 0 ? S.x0 : S.x1, highX = dir > 0 ? S.x1 : S.x0;
  const floorAt = b.floorY + level * STOREY;
  const inLane = Math.abs(lz - lane) <= S.band / 2 + 0.2 && lx > S.x0 - 0.4 && lx < S.x1 + 0.4;
  const roomSide = S.zB + S.band / 2 + 1.0; // the walkway in front of the stairs
  const goal = () => {
    bot.stairGoal = { b, j, from: level, x: up ? highX + dir * 1.7 : lowX - dir * 1.7, z: lane };
    return houseLocal(b, bot.stairGoal.x, bot.stairGoal.z);
  };
  // committed to this flight (from its landing or already on it): keep going until the floor changes
  const g = bot.stairGoal;
  if (g && g.b === b && g.j === j && g.from === level && Math.abs(lz - lane) < S.band / 2 + 0.8) return houseLocal(b, g.x, g.z);
  if (inLane && (up ? bot.pos.y > floorAt + 0.15 : bot.pos.y < floorAt - 0.15)) return goal();
  // otherwise to the landing at the flight's end on this floor (bottom going up, top going down), via the room side
  const endX = up ? lowX - dir * 1.4 : highX + dir * 1.4;
  if (Math.hypot(lx - endX, lz - lane) < 1.1) return goal();
  const onLanding = (lx - (up ? lowX : highX)) * (up ? -dir : dir) > 0.6;
  return onLanding ? houseLocal(b, endX, lane) : houseLocal(b, endX, roomSide);
}

/** Next point to walk to on the way to (tx, tz) (at height ty, if known), using doorways and stairs. */
function routeTo(bot, tx, tz, ty = null) {
  // in a building with storeys and the target is on another floor (or outside, while we're upstairs)
  const block = blockAt(bot.pos.x, bot.pos.z, bot.pos.y + 0.5);
  if (block) {
    const rel = (bot.pos.y - block.floorY) / STOREY, level = Math.round(rel);
    const g = bot.stairGoal;
    if (g && g.b === block) {
      // on a flight: finish it, off the end onto the landing, before doing anything else
      const dx = bot.pos.x - block.x, dz = bot.pos.z - block.z;
      const lx = dx * block.cos - dz * block.sin, lz = dx * block.sin + dz * block.cos;
      const S = block.storeys;
      const inCorridor = Math.abs(lz - g.z) < S.band / 2 + 0.3 && Math.abs(lx) < block.w / 2; // the lane, landings included
      if (Math.abs(rel - level) * STOREY > 0.7 || (inCorridor && Math.hypot(lx - g.x, lz - g.z) > 0.8)) return houseLocal(block, g.x, g.z);
      bot.stairGoal = null; // made it to the landing
    }
    const top = block.storeys.access ? block.storeys.n : block.storeys.n - 1;
    let want = 0;
    if (ty != null && blockAt(tx, tz, ty) === block) want = clamp(Math.round((ty - block.floorY) / STOREY), 0, top);
    if (want !== level) return stairRoute(bot, block, clamp(level, 0, top), want);
    bot.stairGoal = null;
    if (level > 0) {
      // same floor (or the roof): straight there, but first off the lane of the flight that comes up here
      // (walking back along it would take you down again)
      const S = block.storeys, j = level - 1;
      if (j < S.flights) {
        const dx = bot.pos.x - block.x, dz = bot.pos.z - block.z;
        const lz = dx * block.sin + dz * block.cos, lane = j % 2 ? S.zB : S.zA;
        const ttz = (tx - block.x) * block.sin + (tz - block.z) * block.cos;
        if (Math.abs(lz - lane) < S.band / 2 + 0.3 && Math.abs(ttz - lane) > S.band / 2) {
          const dir = j % 2 ? -1 : 1;
          return houseLocal(block, (dir > 0 ? S.x1 : S.x0) + dir * 1.7, S.zB + S.band / 2 + 1.0);
        }
      }
      return aroundHouses(bot, tx, tz, block);
    }
  }
  const here = houseAt(bot.pos.x, bot.pos.z, bot.pos.y + 0.5);
  const goal = houseAt(tx, tz, -Infinity);
  if (here && here !== goal) {
    const dx = bot.pos.x - here.x, dz = bot.pos.z - here.z;
    const lx = dx * here.cos - dz * here.sin, lz = dx * here.sin + dz * here.cos;
    const doorZ = here.d * 0.2;
    if (here.partitionX != null && lx > here.partitionX + 0.3) {
      return Math.abs(lz - doorZ) > 0.9 ? houseLocal(here, here.partitionX + 1.7, doorZ) : houseLocal(here, here.partitionX - 2, doorZ);
    }
    if (here.partitionX != null && lx > here.partitionX - 1.2 && Math.abs(lz - doorZ) < 1.8) return houseLocal(here, here.partitionX - 2.4, doorZ);
    return lz < here.d / 2 - 2.4 ? houseLocal(here, 0, here.d / 2 - 1.3) : houseLocal(here, 0, here.d / 2 + 4);
  }
  if (!here && goal) {
    // walk to the porch first, then commit to going straight in through the door (no dithering on the threshold)
    if (bot.entering !== goal) {
      const porch = houseLocal(goal, 0, goal.d / 2 + 4);
      const px = porch.x, pz = porch.z;
      if (Math.hypot(bot.pos.x - px, bot.pos.z - pz) > 2.2) return aroundHouses(bot, px, pz, null);
      bot.entering = goal;
    }
    return houseLocal(goal, 0, goal.d / 2 - 2);
  }
  if (here) bot.entering = null;
  return aroundHouses(bot, tx, tz, goal);
}

/** Liang–Barsky: does segment (ax,az)→(bx,bz) cross the box |x|<hx, |z|<hz? */
function segmentHitsBox(ax, az, bx, bz, hx, hz) {
  let t0 = 0, t1 = 1;
  const dx = bx - ax, dz = bz - az;
  for (const [p, q] of [[-dx, ax + hx], [dx, hx - ax], [-dz, az + hz], [dz, hz - az]]) {
    if (Math.abs(p) < 1e-9) { if (q < 0) return false; continue; }
    const r = q / p;
    if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
  }
  return t0 < t1;
}
/** Walk around buildings that stand between the bot and its target (via the best visible corner). */
function aroundHouses(bot, tx, tz, skip) {
  // (houses nowhere near the path are skipped up front: exact, since both tests below need the path to reach the house)
  const minX = Math.min(bot.pos.x, tx), maxX = Math.max(bot.pos.x, tx), minZ = Math.min(bot.pos.z, tz), maxZ = Math.max(bot.pos.z, tz);
  for (const h of houses) {
    if (h === skip) continue;
    const r = h.pathReach || (h.pathReach = Math.hypot(h.w / 2 + 1.4, h.d / 2 + 1.4) + 0.5);
    if (h.x < minX - r || h.x > maxX + r || h.z < minZ - r || h.z > maxZ + r) continue;
    const toLx = (x, z) => (x - h.x) * h.cos - (z - h.z) * h.sin;
    const toLz = (x, z) => (x - h.x) * h.sin + (z - h.z) * h.cos;
    const sx = toLx(bot.pos.x, bot.pos.z), sz = toLz(bot.pos.x, bot.pos.z);
    const ex = toLx(tx, tz), ez = toLz(tx, tz);
    const hx = h.w / 2 + 1.4, hz = h.d / 2 + 1.4;
    if (Math.abs(sx) < hx && Math.abs(sz) < hz) {
      // standing right next to the walls (e.g. just stepped out of the door): step away first
      if (Math.abs(ex) < hx && Math.abs(ez) < hz) continue;
      const ox = Math.abs(sx) / hx > Math.abs(sz) / hz;
      return houseLocal(h, ox ? Math.sign(sx) * (hx + 2) : sx, ox ? sz : Math.sign(sz) * (hz + 2));
    }
    if (!segmentHitsBox(sx, sz, ex, ez, hx, hz)) continue;
    let best = null, bestCost = Infinity;
    if (!bot.visited || bot.visited.house !== h || matchTime > bot.visited.until) bot.visited = { house: h, keys: new Set(), until: matchTime + 8 };
    for (const cx of [-1, 1]) for (const cz of [-1, 1]) {
      const px = cx * (hx + 1.2), pz = cz * (hz + 1.2), key = cx * 2 + cz;
      if (Math.hypot(px - sx, pz - sz) < 1.6) { bot.visited.keys.add(key); bot.visited.until = matchTime + 8; }
      if (bot.visited.keys.has(key)) continue; // corners already walked past: keep going round
      if (segmentHitsBox(sx, sz, px, pz, hx - 0.05, hz - 0.05)) continue;
      const cost = Math.hypot(px - sx, pz - sz) + Math.hypot(ex - px, ez - pz);
      if (cost < bestCost) { bestCost = cost; best = [px, pz]; }
    }
    if (best) return houseLocal(h, best[0], best[1]);
  }
  navPoint.x = tx;
  navPoint.z = tz;
  return navPoint;
}

let botFrame = 0;
function updateBots(dt) {
  botFrame++;
  const humansOut = assignBuddies();
  for (const bot of bots) {
    if (bot.status === 'dead') continue;
    if (bot.status === 'bus') {
      // teammates jump with the first of the squad to jump (you or a friend)
      if (busTime >= bot.dropAt || (bot.mate && humansOut > 0)) dropBot(bot);
      continue;
    }
    const mesh = bot.mesh;
    let enemy = null, enemyDistance = Infinity, fleeing = false, engaged = false, moving = false, speed = 6.2;
    if (bot.status === 'gliding') {
      if (bot.mate && bot.buddy) {
        const spot = mateSpot(bot, 7);
        bot.target.set(spot.x, 0, spot.z);
      }
      const dx = bot.target.x - bot.pos.x, dz = bot.target.z - bot.pos.z;
      const distance = Math.hypot(dx, dz) || 1;
      const step = Math.min(distance, dt * (bot.mate ? 10.5 : 8));
      bot.pos.x += (dx / distance) * step;
      bot.pos.z += (dz / distance) * step;
      bot.pos.y -= dt * 4.2;
      if (distance > 0.6) bot.facing = Math.atan2(dx, dz);
      bot.glider.position.set(bot.pos.x, bot.pos.y + GLIDER_Y, bot.pos.z);
      bot.glider.rotation.y = bot.facing + Math.PI;
      if (bot.pos.y <= groundAt(bot.pos.x, bot.pos.z, bot.pos.y) + 0.15) landBot(bot);
    } else {
      const outside = outsideStorm(bot.pos.x, bot.pos.z);
      if (outside) {
        bot.health -= storm.damage * dt;
        if (bot.health <= 0) { killBot(bot); continue; }
      }
      bot.scan -= dt;
      if (bot.scan <= 0) {
        bot.scan = 0.3;
        const found = findEnemy(bot);
        // a short reaction time when a new target shows up
        if (found && found !== bot.enemy) bot.cooldown = Math.max(bot.cooldown, rand(0.25, 0.5) / bot.skill);
        bot.enemy = found;
      }
      enemy = bot.enemy;
      if (enemy && (enemy === player ? !(player.alive && state === 'ground') : enemy.status !== 'alive')) enemy = bot.enemy = null;
      if (enemy) {
        enemyDistance = Math.hypot(enemy.pos.x - bot.pos.x, enemy.pos.z - bot.pos.z);
        bot.lastSeen = matchTime;
        bot.noise = null;
      }
      const hp = bot.health + (bot.shield || 0);
      // with only a pickaxe, an armed enemy far away isn't worth charging: keep looting instead
      const human = enemy === player || !!(enemy && enemy.remoteId);
      const threat = enemy && !(bot.stats.melee && (enemyDistance > 16 || (!human && enemyDistance > 6)));

      const outsideNext = !inCircle(bot.pos.x, bot.pos.z, storm.nextCenter.x, storm.nextCenter.y, storm.nextRadius * 0.92);
      fleeing = outside || (outsideNext && storm.stage !== 'final' && (storm.stage === 'shrink' || (storm.remaining < 22 && bot.smart > 0.35)));
      if (fleeing && bot.zoneIndex !== storm.index) {
        const ang = Math.random() * TAU, rad = Math.sqrt(Math.random()) * storm.nextRadius * 0.6;
        bot.wander.set(storm.nextCenter.x + Math.cos(ang) * rad, 0, storm.nextCenter.y + Math.sin(ang) * rad);
        bot.zoneIndex = storm.index;
      }
      const buddy = bot.mate ? bot.buddy : null;
      const toLeader = buddy ? Math.hypot(buddy.pos.x - bot.pos.x, buddy.pos.z - bot.pos.z) : Infinity;
      const leading = !!buddy;
      if (bot.assist && (matchTime > bot.assist.until || !leading)) bot.assist = null;

      // heals and shields: finish, get interrupted, or start one once it's quiet
      if (bot.using && !bot.frozen) {
        if (outside || (enemy && enemyDistance < 16) || (leading && toLeader > 32)) cancelBotUse(bot);
        else if (matchTime >= bot.using.end) finishBotUse(bot);
      }
      if (!bot.using && !outside && matchTime - bot.lastSeen > 1.3 && !(leading && toLeader > 22)) {
        const item = botPickHeal(bot);
        if (item) startBotUse(bot, item);
      }
      // top the magazine up when nobody's around
      if (!enemy && !bot.reloadUntil && bot.magLeft < bot.stats.mag) bot.reloadUntil = matchTime + bot.stats.reload;
      if (bot.reloadUntil && matchTime >= bot.reloadUntil) { bot.reloadUntil = 0; bot.magLeft = bot.stats.mag; }
      // looting: now and then pick a chest nearby (teammates only open chests close to you)
      {
        if (bot.lootChest && (bot.lootChest.opened || matchTime - bot.lootSince > 25)) {
          if (!bot.lootChest.opened) bot.banned.set(bot.lootChest.index, matchTime + 45);
          bot.lootChest = null;
        }
        bot.lootScan -= dt;
        if (bot.lootScan <= 0) {
          bot.lootScan = leading && bot.stats.melee ? rand(0.5, 1) : rand(1.5, 3);
          if (!bot.lootChest && !threat && botWantsLoot(bot)) {
            const unarmed = bot.stats.melee; // only a pickaxe: worth going a bit further for a gun
            const chest = leading ? nearestBotChest(bot, unarmed ? 75 : 48, buddy.pos, unarmed ? 62 : 40)
              : nearestBotChest(bot, bot.stats.melee ? 130 : hp < 100 && !botHealCount(bot) ? 110 : 75);
            if (chest) { bot.lootChest = chest; bot.lootSince = matchTime; }
          }
        }
      }

      let dirX = 0, dirZ = 0;
      const steer = (tx, tz, ty = null) => {
        const wp = routeTo(bot, tx, tz, ty);
        dirX = wp.x - bot.pos.x;
        dirZ = wp.z - bot.pos.z;
      };
      const fight = () => {
        if (!enemy || enemyDistance > bot.stats.range) return;
        engaged = true;
        bot.facing = Math.atan2(enemy.pos.x - bot.pos.x, enemy.pos.z - bot.pos.z);
        botTrigger(bot, enemy, enemyDistance, dt);
      };
      const tryJump = (chance) => {
        bot.jumpT -= dt;
        if (bot.jumpT > 0) return;
        bot.jumpT = rand(0.6, 1.8);
        if (bot.grounded && !bot.frozen && Math.random() < chance && !houseAt(bot.pos.x, bot.pos.z, bot.pos.y + 0.5)) { bot.vy = 8.6; bot.grounded = false; }
      };
      let strafing = false;
      if (bot.rush && !botRushStep(bot, enemy, dt)) bot.rushDir = null;
      if (bot.rush) {
        // ramp rush (see botRushStep): straight on up its ramps, then across; at the top, stand and fight
        if (bot.rushDir) {
          dirX = bot.rushDir[0]; dirZ = bot.rushDir[1];
          speed = bot.rush.phase === 'bridge' ? 7 : bot.rush.phase === 'back' ? 8 : 8.6;
          if (bot.rush.phase === 'back' && enemy) { engaged = true; bot.facing = Math.atan2(enemy.pos.x - bot.pos.x, enemy.pos.z - bot.pos.z); }
          else bot.facing = Math.atan2(DIRS[bot.rush.dir][0], DIRS[bot.rush.dir][1]);
        } else {
          speed = 0;
          fight();
        }
      } else if (bot.detour > 0) {
        bot.detour -= dt;
        dirX = bot.detourTarget.x - bot.pos.x; dirZ = bot.detourTarget.z - bot.pos.z;
        speed = 6.5;
        fight();
      } else if (leading && !(threat && enemyDistance < 34 && toLeader < 45)) {
        // teammate: play alongside its squad member — run to help whoever in the squad is under fire,
        // loot chests around, catch up when left behind, fight what comes close
        const assist = bot.assist && !threat && Math.hypot(bot.assist.x - buddy.pos.x, bot.assist.z - buddy.pos.z) < 75 ? bot.assist : null;
        const chest = bot.lootChest && !threat && toLeader < (bot.stats.melee ? 66 : 42) ? bot.lootChest.position : null;
        if (toLeader > (bot.stats.melee ? 75 : 55)) {
          const spot = mateSpot(bot);
          steer(spot.x, spot.z);
          speed = 12.5;
        } else if (assist) {
          steer(assist.x, assist.z);
          speed = 10;
          tryJump(0.25);
          if (Math.hypot(assist.x - bot.pos.x, assist.z - bot.pos.z) < 6) bot.assist = null;
        } else if (chest && Math.hypot(chest.x - bot.pos.x, chest.z - bot.pos.z) < 2.9 && Math.abs(chest.y - bot.pos.y) < 2.5) {
          botOpenChest(bot, bot.lootChest);
        } else if (chest) {
          steer(chest.x, chest.z, chest.y);
          speed = 8.5;
        } else if (toLeader > 8) {
          const spot = mateSpot(bot);
          steer(spot.x, spot.z);
          speed = toLeader > 22 ? 12.5 : toLeader > 12 ? 11.5 : 7;
        } else if (!enemy && !bot.using) {
          bot.facing = buddy.yaw + Math.PI;
        }
        fight();
      } else if (bot.using) {
        speed = 0; // healing up: stand still with the item in hand
      } else if (fleeing && !(enemy && enemyDistance < 14)) {
        steer(bot.wander.x, bot.wander.z);
        speed = 8;
        fight(); // shoots on the run
      } else if (enemy && hp < 45 && enemyDistance > 7 && (botHealCount(bot) > 0 || bot.smart > 0.4)) {
        // hurt: break off and run for cover, then heal
        if (!bot.retreat || matchTime > bot.retreat.until) planRetreat(bot, enemy);
        steer(bot.retreat.x, bot.retreat.z);
        speed = 9;
        tryJump(0.3);
      } else if (threat) {
        engaged = true;
        const toX = enemy.pos.x - bot.pos.x, toZ = enemy.pos.z - bot.pos.z;
        const len = Math.hypot(toX, toZ) || 1;
        bot.facing = Math.atan2(toX, toZ);
        const st = bot.stats;
        const near = st.shotgun ? 3.5 : st.range * 0.22, far = st.shotgun ? 8 : st.range * 0.55;
        bot.strafeT -= dt;
        if (bot.strafeT <= 0) { bot.strafeT = rand(0.3, 1.0); bot.strafeDir = Math.random() < 0.5 ? -1 : 1; }
        const perched = bot.pos.y - terrainY(bot.pos.x, bot.pos.z) > 4 && !houseAt(bot.pos.x, bot.pos.z, bot.pos.y + 0.5);
        if (botMayRush(bot, enemy, enemyDistance)) {
          speed = 0; // (from the next frame on: the rush)
        } else if (st.melee) {
          // pickaxe: run straight at them and swing
          steer(enemy.pos.x, enemy.pos.z, enemy.pos.y);
          speed = enemyDistance > 2.2 ? 9 : 0;
        } else if (perched && enemyDistance < st.range * 0.92) {
          speed = 0; // up on builds or a roof: stay put and shoot (strafing would walk it off the edge)
        } else if (enemyDistance > st.range * 0.92) {
          steer(enemy.pos.x, enemy.pos.z, enemy.pos.y);
          speed = 8.4;
        } else {
          // keep moving sideways (switching direction at random) while closing in or backing off to a good range
          const push = enemyDistance > far ? 0.85 : enemyDistance < near ? -0.7 : 0.1;
          dirX = (-toZ / len) * bot.strafeDir + (toX / len) * push;
          dirZ = (toX / len) * bot.strafeDir + (toZ / len) * push;
          speed = st.shotgun ? 7.8 : 6.6;
          strafing = true;
        }
        if (!perched) tryJump(0.6);
        botTrigger(bot, enemy, enemyDistance, dt);
      } else if (bot.retreat && matchTime < bot.retreat.until) {
        steer(bot.retreat.x, bot.retreat.z);
        speed = 9;
        if (Math.hypot(bot.retreat.x - bot.pos.x, bot.retreat.z - bot.pos.z) < 2.5) bot.retreat.until = 0;
      } else if (bot.lootChest && (bot.stats.tier === 0 || hp < 100 || !botHealCount(bot) || !bot.noise || matchTime > bot.noise.until)) {
        const c = bot.lootChest.position;
        const d = Math.hypot(c.x - bot.pos.x, c.z - bot.pos.z);
        if (d < 2.9 && Math.abs(c.y - bot.pos.y) < 2.5) { botOpenChest(bot, bot.lootChest); speed = 0; }
        else { steer(c.x, c.z, c.y); speed = d > 18 ? 8.2 : 6.5; }
      } else if (bot.noise && matchTime < bot.noise.until) {
        // heard shooting: go and see
        steer(bot.noise.x, bot.noise.z);
        speed = 8.2;
        if (Math.hypot(bot.noise.x - bot.pos.x, bot.noise.z - bot.pos.z) < 4) bot.noise = null;
      } else {
        bot.noise = null;
        if (Math.hypot(bot.wander.x - bot.pos.x, bot.wander.z - bot.pos.z) < 4) chooseBotWander(bot);
        steer(bot.wander.x, bot.wander.z);
        speed = bot.smart > 0.5 ? 7 : 6.2;
      }
      if (bot.frozen || speed <= 0) { dirX = 0; dirZ = 0; }
      const len = Math.hypot(dirX, dirZ);
      const startX = bot.pos.x, startZ = bot.pos.z;
      if (len > 0.01) {
        moving = true;
        bot.pos.x += (dirX / len) * speed * dt;
        bot.pos.z += (dirZ / len) * speed * dt;
        if (!engaged) bot.facing = Math.atan2(dirX, dirZ);
      }
      resolveCollisions(bot.pos, 0.7);
      clampToIsland(bot.pos, 4);
      // blocked by a wall / tree for a while → walk somewhere else for a bit
      const progressed = Math.hypot(bot.pos.x - startX, bot.pos.z - startZ);
      if (len > 0.01 && progressed < speed * dt * 0.35) bot.stuck += dt;
      else bot.stuck = Math.max(0, bot.stuck - dt * 0.5);
      let blocker = bot.stuck > 0.3 && builds.size && len > 0.01 && matchTime - (bot.buildHitAt || 0) > 0.55 ? buildAhead(bot, dirX / len, dirZ / len) : null;
      if (blocker && bot.rush && blocker.piece.type === 'ramp' && blocker.piece.owner === `bot:${bot.team}`) blocker = null; // (its own way up)
      if (blocker) {
        // a build in the way: pickaxe it down
        bot.buildHitAt = matchTime;
        bot.swingStart = matchTime;
        hitPiece(blocker.piece, PICKAXE_PIECE_DAMAGE, blocker.point);
        bot.stuck = 0.3;
      } else if (bot.rush) {
        // (a rush deals with getting stuck itself)
      } else if (strafing && bot.stuck > 0.25) {
        // strafing into a wall: just go the other way
        bot.strafeDir *= -1;
        bot.strafeT = rand(0.5, 1);
        bot.stuck = 0;
      } else if (bot.stuck > 0.7) {
        // side-step around whatever blocks the way, then try again
        const l = Math.hypot(dirX, dirZ) || 1, side = Math.random() < 0.5 ? -1 : 1;
        bot.detourTarget.set(bot.pos.x + (-dirZ / l) * side * 9 - (dirX / l) * 2.5, 0, bot.pos.z + (dirX / l) * side * 9 - (dirZ / l) * 2.5);
        bot.detour = 1.2;
        bot.stuck = 0;
        if (bot.grounded && !bot.frozen && Math.random() < 0.5) bot.vy = 8.6;
        if (++bot.detours > 3) {
          bot.detours = 0;
          if (fleeing) bot.zoneIndex = -1;
          else if (bot.lootChest) { bot.banned.set(bot.lootChest.index, matchTime + 45); bot.lootChest = null; }
          else if (bot.noise) bot.noise = null;
          else chooseBotWander(bot);
        }
      }
      // watchdog: no real progress for a while (and not fighting / healing) → start over somewhere else
      if (Math.hypot(bot.pos.x - bot.watchX, bot.pos.z - bot.watchZ) > 3) {
        bot.watchX = bot.pos.x; bot.watchZ = bot.pos.z; bot.watchT = 0;
      } else if (!engaged && !bot.using && !(leading && toLeader < 12)) {
        bot.watchT += dt;
        if (bot.watchT > 6) {
          bot.watchT = 0;
          bot.entering = null;
          bot.visited = null;
          bot.zoneIndex = -1;
          if (bot.lootChest) { bot.banned.set(bot.lootChest.index, matchTime + 45); bot.lootChest = null; }
          bot.noise = null;
          bot.retreat = null;
          chooseBotWander(bot, bot.pos.x, bot.pos.z, 26);
          const a = Math.random() * TAU;
          bot.detourTarget.set(bot.pos.x + Math.cos(a) * 12, 0, bot.pos.z + Math.sin(a) * 12);
          bot.detour = 2;
        }
      }
      // gravity (and combat jumps)
      const ground = groundAt(bot.pos.x, bot.pos.z, bot.pos.y);
      if (bot.vy > 0 || bot.pos.y > ground + 0.05) {
        bot.vy -= 24 * dt;
        bot.pos.y += bot.vy * dt;
        if (bot.pos.y <= ground) { bot.pos.y = ground; bot.vy = 0; }
      } else {
        bot.pos.y = ground;
        bot.vy = 0;
      }
      const wasGrounded = bot.grounded;
      bot.grounded = bot.pos.y <= ground + 0.05 && bot.vy <= 0;
      bot.airborne = bot.pos.y > ground + 0.4;
      // fall damage: measured from the highest point of the fall
      if (!bot.grounded) bot.fallPeak = Math.max(bot.fallPeak ?? bot.pos.y, bot.pos.y);
      else {
        const hurt = !wasGrounded ? fallDamage((bot.fallPeak ?? bot.pos.y) - bot.pos.y) : 0;
        bot.fallPeak = bot.pos.y;
        if (hurt && !isClient()) {
          bot.lastFall = { at: matchTime, amount: hurt };
          if (damageBot(bot, hurt, false, null, true)) continue;
        }
      }
    }
    bot.aiming = engaged;
    bot.sprinting = moving && !engaged && speed >= 7.8;
    mesh.position.copy(bot.pos);
    const d2 = mesh.position.distanceToSquared(camera.position);
    const near = d2 < 250 * 250;
    if (mesh.visible !== near) setCharacterVisible(mesh, near);
    setCharacterShadow(mesh, d2 < 70 * 70);
    // with 50 players: characters far away are animated less often (every third frame)
    bot.animDt = (bot.animDt || 0) + dt;
    if (near && (d2 < 90 * 90 || (botFrame + bot.id) % 3 === 0)) {
      const adt = Math.min(bot.animDt, 0.12);
      bot.animDt = 0;
      animateCharacter(mesh, adt, {
        facing: bot.facing, pitch: 0, aim: engaged ? 1 : 0, sprint: bot.sprinting, gliding: bot.status === 'gliding', airborne: bot.airborne,
        firing: mesh.userData.anim.recoil > 0.3, weapon: bot.held,
        reload: bot.reloadUntil ? clamp(1 - (bot.reloadUntil - matchTime) / bot.stats.reload, 0, 1) : -1,
        use: bot.using ? (matchTime - bot.using.start) / (bot.using.end - bot.using.start) : -1,
        swing: matchTime - (bot.swingStart ?? -9) < 0.5 ? (matchTime - bot.swingStart) / 0.5 : -1,
      });
      placeBlob(mesh, bot.pos.x, bot.pos.z, bot.pos.y);
    }
  }
}

/* =====================================================================
   Storm
   ===================================================================== */
function updateStorm(dt) {
  storm.stageTime += dt;
  const phase = activePhases[Math.min(storm.index, activePhases.length - 1)];
  if (storm.stage === 'wait') {
    storm.remaining = Math.max(0, phase.wait - storm.stageTime);
    if (storm.stageTime >= phase.wait) {
      storm.stage = 'shrink';
      storm.stageTime = 0;
      storm.damage = phase.damage;
      storm.fromCenter.copy(storm.center);
      storm.fromRadius = storm.radius;
      showToast('THE STORM IS CLOSING IN');
      playTone(170, 0.5, 0.14, 'sawtooth');
    }
  } else if (storm.stage === 'shrink') {
    const t = clamp(storm.stageTime / phase.shrink, 0, 1);
    storm.remaining = Math.max(0, phase.shrink - storm.stageTime);
    storm.center.lerpVectors(storm.fromCenter, storm.nextCenter, t);
    storm.radius = lerp(storm.fromRadius, storm.nextRadius, t);
    if (t >= 1) {
      storm.index++;
      storm.stageTime = 0;
      if (storm.index >= activePhases.length) {
        storm.stage = 'final';
        storm.remaining = 0;
      } else {
        storm.stage = 'wait';
        pickNextZone();
        showToast('NEW SAFE ZONE MARKED ON THE MAP');
      }
    }
  }
}

function updateStormEffects(dt) {
  stormWall.scale.set(storm.radius, 1, storm.radius);
  stormWall.position.x = storm.center.x;
  stormWall.position.z = storm.center.y;
  stormTexture.repeat.x = Math.max(1, (TAU * storm.radius) / 90);
  stormTexture.offset.x += dt * 0.012;
  const showRing = false; // like Fortnite, the next safe zone is shown on the map only
  nextZoneRing.visible = showRing;
  if (showRing) {
    nextZoneRing.scale.set(storm.nextRadius, 1, storm.nextRadius);
    nextZoneRing.position.x = storm.nextCenter.x;
    nextZoneRing.position.z = storm.nextCenter.y;
  }
  const exposed = player.alive && (state === 'ground' || state === 'gliding') && outsideStorm(player.pos.x, player.pos.z);
  ui['storm-overlay'].classList.toggle('active', exposed);
  ui['storm-warning'].classList.toggle('hidden', !exposed);
  if (exposed) {
    setText(ui['storm-warning'], `YOU ARE IN THE STORM · −${storm.damage} HP / SEC`);
    player.stormTick += dt;
    if (player.stormTick >= 1) { player.stormTick -= 1; damagePlayer(storm.damage, 'the storm'); }
  } else player.stormTick = 0;
}

function updateStormHud() {
  const total = activePhases.length;
  const phase = activePhases[Math.min(storm.index, total - 1)];
  setText(ui['storm-phase'], `PHASE ${Math.min(storm.index + 1, total)}/${total}`);
  let label, time, progress;
  if (storm.stage === 'wait') { label = 'STORM CLOSES IN'; time = formatClock(Math.ceil(storm.remaining)); progress = storm.stageTime / phase.wait; }
  else if (storm.stage === 'shrink') { label = 'STORM SHRINKING'; time = formatClock(Math.ceil(storm.remaining)); progress = storm.stageTime / phase.shrink; }
  else { label = 'FINAL ZONE'; time = '—'; progress = 1; }
  setText(ui['storm-label'], label);
  setText(ui['storm-time'], time);
  setStyle(ui['storm-progress'], 'width', `${(clamp(progress, 0, 1) * 100).toFixed(1)}%`);
  ui['storm-panel'].classList.toggle('shrinking', storm.stage === 'shrink');
  setText(ui['storm-detail'], storm.stage === 'final' ? `RADIUS ${Math.round(storm.radius)} M · ${storm.damage} DMG/S` : `NEXT ZONE ${Math.round(storm.nextRadius)} M · ${storm.damage} DMG/S`);
}

/* =====================================================================
   Player
   ===================================================================== */
function toggleCrouch(force) {
  if (state !== 'ground') return;
  player.crouching = force ?? !player.crouching;
  ui['crouch-tag'].classList.toggle('hidden', !player.crouching);
}

function jump() {
  if (state !== 'ground' || !player.grounded) return;
  if (player.crouching) toggleCrouch(false);
  player.grounded = false;
  player.jumpVelocity = 9.5;
}

function updatePlayer(dt) {
  if (state === 'bus') {
    player.pos.copy(bus.position);
    return;
  }
  move.set(0, 0, 0);
  if (keys.has('KeyW')) move.z -= 1;
  if (keys.has('KeyS')) move.z += 1;
  if (keys.has('KeyA')) move.x -= 1;
  if (keys.has('KeyD')) move.x += 1;
  const facing = player.yaw + Math.PI;

  if (state === 'gliding') {
    // no keys: drift straight down; any direction key: glide that way
    const steering = move.lengthSq() > 0;
    const lateral = move.x;
    if (steering) {
      move.normalize().applyAxisAngle(upAxis, player.yaw);
      player.pos.x += move.x * 10.5 * dt;
      player.pos.z += move.z * 10.5 * dt;
    }
    player.pos.y -= dt * 3.7;
    resolveCollisions(player.pos, 0.75);
    clampToIsland(player.pos);
    playerMesh.position.copy(player.pos);
    playerGlider.position.set(player.pos.x, player.pos.y + GLIDER_Y, player.pos.z);
    playerGlider.rotation.y = player.yaw;
    playerGlider.rotation.z = approach(playerGlider.rotation.z, -lateral * 0.2, 5, dt);
    animateCharacter(playerMesh, dt, { facing, pitch: clamp(player.pitch, -0.5, 0.5), gliding: true, weapon: player.weapon, reload: -1 });
    placeBlob(playerMesh, player.pos.x, player.pos.z, player.pos.y);
    if (player.pos.y <= groundAt(player.pos.x, player.pos.z, player.pos.y) + 0.15) {
      state = 'ground';
      player.pos.y = groundAt(player.pos.x, player.pos.z, player.pos.y);
      player.fallPeak = player.pos.y;
      player.jumpVelocity = 0;
      player.grounded = true;
      player.crouching = false;
      ui['crouch-tag'].classList.add('hidden');
      player.pitch = clamp(player.pitch, pitchMin(), pitchMax());
      playerMesh.position.copy(player.pos);
      playerGlider.visible = false;
      playerGlider.rotation.z = 0;
      ui['landed-banner'].classList.add('hidden');
      updatePhase('ON THE GROUND', 'Find a chest. Gear up. Stay in the zone.');
      showToast('LANDED · FIND A CHEST');
    }
    return;
  }

  // ---- on the ground ----
  forward.set(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
  right.set(Math.cos(player.yaw), 0, -Math.sin(player.yaw));
  const direction = forward.multiplyScalar(-move.z).add(right.multiplyScalar(move.x));
  const wantsMove = direction.lengthSq() > 0;
  const sprint = wantsMove && (keys.has('ShiftLeft') || keys.has('ShiftRight'));
  if (sprint && player.crouching) toggleCrouch(false); // sprinting stands you up
  if (sprint && player.using) cancelUse(); // so does breaking into a run while healing
  player.sprinting = sprint;
  player.aiming = aimHeld && !sprint && !player.build;
  if (wantsMove) {
    direction.normalize();
    const speed = moveSpeed * (player.aiming ? 0.62 : 1) * (sprint ? 1.45 : 1) * (player.crouching ? 0.5 : 1) * (player.using ? 0.45 : 1);
    // in short steps when the frame rate is low, so a big step can't carry you through a thin wall
    const dist = speed * dt, steps = Math.max(1, Math.ceil(dist / 0.45));
    for (let i = 0; i < steps; i++) {
      player.pos.x += (direction.x * dist) / steps;
      player.pos.z += (direction.z * dist) / steps;
      if (steps > 1) {
        resolveCollisions(player.pos, 0.75);
        if (player.grounded) { const g = groundAt(player.pos.x, player.pos.z, player.pos.y); if (g >= player.pos.y - 0.7) player.pos.y = g; }
      }
    }
  }
  resolveCollisions(player.pos, 0.75);
  clampToIsland(player.pos);
  const groundHeight = groundAt(player.pos.x, player.pos.z, player.pos.y);
  if (player.grounded && groundHeight < player.pos.y - 0.7) {
    // walked off a roof edge or a ledge
    player.grounded = false;
    player.jumpVelocity = 0;
  }
  if (player.grounded) {
    player.pos.y = groundHeight;
    player.fallPeak = player.pos.y;
  } else {
    player.jumpVelocity -= 24 * dt;
    player.pos.y += player.jumpVelocity * dt;
    player.fallPeak = Math.max(player.fallPeak ?? player.pos.y, player.pos.y);
    if (player.pos.y <= groundHeight) {
      player.pos.y = groundHeight;
      player.jumpVelocity = 0;
      player.grounded = true;
      // fall damage: from the highest point of the fall (a jump off a two-storey build is fine)
      const hurt = fallDamage(player.fallPeak - player.pos.y);
      player.fallPeak = player.pos.y;
      if (hurt) {
        playTone(95, 0.16, 0.22, 'square');
        damagePlayer(hurt, 'fall');
        if (!player.alive) return;
      }
    }
  }
  if (player.reloading && matchTime >= player.reloadEnd) finishReload();
  updateUse();
  if (fireHeld && !edit.b && (player.build || WEAPONS[player.weapon].auto)) tryShoot(true);
  playerMesh.position.copy(player.pos);
  animateCharacter(playerMesh, dt, {
    facing, pitch: player.pitch, aim: player.aiming, sprint, firing: matchTime - player.lastShot < 0.35, airborne: !player.grounded,
    weapon: player.weapon, reload: player.reloading ? (matchTime - player.reloadStart) / (player.reloadEnd - player.reloadStart) : -1,
    crouch: player.crouching, swap: 1 - (matchTime - player.swapStart) / 0.3,
    swing: matchTime - player.swingStart < 0.5 ? (matchTime - player.swingStart) / 0.5 : -1,
    use: player.using ? (matchTime - player.using.start) / (player.using.end - player.using.start) : -1,
  });
  placeBlob(playerMesh, player.pos.x, player.pos.z, player.pos.y);
  const chest = nearestChest();
  const drop = nearestDrop();
  ui['interact-prompt'].classList.toggle('hidden', !chest && !drop);
  if (drop && (!chest || Math.hypot(player.pos.x - drop.x, player.pos.z - drop.z) < Math.hypot(player.pos.x - chest.position.x, player.pos.z - chest.position.z))) {
    const item = drop.item, full = !player.slots.includes(null) && !(WEAPONS[item.name].consumable && player.slots.some((slot) => slot && slot.name === item.name && slot.count < WEAPONS[item.name].stack));
    setText(ui['interact-prompt'], `E  ${full && player.active >= 0 ? 'SWAP FOR' : 'PICK UP'} ${item.name}${item.count > 1 ? ` ×${item.count}` : ''}`);
  } else if (chest) setText(ui['interact-prompt'], 'E  OPEN SUPPLY CHEST');
  const weaponInfo = WEAPONS[player.weapon];
  setStyle(ui['reload-bar'], 'width', player.reloading && weaponInfo.reload ? `${(clamp((matchTime - player.reloadStart) / weaponInfo.reload, 0, 1) * 100).toFixed(1)}%` : '0%');
}

/* =====================================================================
   Camera
   ===================================================================== */
const camRay = new THREE.Raycaster();
const camPivot = new THREE.Vector3();
let camReach = 10;
let LOBBY = null;
const makeLobby = () => {
  // a quiet bit of coast with nothing built right next to it
  let a = 2.35;
  for (let k = 0; k < 120; k++) {
    const t = 2.35 + k * 0.05, r = coastRadius(t) * 0.8, x = Math.cos(t) * r, z = Math.sin(t) * r;
    if (!houses.some((h) => Math.hypot(h.x - x, h.z - z) < 38) && !locations.some((p) => Math.hypot(p.x - x, p.z - z) < 70)) { a = t; break; }
  }
  const r = coastRadius(a) * 0.8;
  const spot = new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r);
  spot.y = terrainY(spot.x, spot.z);
  const out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
  const side = new THREE.Vector3(-out.z, 0, out.x);
  return { spot, out, side, facing: Math.atan2(out.x, out.z) };
};
function updateLobby(dt) {
  LOBBY ||= makeLobby();
  if (!playerMesh.visible) setCharacterVisible(playerMesh, true);
  playerMesh.position.copy(LOBBY.spot);
  playerGlider.visible = false;
  animateCharacter(playerMesh, dt, { facing: LOBBY.facing + Math.sin(performance.now() * 0.0004) * 0.12, pitch: 0, aim: 0, weapon: 'PICKAXE', reload: -1 });
  placeBlob(playerMesh, LOBBY.spot.x, LOBBY.spot.z, LOBBY.spot.y);
}
let debugCam = null; // (debug: a fixed camera for screenshots)
function updateCamera(dt) {
  if (debugCam) {
    camera.position.set(debugCam[0], debugCam[1], debugCam[2]);
    camera.lookAt(debugCam[3], debugCam[4], debugCam[5]);
    return;
  }
  let fovTarget = 64;
  if (state === 'menu') {
    // lobby: your character stands on the coast with the island behind, the camera in front of them
    LOBBY ||= makeLobby();
    const { spot, out, side } = LOBBY;
    desiredCamera.set(spot.x + out.x * 8.4 - side.x * 1.3, spot.y + 2.6, spot.z + out.z * 8.4 - side.z * 1.3);
    cameraLook.set(spot.x - side.x * 1.3, spot.y + 2.0, spot.z - side.z * 1.3);
    fovTarget = 46;
  } else if (state === 'spectate') {
    const target = spectateTarget();
    const anchor = target ? target.view : player.pos;
    const yaw = target ? target.yaw : player.yaw;
    tmpA.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    desiredCamera.copy(anchor).addScaledVector(tmpA, -9);
    desiredCamera.y = Math.max(anchor.y + 4.5, terrainY(desiredCamera.x, desiredCamera.z) + 1);
    cameraLook.copy(anchor).addScaledVector(tmpA, 8);
    cameraLook.y = anchor.y + 2.2;
    if (target) updatePhase('ELIMINATED', `Spectating ${target.name} — your squad fights on`);
  } else if (state === 'bus' && bus.visible) {
    // Free orbit around the bus: drag the mouse to look at the island going by.
    tmpA.set(-Math.sin(player.yaw) * Math.cos(player.pitch), Math.sin(player.pitch), -Math.cos(player.yaw) * Math.cos(player.pitch));
    desiredCamera.copy(bus.position).addScaledVector(tmpA, -52);
    cameraLook.copy(bus.position);
    cameraLook.y += 1;
    fovTarget = settings.fov + 6;
  } else {
    const aim = state === 'ground' ? playerMesh.userData.anim.aim : 0;
    const gliding = state === 'gliding';
    const posPitch = gliding ? -0.12 + Math.max(0, player.pitch) * 0.5 : player.pitch;
    const lookPitch = gliding ? player.pitch * 0.8 : player.pitch;
    tmpA.set(-Math.sin(player.yaw) * Math.cos(posPitch), Math.sin(posPitch), -Math.cos(player.yaw) * Math.cos(posPitch));
    tmpB.set(-Math.sin(player.yaw) * Math.cos(lookPitch), Math.sin(lookPitch), -Math.cos(player.yaw) * Math.cos(lookPitch));
    const distance = gliding ? cameraDistance + 5 : (insideHouse ? 4.8 : cameraDistance) - aim * 1.1;
    const shoulder = lerp(insideHouse ? 1.6 : shoulderOffset, insideHouse ? 1.35 : 1.75, aim);
    desiredCamera.copy(player.pos).addScaledVector(tmpA, -distance);
    desiredCamera.x += Math.cos(player.yaw) * shoulder;
    desiredCamera.z -= Math.sin(player.yaw) * shoulder;
    const crouchDrop = state === 'ground' ? playerMesh.userData.anim.crouch * 0.85 : 0;
    desiredCamera.y += lerp(2.5, 2.7, aim) - crouchDrop;
    cameraLook.copy(player.pos);
    cameraLook.y += 2.5 - crouchDrop;
    cameraLook.addScaledVector(tmpB, 18);
    if (!insideHouse) desiredCamera.y = Math.max(desiredCamera.y, terrainY(desiredCamera.x, desiredCamera.z) + 0.9);
    // keep walls, ceilings and roofs between the camera and the player out of the way
    camPivot.set(player.pos.x, player.pos.y + 2.9 - crouchDrop, player.pos.z);
    tmpB.copy(desiredCamera).sub(camPivot);
    const want = tmpB.length();
    tmpB.divideScalar(want || 1);
    camRay.set(camPivot, tmpB);
    camRay.far = want + 0.4;
    const hit = camRay.intersectObjects(houseOccluders, false)[0];
    let blocked = hit ? hit.distance : Infinity;
    if (buildOcc.size && buildsNear(camPivot.x, camPivot.z)) blocked = Math.min(blocked, buildRayHit(camRay.ray, camRay.far)?.distance ?? Infinity); // your own box keeps the camera in too
    const allowed = blocked < Infinity ? Math.max(0.6, blocked - 0.45) : want;
    camReach = allowed < camReach ? allowed : approach(camReach, allowed, 5, dt);
    desiredCamera.copy(camPivot).addScaledVector(tmpB, Math.min(camReach, want));
    const tooClose = camReach < 1.6 && !gliding;
    playerMesh.visible = !tooClose;
    fovTarget = gliding ? settings.fov + 6 : lerp(settings.fov, settings.fov - 10, aim);
  }
  const fov = approach(camera.fov, fovTarget, 10, dt);
  if (Math.abs(fov - camera.fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
  camera.position.copy(desiredCamera);
  camera.lookAt(cameraLook);
}

/* =====================================================================
   Mini-map
   ===================================================================== */
const FULL_VIEW = MAX_COAST * 1.06; // world units from the centre to the edge of the full map (main island)
const fullView = () => matchIsland.max * 1.06; // ...of the island this match is on
const MINI_VIEW = 125;                  // the minimap shows ~125 units around you
/**
 * Draws the island. `full` = the big map (whole island, north up); otherwise the minimap,
 * zoomed and centred on the player (or the bus).
 */
/** Sea, coast, fields, plazas and houses: drawn once per island and map size, then reused every frame. */
const mapBases = new Map();
function mapBase(isl, full, size, view, u) {
  const key = `${isl.id}:${full ? size : 'mini'}:${size}`;
  if (mapBases.has(key)) return mapBases.get(key);
  // the full map is always the whole island; the minimap gets the island at its own scale, and shows a window of it
  const ext = full ? view : isl.max * 1.08 + 6;
  const sc = size / 2 / view;
  const n = full ? size : Math.ceil(2 * ext * sc);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = n;
  const ctx = canvas.getContext('2d');
  const x0 = isl.x - ext, z0 = isl.z - ext;
  const X = (x) => (x - x0) * sc;
  const Z = (z) => (z - z0) * sc;
  drawMapStatic(ctx, isl, full, n, sc, u, X, Z);
  const base = { canvas, k: sc, x0, z0 };
  mapBases.set(key, base);
  return base;
}

function drawMapStatic(ctx, isl, full, size, sc, u, X, Z) {
  ctx.fillStyle = '#3c6a6f';
  ctx.fillRect(0, 0, size, size);
  const coast = (k) => {
    ctx.beginPath();
    for (let i = 0; i <= 180; i++) {
      const a = (i / 180) * TAU, r = isl.coast(a) * k;
      const px = X(isl.x + Math.cos(a) * r), pz = Z(isl.z + Math.sin(a) * r);
      if (i) ctx.lineTo(px, pz); else ctx.moveTo(px, pz);
    }
    ctx.fill();
  };
  ctx.fillStyle = '#4b7c80'; coast(1.04); // shallow water
  ctx.fillStyle = '#c4b585'; coast(0.95);
  ctx.fillStyle = '#6f8653'; coast(0.85);
  // themed ground: wheat fields, quarry gravel, plazas
  for (const place of locations) {
    if (place.island !== isl.id) continue;
    const x = X(place.x), z = Z(place.z);
    if (place.theme === 'farm') {
      ctx.fillStyle = 'rgba(201, 176, 97, 0.75)';
      ctx.beginPath(); ctx.arc(x, z, 82 * sc, 0, TAU); ctx.arc(x, z, 40 * sc, 0, TAU, true); ctx.fill();
    } else if (place.theme === 'quarry') {
      ctx.fillStyle = 'rgba(143, 139, 128, 0.8)';
      ctx.beginPath(); ctx.arc(x, z, 70 * sc, 0, TAU); ctx.fill();
    }
    for (const road of place.roads || []) {
      ctx.save();
      ctx.translate(X(road.x), Z(road.z));
      ctx.rotate(road.angle);
      ctx.fillStyle = '#6d6f72';
      ctx.fillRect((-road.len / 2) * sc, (-road.wid / 2) * sc, road.len * sc, road.wid * sc);
      ctx.restore();
    }
    ctx.fillStyle = THEMES[place.theme].plaza;
    ctx.beginPath(); ctx.arc(x, z, (place.layout === 'city' ? 11 : 20) * sc, 0, TAU); ctx.fill();
    if (place.theme === 'castle') {
      ctx.strokeStyle = '#8a8370';
      ctx.lineWidth = 3 * u * (full ? 1 : 1.4);
      ctx.strokeRect(X(place.x - 52), Z(place.z - 52), 104 * sc, 104 * sc);
    }
  }
  if (full) {
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    const step = isl === ISLANDS.main ? 100 : 50;
    for (let i = -6; i <= 6; i++) {
      ctx.beginPath(); ctx.moveTo(X(isl.x + i * step), 0); ctx.lineTo(X(isl.x + i * step), size); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, Z(isl.z + i * step)); ctx.lineTo(size, Z(isl.z + i * step)); ctx.stroke();
    }
  }
  for (const house of houses) {
    ctx.save();
    ctx.translate(X(house.x), Z(house.z));
    ctx.rotate(-house.angle);
    ctx.fillStyle = house.roofHex || '#b9a67f';
    ctx.fillRect((-house.w / 2) * sc, (-house.d / 2) * sc, house.w * sc, house.d * sc);
    ctx.strokeStyle = 'rgba(16, 24, 18, 0.6)';
    ctx.lineWidth = Math.max(1, u);
    ctx.strokeRect((-house.w / 2) * sc, (-house.d / 2) * sc, house.w * sc, house.d * sc);
    ctx.restore();
  }
}

function renderMap(ctx, size, full) {
  const isl = matchIsland;
  const view = full ? fullView() : MINI_VIEW;
  const focus = full ? null : (state === 'bus' && bus.visible ? bus.position : player.pos);
  const fx = focus ? focus.x : isl.x, fz = focus ? focus.z : isl.z;
  const c = size / 2, sc = c / view;
  const X = (x) => c + (x - fx) * sc;
  const Z = (z) => c + (z - fz) * sc;
  const u = full ? size / 720 : size / 300; // size of marks, in canvas pixels per "unit"
  ctx.fillStyle = '#3c6a6f';
  ctx.fillRect(0, 0, size, size);
  const base = mapBase(isl, full, size, view, u);
  if (full) ctx.drawImage(base.canvas, 0, 0);
  else {
    // the window around you, cut from the island picture (clipped to it: past its edge there's only sea)
    const k = base.k, sx = Math.round((fx - view - base.x0) * k), sy = Math.round((fz - view - base.z0) * k), sw = 2 * view * k;
    const ratio = size / sw, n = base.canvas.width;
    const x0 = Math.max(0, sx), y0 = Math.max(0, sy), x1 = Math.min(n, sx + sw), y1 = Math.min(n, sy + sw);
    if (x1 > x0 && y1 > y0) ctx.drawImage(base.canvas, x0, y0, x1 - x0, y1 - y0, (x0 - sx) * ratio, (y0 - sy) * ratio, (x1 - x0) * ratio, (y1 - y0) * ratio);
  }
  ctx.fillStyle = 'rgba(240, 196, 94, 0.95)';
  const chestSize = (full ? 5 : 5) * u;
  for (const chest of chests) {
    if (chest.opened) continue;
    ctx.fillRect(X(chest.position.x) - chestSize / 2, Z(chest.position.z) - chestSize / 2, chestSize, chestSize);
  }
  // storm: everything outside the safe circle is tinted
  const cx = X(storm.center.x), cy = Z(storm.center.y), cr = storm.radius * sc;
  ctx.beginPath();
  ctx.rect(0, 0, size, size);
  ctx.moveTo(cx + cr, cy);
  ctx.arc(cx, cy, cr, 0, TAU, true);
  ctx.fillStyle = 'rgba(146, 70, 255, 0.45)';
  ctx.fill();
  ctx.lineWidth = 2.5 * u;
  ctx.strokeStyle = '#c9a2ff';
  ctx.beginPath(); ctx.arc(cx, cy, cr, 0, TAU); ctx.stroke();
  if (storm.stage !== 'final') {
    ctx.lineWidth = 2 * u;
    ctx.strokeStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(X(storm.nextCenter.x), Z(storm.nextCenter.y), storm.nextRadius * sc, 0, TAU); ctx.stroke();
  }
  if (bus.visible) {
    ctx.strokeStyle = '#e2d38a';
    ctx.lineWidth = 2 * u;
    ctx.setLineDash([6 * u, 6 * u]);
    ctx.beginPath();
    ctx.moveTo(X(busRoute.start.x), Z(busRoute.start.z));
    ctx.lineTo(X(busRoute.end.x), Z(busRoute.end.z));
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#e8d480';
    ctx.beginPath(); ctx.arc(X(bus.position.x), Z(bus.position.z), 7 * u, 0, TAU); ctx.fill();
  }
  // location names last, Fortnite-style (white, heavy outline), nudged so two names never overlap
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `${Math.round((full ? 17 : 15) * u * (full ? 1 : 1.2))}px 'Anton', Impact, sans-serif`;
  ctx.lineJoin = 'round';
  const placed = [];
  for (const place of locations) {
    if (place.island !== isl.id) continue;
    const x = X(place.x);
    let z = Z(place.z);
    if (x < -80 || x > size + 80 || z < -30 || z > size + 30) continue;
    const text = place.name;
    const w = ctx.measureText(text).width + 6 * u, h = (full ? 20 : 18) * u;
    for (const dz of [0, h * 1.05, -h * 1.05, h * 2.1, -h * 2.1]) {
      if (!placed.some((r) => Math.abs(r.x - x) < (r.w + w) / 2 && Math.abs(r.z - (z + dz)) < (r.h + h) / 2)) { z += dz; break; }
    }
    placed.push({ x, z, w, h });
    ctx.lineWidth = 5 * u;
    ctx.strokeStyle = 'rgba(10, 14, 30, 0.92)';
    ctx.strokeText(text, x, z);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(text, x, z);
  }
  // waypoint marker
  markers.forEach((marker) => {
    const x = X(marker.x), y = Z(marker.z), r = 9 * u;
    ctx.fillStyle = markerColors[marker.slot];
    ctx.strokeStyle = '#101812';
    ctx.lineWidth = 2 * u;
    ctx.beginPath(); ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath();
    ctx.fill(); ctx.stroke();
  });
  for (const bot of bots) {
    if (!bot.mate || bot.status === 'dead' || bot.status === 'bus') continue;
    ctx.fillStyle = squadColors[bot.colorIndex ?? bot.mateIndex + 1];
    ctx.strokeStyle = '#101812';
    ctx.lineWidth = 2 * u;
    ctx.beginPath(); ctx.arc(X(bot.pos.x), Z(bot.pos.z), 6 * u, 0, TAU); ctx.fill(); ctx.stroke();
  }
  for (const rec of net.remote.values()) {
    if (matchMode === 'versus' && state !== 'spectate') break;
    if (!rec.alive || rec.left || !rec.seen || (rec.s !== STATE_CODES.gliding && rec.s !== STATE_CODES.ground)) continue;
    ctx.fillStyle = squadColors[rec.color];
    ctx.strokeStyle = '#101812';
    ctx.lineWidth = 2 * u;
    ctx.beginPath(); ctx.arc(X(rec.view.x), Z(rec.view.z), 7 * u, 0, TAU); ctx.fill(); ctx.stroke();
  }
  if (state !== 'bus' && state !== 'spectate') {
    ctx.save();
    ctx.translate(X(player.pos.x), Z(player.pos.z));
    ctx.rotate(Math.atan2(-Math.cos(player.yaw), -Math.sin(player.yaw)));
    const a = 2.3 * u;
    ctx.fillStyle = '#d7f47d';
    ctx.strokeStyle = '#101812';
    ctx.lineWidth = 1.6 * u;
    ctx.beginPath(); ctx.moveTo(6 * a, 0); ctx.lineTo(-4 * a, 4 * a); ctx.lineTo(-2 * a, 0); ctx.lineTo(-4 * a, -4 * a); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
  }
}
const drawMap = () => {
  renderMap(mapCtx, ui['map-canvas'].width, false);
  const focus = state === 'bus' ? null : player.pos;
  let label = matchMode === 'versus' ? 'THE VAN' : 'THE BUS';
  if (focus) {
    const near = locations.find((place) => Math.hypot(place.x - focus.x, place.z - focus.z) < 75);
    label = near ? near.name : 'WILDERNESS';
  }
  setText(ui['map-location'], label);
};

/* ---- waypoint markers ---- */
function addMarker(x, z) {
  clearMarkers();
  const slot = 0;
  markers.push({ x, z, slot });
  const beam = markerBeams[slot];
  beam.position.set(x, groundAt(x, z) + 70, z);
  beam.visible = true;
  playTone(880, 0.08, 0.08, 'triangle');
}
function removeMarker(index) {
  const [marker] = markers.splice(index, 1);
  if (marker) markerBeams[marker.slot].visible = false;
}
function clearMarkers() {
  while (markers.length) removeMarker(0);
}
const waypointEls = markerColors.map((color) => {
  const el = document.createElement('div');
  el.className = 'waypoint hidden';
  el.innerHTML = `<i style="background:${color}"></i><b></b>`;
  ui.waypoints.append(el);
  return el;
});
const waypointVec = new THREE.Vector3();
function updateWaypoints() {
  waypointEls.forEach((el) => el.classList.add('hidden'));
  if (state === 'menu') return;
  for (const marker of markers) {
    const el = waypointEls[marker.slot];
    waypointVec.set(marker.x, terrainY(marker.x, marker.z) + 8, marker.z).project(camera);
    let sx = waypointVec.x, sy = waypointVec.y;
    if (waypointVec.z > 1) {
      const m = Math.max(Math.abs(sx), Math.abs(sy), 1e-3);
      sx = (-sx / m) * 0.92; sy = (-sy / m) * 0.88;
    } else {
      const m = Math.max(Math.abs(sx) / 0.94, Math.abs(sy) / 0.88, 1);
      sx /= m; sy /= m;
    }
    el.style.left = `${(sx * 0.5 + 0.5) * innerWidth}px`;
    el.style.top = `${(-sy * 0.5 + 0.5) * innerHeight}px`;
    el.lastChild.textContent = `${Math.round(Math.hypot(marker.x - player.pos.x, marker.z - player.pos.z))} m`;
    el.classList.remove('hidden');
  }
}

/* ---- full-screen map (M) ---- */
function setMapOpen(open, relock = true) {
  if (open && !(state === 'bus' || state === 'gliding' || state === 'ground')) return;
  mapOpen = open;
  ui['map-overlay'].classList.toggle('hidden', !open);
  if (open) {
    document.exitPointerLock?.();
    fireHeld = false;
    aimHeld = false;
    renderMap(fullMapCtx, FULL_MAP, true);
  } else if (relock) tryLock();
}

const squadColors = ['#d7f47d', '#7fd4e6', '#f0b27a', '#c9a2ff', '#ff8f8f', '#8fffc0', '#ffd86b', '#9fb4ff'];
const mateTagEls = new Map();
function buildSquadHud() {
  ui['squad-hud'].textContent = '';
  ui['mate-tags'].textContent = '';
  mateTagEls.clear();
  const mates = matchMode === 'versus' ? [] : [...net.remote.values(), ...bots.filter((bot) => bot.mate)];
  ui['squad-hud'].classList.toggle('hidden', mates.length === 0);
  for (const bot of mates) {
    const row = document.createElement('div');
    row.className = 'mate-row';
    const tint = squadColors[bot.remoteId ? bot.color : bot.colorIndex ?? bot.mateIndex + 1];
    row.style.setProperty('--c', tint);
    const dot = document.createElement('span');
    dot.className = 'dot';
    const name = document.createElement('b');
    name.textContent = bot.name;
    const bar = document.createElement('div');
    bar.className = 'bar';
    const fill = document.createElement('i');
    bar.append(fill);
    row.append(dot, name, bar);
    ui['squad-hud'].append(row);
    const tag = document.createElement('div');
    tag.className = 'mate-tag hidden';
    tag.style.setProperty('--c', tint);
    const tagName = document.createElement('span');
    tagName.textContent = bot.name;
    const tagDist = document.createElement('small');
    tag.append(tagName, tagDist);
    ui['mate-tags'].append(tag);
    mateTagEls.set(bot, { row, fill, tag, tagDist });
  }
}
const tagVec = new THREE.Vector3();
function updateSquadHud() {
  for (const [bot, el] of mateTagEls) {
    const human = !!bot.remoteId;
    const alive = human ? bot.alive && !bot.left : bot.status !== 'dead';
    el.row.classList.toggle('down', !alive);
    setStyle(el.fill, 'width', `${alive ? Math.round(clamp(bot.health, 0, 100)) : 0}%`);
    const onIsland = human ? bot.seen && (bot.s === STATE_CODES.gliding || bot.s === STATE_CODES.ground) : bot.status !== 'bus';
    const visible = alive && onIsland && state !== 'bus' && state !== 'menu';
    if (!visible) { el.tag.classList.add('hidden'); continue; }
    const at = human ? bot.view : bot.pos;
    const gliding = human ? bot.s === STATE_CODES.gliding : bot.status === 'gliding';
    tagVec.set(at.x, at.y + (gliding ? 8.5 : 4.3), at.z).project(camera);
    const viewer = state === 'spectate' && spectateTarget() ? spectateTarget().view : player.pos;
    const dist = Math.hypot(at.x - viewer.x, at.z - viewer.z);
    if (tagVec.z > 1 || Math.abs(tagVec.x) > 1.05 || Math.abs(tagVec.y) > 1.05 || dist > 220) { el.tag.classList.add('hidden'); continue; }
    el.tag.classList.remove('hidden');
    el.tag.style.left = `${(tagVec.x * 0.5 + 0.5) * innerWidth}px`;
    el.tag.style.top = `${(-tagVec.y * 0.5 + 0.5) * innerHeight}px`;
    setText(el.tagDist, dist > 25 ? `${Math.round(dist)} m` : '');
  }
}

const dmgPool = Array.from({ length: 28 }, () => {
  const el = document.createElement('div');
  el.className = 'dmg';
  el.style.display = 'none';
  ui['damage-numbers'].append(el);
  return { el, pos: new THREE.Vector3(), life: 0, drift: 0 };
});
let dmgCursor = 0;
const DMG_LIFE = 0.95;
/** Floating number at the hit point: white = health, blue = shield, yellow = headshot. */
function spawnDamageNumber(point, amount, kind = '') {
  const d = dmgPool[dmgCursor++ % dmgPool.length];
  d.pos.copy(point);
  d.pos.y += 0.5;
  d.life = DMG_LIFE;
  d.drift = (Math.random() - 0.5) * 60;
  d.el.className = `dmg ${kind}`;
  d.el.textContent = String(Math.max(1, Math.round(amount)));
  d.el.style.display = '';
}
const dmgVec = new THREE.Vector3();
function updateDamageNumbers(dt) {
  for (const d of dmgPool) {
    if (d.life <= 0) continue;
    d.life -= dt;
    dmgVec.copy(d.pos).project(camera);
    if (d.life <= 0 || dmgVec.z > 1) { d.el.style.display = 'none'; if (d.life <= 0) continue; continue; }
    d.el.style.display = '';
    const t = 1 - d.life / DMG_LIFE;
    const x = (dmgVec.x * 0.5 + 0.5) * innerWidth + d.drift * t;
    const y = (-dmgVec.y * 0.5 + 0.5) * innerHeight - 70 * t;
    const pop = t < 0.12 ? 1.45 - t * 3.75 : 1;
    d.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%) scale(${pop.toFixed(2)})`;
    d.el.style.opacity = t > 0.6 ? ((1 - t) / 0.4).toFixed(2) : '1';
  }
}

const interiorLight = new THREE.PointLight('#ffd29a', 0, 30, 1.2);
interiorLight.position.set(0, -100, 0);
scene.add(interiorLight);
function updateHouseInterior(dt) {
  const house = state === 'ground' || state === 'gliding' ? houseAt(player.pos.x, player.pos.z, player.pos.y) : null;
  insideHouse = state === 'ground' ? house : null;
  if (house) {
    interiorLight.position.copy(house.lamp);
    // in tall buildings, the lamp of the floor you're on
    if (house.storeys) interiorLight.position.y += clamp(Math.floor((player.pos.y - house.floorY + 1) / STOREY), 0, house.storeys.n - 1) * STOREY;
  }
  interiorLight.intensity = approach(interiorLight.intensity, house ? 60 : 0, 6, dt);
}

/* =====================================================================
   Main loop
   ===================================================================== */
function animate() {
  requestAnimationFrame(animate);
  frame(true);
}
/** One step of the game; `render` is false for the background ticks below. */
let lastFrameAt = 0;
const perfStats = { on: false, frames: 0, logic: 0, render: 0, worst: 0 };
let lastShadowAt = -1e9;
function frame(render) {
  lastFrameAt = performance.now();
  const dt = Math.min(clock.getDelta(), 0.1);
  const playing = state === 'bus' || state === 'gliding' || state === 'ground' || state === 'spectate';
  clouds.rotation.y += dt * 0.004;
  for (const tick of animatedProps) tick(dt);
  updateBusSound();
  if (playing) {
    matchTime += dt;
    updateBus(dt);
    if (state !== 'spectate') updatePlayer(dt);
    if (isClient()) updateBotPuppets(dt);
    else {
      updateBots(dt);
      updateStorm(dt);
    }
    updateStormEffects(dt);
    updateHouseInterior(dt);
    updateDrops(dt);
    if (!mapOpen) {
      const lookX = (keys.has('ArrowLeft') ? 1 : 0) - (keys.has('ArrowRight') ? 1 : 0);
      const lookY = (keys.has('ArrowUp') ? 1 : 0) - (keys.has('ArrowDown') ? 1 : 0);
      if (lookX || lookY) {
        player.yaw += lookX * 2 * dt;
        player.pitch = clamp(player.pitch + lookY * 1.3 * dt, pitchMin(), pitchMax());
      }
    }
    if (state === 'bus' && busRoute.done === false) {
      updatePhase(matchMode === 'versus' ? 'VAN IN FLIGHT' : 'BUS IN FLIGHT', 'Look around, then choose your drop');
      const open = busDoorsOpen();
      setText(ui['bus-sub'], open
        ? `Doors open: jump now — auto-drop in ${Math.max(0, Math.ceil(busRoute.autoDrop - busTime))}s`
        : `Doors open over the island in ${Math.max(1, Math.ceil(busRoute.dropIn - busTime))}s`);
      if (ui['drop-button'].disabled === open) ui['drop-button'].disabled = !open;
    }
    aliveCount = countAlive();
    setText(ui['players-alive'], String(aliveCount));
    if (!net.online && (player.alive || state === 'spectate') && bots.every((bot) => bot.status === 'dead' || bot.mate)) finishMatch(true);
    else if (!net.online && state === 'spectate' && matesAlive() === 0) finishMatch(false, player.deathCause);
    if (toastTimer > 0) {
      toastTimer -= dt;
      if (toastTimer <= 0) ui.toast.classList.remove('visible');
    }
    if (hitMarkerTimer > 0) hitMarkerTimer -= dt;
    updateCrosshair(dt);
    updateBuildGhost();
    updatePieceHud();
    if (player.reloading) setText(ui['ammo-count'], 'RELOADING…');
    else if (ui['ammo-count']._text === 'RELOADING…') syncHud();
    updateStormHud();
    drawMap();
    if (mapOpen) renderMap(fullMapCtx, FULL_MAP, true);
  }
  updateNetwork(dt);
  updateEffects(dt);
  if (state === 'menu') updateLobby(dt);
  updateCamera(dt);
  updateWaypoints();
  updateSquadHud();
  updateDamageNumbers(dt);
  updateCollapses();
  // the island's shadows are drawn once; redrawn (not too often) after something was built or broken
  if (render && lastFrameAt - lastShadowAt > (graphicsLevel === 'fast' ? 1500 : 600) && shadowsWanted()) {
    renderer.shadowMap.needsUpdate = true;
    sun.shadow.needsUpdate = true;
    lastShadowAt = lastFrameAt;
  }
  if (perfStats.on) {
    const t1 = performance.now();
    if (render) renderer.render(scene, camera);
    const t2 = performance.now();
    perfStats.frames++;
    perfStats.logic += t1 - lastFrameAt;
    perfStats.render += t2 - t1;
    perfStats.worst = Math.max(perfStats.worst, t2 - lastFrameAt);
  } else if (render) renderer.render(scene, camera);
}

/*
 * Browsers stop requestAnimationFrame in hidden tabs. If the host of an online match switches tab (to send the code
 * on a chat app, say) the match would freeze for everybody, so while hidden a worker's timer (which browsers don't
 * pause) keeps the simulation and the network going, without drawing.
 */
let backgroundTicker = null;
function setBackgroundTicking(on) {
  if (on && !backgroundTicker) {
    // only when the browser really stopped drawing (some keep animation frames going in hidden tabs)
    const tick = () => { if (document.hidden && performance.now() - lastFrameAt > 45) frame(false); };
    try {
      const url = URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 50);'], { type: 'text/javascript' }));
      const worker = new Worker(url);
      let ticked = false;
      worker.onmessage = () => { ticked = true; tick(); };
      const ticker = { stop: () => { worker.terminate(); URL.revokeObjectURL(url); } };
      const fallback = () => { // workers not allowed here: a (throttled) timer is better than a frozen match
        worker.terminate();
        if (backgroundTicker !== ticker) return;
        const timer = setInterval(tick, 50);
        backgroundTicker = { stop: () => clearInterval(timer) };
      };
      worker.onerror = fallback;
      setTimeout(() => { if (!ticked) fallback(); }, 1500);
      backgroundTicker = ticker;
    } catch {
      const timer = setInterval(tick, 50); // throttled, but better than a frozen match
      backgroundTicker = { stop: () => clearInterval(timer) };
    }
  } else if (!on && backgroundTicker) {
    backgroundTicker.stop();
    backgroundTicker = null;
  }
}
document.addEventListener('visibilitychange', () => {
  setBackgroundTicking(document.hidden && net.online && net.role === 'host' && (state === 'bus' || state === 'gliding' || state === 'ground' || state === 'spectate'));
});

/* =====================================================================
   Input
   ===================================================================== */
$('#play-button').addEventListener('click', () => {
  if (mode === 'versus' && squad.members.length < 2) {
    joinStatus('Versus needs an opponent: share your code with a friend or add an AI opponent.', 'warn');
    return;
  }
  startMatch();
});
$('#drop-button').addEventListener('click', () => beginDrop(false));
$('#return-button').addEventListener('click', toMenu);
/* =====================================================================
   Squad lobby + online squads (WebRTC via PeerJS)
   The squad leader's browser hosts: it simulates bots, storm, chests and damage
   and streams a compact snapshot to friends; each friend simulates their own
   character and streams it back. The squad code is the leader's peer address.
   ===================================================================== */
const SQUAD_MAX = 4;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MATE_NAMES = ['KESTREL', 'NOVA', 'BRAMBLE', 'ROOK', 'JUNIPER', 'ECHO', 'ATLAS', 'VEGA', 'MAGPIE', 'SORREL', 'QUILL', 'TALON'];
const loadName = () => { try { return localStorage.getItem('skyfall.name') || ''; } catch { return ''; } };
const saveName = (value) => { try { localStorage.setItem('skyfall.name', value); } catch { /* storage unavailable */ } };
const cleanName = (value) => String(value || '').toUpperCase().replace(/[^A-Z0-9 _-]/g, '').slice(0, 14);
const squad = { code: '', members: [{ you: true, name: cleanName(loadName()) || 'PLAYER' }] };
const makeCode = () => `VR-${Array.from({ length: 4 }, () => CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)]).join('')}`;
const joinStatus = (text, kind = '') => {
  const el = $('#join-status');
  el.textContent = text;
  el.className = `join-status ${kind}`;
};

/* ---------- networking state ---------- */
const NET_VERSION = 'skyfall-net-16';
const urlParams = new URLSearchParams(location.search);
const netSupported = typeof window.RTCPeerConnection === 'function' && !urlParams.has('offline');
const peerOptions = () => {
  const options = { debug: 0 };
  if (urlParams.get('peerhost')) {
    options.host = urlParams.get('peerhost');
    options.port = Number(urlParams.get('peerport') || 9000);
    options.path = urlParams.get('peerpath') || '/';
    options.secure = urlParams.get('peersecure') === '1';
  }
  if (urlParams.get('ice') === 'none') options.config = { iceServers: [] };
  return options;
};
const peerIdFor = (code) => `skyfall-${code.toLowerCase()}`;
const net = {
  role: 'host', // 'host' (also when alone/offline) or 'client'
  peer: null, conns: new Map(), hostConn: null, myId: '', status: 'off', retries: 0,
  lobby: null, joinCode: '', joinTimer: 0,
  online: false, remote: new Map(), fx: [], sendClock: 0,
  heard: new Map(), lastHeard: 0, hitsSent: 0, hitsApplied: 0, beats: 0,
};
let PeerClass = null;
async function loadPeer() {
  if (!PeerClass) ({ Peer: PeerClass } = await import('peerjs'));
  return PeerClass;
}
const isClient = () => net.role === 'client' && net.online;
const isOnlineHost = () => net.role === 'host' && net.online;
const r2 = (v) => Math.round(v * 100) / 100;

function setNetStatus(kind) {
  net.status = kind;
  const el = $('#net-status');
  const text = {
    connecting: 'CONNECTING TO THE ONLINE LOBBY…',
    online: 'ONLINE · FRIENDS CAN JOIN WITH YOUR CODE',
    offline: 'ONLINE LOBBY UNAVAILABLE · AI PLAYERS ONLY',
    unsupported: 'THIS BROWSER CAN\'T PLAY ONLINE · AI PLAYERS ONLY',
    joined: 'CONNECTED TO THE SQUAD LEADER',
  }[kind] || '';
  el.textContent = text;
  el.className = `net-status ${kind}`;
}

function leaveNetwork() {
  clearTimeout(net.joinTimer);
  for (const conn of net.conns.values()) { try { conn.close(); } catch { /* ignore */ } }
  net.conns.clear();
  if (net.hostConn) { try { net.hostConn.close(); } catch { /* ignore */ } }
  net.hostConn = null;
  if (net.peer) { try { net.peer.destroy(); } catch { /* ignore */ } }
  net.peer = null;
  net.lobby = null;
  net.role = 'host';
  net.myId = '';
  squad.members = squad.members.filter((member) => !member.friend);
}

/* ---------- hosting ---------- */
async function ensureHosting() {
  if (!isParty() || net.role === 'client' || net.peer) return;
  if (!netSupported) { setNetStatus('unsupported'); return; }
  setNetStatus('connecting');
  let Peer;
  try { Peer = await loadPeer(); } catch { setNetStatus('offline'); return; }
  if (net.peer || net.role === 'client' || !isParty()) return;
  const peer = new Peer(peerIdFor(squad.code), peerOptions());
  net.peer = peer;
  peer.on('open', (id) => { net.myId = id; net.retries = 0; setNetStatus('online'); });
  peer.on('connection', acceptConnection);
  peer.on('disconnected', () => { if (!peer.destroyed && net.peer === peer) setTimeout(() => { if (!peer.destroyed) peer.reconnect(); }, 2000); });
  peer.on('error', (err) => {
    if (net.peer !== peer) return;
    if (err.type === 'unavailable-id' && net.retries++ < 4) {
      peer.destroy();
      net.peer = null;
      squad.code = makeCode();
      $('#group-code').textContent = squad.code;
      ensureHosting();
    } else if (['network', 'server-error', 'socket-error', 'socket-closed', 'unavailable-id', 'browser-incompatible', 'ssl-unavailable'].includes(err.type)) {
      setNetStatus('offline');
    }
  });
}

function broadcast(message, except = null) {
  for (const [id, conn] of net.conns) if (id !== except && conn.open) conn.send(message);
}
function sendTo(id, message) {
  const conn = net.conns.get(id);
  if (conn && conn.open) conn.send(message);
}
function broadcastLobby() {
  broadcast({
    t: 'lobby',
    mode,
    code: squad.code,
    members: squad.members.map((m) => ({ name: m.name, kind: m.you ? 'host' : m.bot ? 'bot' : 'friend', id: m.you ? net.myId : m.id || '' })),
  });
}

function acceptConnection(conn) {
  conn.on('data', (message) => hostReceive(conn, message));
  conn.on('close', () => hostDrop(conn.peer));
  conn.on('error', () => hostDrop(conn.peer));
}

function hostReceive(conn, msg) {
  if (!msg || typeof msg !== 'object') return;
  const id = conn.peer;
  net.heard.set(id, performance.now());
  if (msg.t === 'hello') {
    const reject = (reason) => { conn.send({ t: 'reject', reason }); setTimeout(() => conn.close(), 300); };
    if (msg.v !== NET_VERSION) return reject('version');
    if (state !== 'menu' && state !== 'result') return reject('in-match');
    if (squad.members.length >= partyMax()) {
      // make room by dropping an AI player, if there is one
      const ai = squad.members.findLastIndex((m) => m.bot);
      if (ai < 0) return reject('full');
      squad.members.splice(ai, 1);
    }
    net.conns.set(id, conn);
    const name = cleanName(msg.name) || 'FRIEND';
    squad.members.push({ friend: true, id, name });
    if (isParty()) joinStatus(`${name} joined your ${mode === 'versus' ? 'match' : 'squad'}.`, 'ok');
    renderLobby();
    broadcastLobby();
    return;
  }
  if (!net.conns.has(id)) return;
  const member = squad.members.find((m) => m.id === id);
  switch (msg.t) {
    case 'name':
      if (member) { member.name = cleanName(msg.name) || 'FRIEND'; renderLobby(); broadcastLobby(); }
      break;
    case 'p':
      receivePlayerState(msg.s, msg.fx, id);
      break;
    case 'hit': {
      if (!Number.isInteger(msg.b)) break;
      const bot = bots[msg.b];
      if (!bot || bot.status !== 'alive' || bot.mate || !(msg.d > 0) || msg.d > 200) break;
      net.hitsApplied++;
      const rec = net.remote.get(id);
      if (damageBot(bot, msg.d, false, rec ? rec.pos : null)) sendTo(id, { t: 'elim' });
      break;
    }
    case 'pvp': {
      // versus: a guest hit another human (maybe you)
      if (matchMode !== 'versus' || typeof msg.to !== 'string' || !(msg.d > 0) || msg.d > 200) break;
      if (msg.to === net.myId) { if (state === 'ground' || state === 'gliding') damagePlayer(msg.d, 'player', id); }
      else if (net.remote.get(msg.to)?.alive) sendTo(msg.to, { t: 'dmg', a: msg.d, src: 'player', by: id });
      break;
    }
    case 'died':
      if (matchMode === 'versus') creditElimination(msg.by, id);
      break;
    case 'pk': {
      // a guest hit a piece of the map or a build
      if (!Number.isInteger(msg.i) || !(msg.d > 0) || state === 'menu') break;
      const p = pieceById(msg.i);
      if (!p || p.broken) break;
      applyPieceDamage(p, Math.min(msg.d, 300)); // (no single hit does more)
      broadcast({ t: 'ph', i: p.id, hp: r2(p.hp) });
      break;
    }
    case 'be': {
      // a guest edits a build (in Versus only their own)
      const b = builds.get(msg.i);
      if (!b || !validMask(msg.m) || state === 'menu' || !editAllowed(b, id)) break;
      if (editBuild(b, msg.m)) broadcast({ t: 'be', i: b.id, m: msg.m });
      break;
    }
    case 'bd': {
      // a guest puts up a build: the host gives it its id (or says no, and they get their materials back)
      const spec = { k: msg.k, x: msg.x, z: msg.z, y: msg.y, d: msg.d };
      if (!validSpec(spec) || state === 'menu' || state === 'result') { sendTo(id, { t: 'bx', q: msg.q }); break; }
      const b = createBuild(spec, nextBuildId++, id);
      if (b) broadcast({ t: 'bo', id: b.id, ...spec, q: msg.q, by: id });
      else sendTo(id, { t: 'bx', q: msg.q });
      break;
    }
    case 'chest': {
      if (!Number.isInteger(msg.i)) break;
      const chest = chests[msg.i];
      if (!chest || chest.opened) break;
      markChestOpened(chest);
      sendTo(id, { t: 'chestOk', i: msg.i });
      broadcast({ t: 'chestOpen', i: msg.i }, id);
      break;
    }
    case 'quit': {
      const rec = net.remote.get(id);
      if (rec) { rec.alive = false; rec.left = true; rec.status = 'away'; }
      break;
    }
    default: break;
  }
}

function hostDrop(id) {
  if (!net.conns.has(id)) return;
  net.conns.delete(id);
  const member = squad.members.find((m) => m.id === id);
  squad.members = squad.members.filter((m) => m.id !== id);
  const rec = net.remote.get(id);
  if (rec) { rec.alive = false; rec.left = true; rec.status = 'away'; }
  if (member && state !== 'menu') showToast(`${member.name} LEFT THE MATCH`);
  else if (member) joinStatus(`${member.name} left the squad.`);
  renderLobby();
  broadcastLobby();
}

/* ---------- joining ---------- */
function normalizeCode(raw) {
  let code = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.startsWith('VR')) code = code.slice(2);
  return code ? `VR-${code.slice(0, 4)}` : '';
}

function failJoin(text) {
  leaveNetwork();
  joinStatus(text, 'warn');
  renderLobby();
  ensureHosting();
}

async function joinSquad() {
  const code = normalizeCode($('#join-code').value);
  if (!/^VR-[A-Z0-9]{4}$/.test(code)) { joinStatus('Codes look like VR-7K2Q: VR- and 4 letters or numbers.', 'warn'); return; }
  if (code === squad.code) { joinStatus("That's your own squad code — share it instead.", 'warn'); return; }
  if (!netSupported) { joinStatus("This browser can't connect to other players (WebRTC is unavailable).", 'warn'); return; }
  joinStatus(`Looking for squad ${code}…`);
  leaveNetwork();
  net.role = 'client';
  net.joinCode = code;
  renderLobby();
  let Peer;
  try { Peer = await loadPeer(); } catch { failJoin("Couldn't load the online module. Check your connection and try again."); return; }
  const peer = new Peer(undefined, peerOptions());
  net.peer = peer;
  peer.on('open', (id) => {
    net.myId = id;
    const conn = peer.connect(peerIdFor(code), { reliable: true, serialization: 'json' });
    net.hostConn = conn;
    conn.on('open', () => conn.send({ t: 'hello', v: NET_VERSION, name: squad.members[0].name }));
    // only the current connection counts: messages still in flight after you were kicked or left are dropped
    const current = () => net.hostConn === conn && net.role === 'client';
    conn.on('data', (msg) => { if (current()) clientReceive(msg); });
    conn.on('close', () => { if (current()) clientLost(); });
    conn.on('error', () => { if (current()) clientLost(); });
  });
  peer.on('error', (err) => {
    if (net.peer !== peer) return;
    if (err.type === 'peer-unavailable') failJoin(`No squad with code ${code} is online right now. Check the code, and make sure your friend has the Squad tab open.`);
    else if (!net.lobby) failJoin("Couldn't reach the online lobby. Check your connection and try again.");
  });
  net.joinTimer = setTimeout(() => {
    if (net.role === 'client' && !net.lobby) failJoin(`Squad ${code} didn't answer. Try again in a moment.`);
  }, 15000);
}

const MATCH_MESSAGES = new Set(['s', 'dmg', 'feed', 'elim', 'chestOk', 'chestOpen', 'end', 'ph', 'bo', 'bx', 'be']);
function clientReceive(msg) {
  if (!msg || typeof msg !== 'object') return;
  net.lastHeard = performance.now();
  // left the match early (back in the lobby): the rest of that match is no longer yours
  if (MATCH_MESSAGES.has(msg.t) && !net.online) return;
  switch (msg.t) {
    case 'reject':
      failJoin({ full: 'That lobby is full.', 'in-match': 'That squad is in a match right now. Try again when it ends.', version: 'Your friend is running a different version of the game. Both of you should reload the page.' }[msg.reason] || "Couldn't join that squad.");
      break;
    case 'kick':
      failJoin('The squad leader removed you from the squad.');
      break;
    case 'lobby':
      clearTimeout(net.joinTimer);
      net.lobby = msg.members;
      net.joinCode = msg.code;
      if (msg.mode === 'squad' || msg.mode === 'versus') { mode = msg.mode; showModeCards(); }
      setNetStatus('joined');
      joinStatus(mode === 'versus' ? `You're in ${msg.code}'s Versus lobby. The leader starts the match.` : `You're in squad ${msg.code}. The leader deploys the squad.`, 'ok');
      renderLobby();
      break;
    case 'start':
      startMatch(msg);
      break;
    case 's':
      if (Array.isArray(msg.st) && Array.isArray(msg.b) && Array.isArray(msg.p) && Array.isArray(msg.fx)) applySnapshot(msg);
      break;
    case 'dmg':
      if (!(msg.a > 0) || msg.a > 300) break;
      if (state === 'ground' || state === 'gliding') damagePlayer(msg.a, msg.src || 'bot', msg.by || '', typeof msg.n === 'string' ? msg.n.slice(0, 14) : '');
      break;
    case 'feed':
      if (typeof msg.text === 'string' && !msg.text.endsWith(` ${squad.members[0].name}`)) showToast(msg.text.slice(0, 60));
      break;
    case 'elim':
      player.eliminations++;
      showToast('ELIMINATION CONFIRMED');
      syncHud();
      break;
    case 'chestOk':
      if (Number.isInteger(msg.i) && chests[msg.i]) { chests[msg.i].pending = false; openChest(chests[msg.i]); }
      break;
    case 'chestOpen':
      if (Number.isInteger(msg.i) && chests[msg.i]) markChestOpened(chests[msg.i]);
      break;
    case 'ph':
      // a piece's health, as the host has it (0: it broke)
      if (Number.isInteger(msg.i) && Number.isFinite(msg.hp)) setPieceHealth(pieceById(msg.i), msg.hp);
      break;
    case 'bo':
      receiveBuild(msg);
      break;
    case 'be': {
      const b = builds.get(msg.i);
      if (b && validMask(msg.m)) editBuild(b, msg.m);
      break;
    }
    case 'bx': {
      // the host said no to a build of ours (someone got that spot first): take it down, materials back
      const mine = [...builds.values()].find((b) => b.temp === msg.q);
      if (mine) destroyBuild(mine, false);
      player.mats = Math.min(MATS_MAX, player.mats + BUILD_COST);
      syncHud();
      break;
    }
    case 'end':
      finishMatch(msg.won, msg.cause ?? player.deathCause ?? '', msg.place);
      break;
    default: break;
  }
}

function clientLost() {
  if (net.role !== 'client') return;
  const inMatch = state === 'bus' || state === 'gliding' || state === 'ground' || state === 'spectate';
  if (inMatch) finishMatch(false, 'leader-left');
  failJoin(inMatch ? 'The squad leader left, so the match ended.' : 'Lost the connection to the squad.');
}

/* ---------- lobby UI ---------- */
function lobbyMembers() {
  if (net.role === 'client') {
    return (net.lobby || [{ name: squad.members[0].name, kind: 'friend', id: '' }]).map((m) => ({
      name: m.name, you: m.id === net.myId, bot: m.kind === 'bot', friend: m.kind === 'friend', host: m.kind === 'host',
    }));
  }
  return squad.members;
}

function updatePlayLabel() {
  const button = $('#play-button');
  const waiting = isParty() && net.role === 'client';
  button.disabled = waiting;
  button.classList.toggle('waiting', waiting);
  $('#play-label').textContent = waiting ? 'WAITING FOR LEADER' : 'PLAY';
  button.dataset.sub = waiting ? '' : mode === 'squad' ? `SQUAD ${squad.members.length}/${SQUAD_MAX}`
    : mode === 'versus' ? `VERSUS · ${squad.members.length} PLAYER${squad.members.length > 1 ? 'S' : ''}` : 'SOLO';
}

function renderLobby() {
  const list = $('#squad-slots');
  list.textContent = '';
  const members = lobbyMembers();
  const leader = net.role !== 'client';
  const versus = mode === 'versus';
  for (let i = 0; i < partyMax(); i++) {
    const member = members[i];
    if (versus && !member && i > members.length) break; // 8 seats: list the players plus one open seat
    const li = document.createElement('li');
    const index = document.createElement('span');
    index.className = 'slot-index';
    index.textContent = String(i + 1);
    li.append(index);
    if (!member) {
      li.className = 'squad-slot open';
      if (leader) {
        const add = document.createElement('button');
        add.type = 'button';
        add.className = 'add-mate';
        add.innerHTML = versus ? '<span>+</span> ADD AI OPPONENT' : '<span>+</span> ADD AI TEAMMATE';
        add.addEventListener('click', () => {
          const taken = new Set(squad.members.map((m) => m.name));
          const free = MATE_NAMES.filter((n) => !taken.has(n));
          squad.members.push({ name: free[Math.floor(Math.random() * free.length)] || `AI ${i + 1}`, bot: true });
          renderLobby();
          broadcastLobby();
        });
        li.append(add);
      } else {
        const open = document.createElement('small');
        open.className = 'open-hint';
        open.textContent = 'OPEN SLOT';
        li.append(open);
      }
      list.append(li);
      continue;
    }
    li.className = `squad-slot ${member.you ? 'you' : member.bot ? 'mate' : 'friend'}`;
    const avatar = document.createElement('span');
    avatar.className = 'avatar';
    avatar.style.setProperty('--c', squadColors[i]);
    avatar.textContent = (member.name || '?').slice(0, 2);
    const info = document.createElement('span');
    info.className = 'member';
    if (member.you) {
      const input = document.createElement('input');
      input.value = member.name;
      input.maxLength = 14;
      input.setAttribute('aria-label', 'Your player name');
      input.addEventListener('input', () => {
        const value = cleanName(input.value);
        if (value !== input.value) input.value = value;
        squad.members[0].name = value || 'PLAYER';
        avatar.textContent = squad.members[0].name.slice(0, 2);
        saveName(value);
        if (net.role === 'client' && net.hostConn && net.hostConn.open) net.hostConn.send({ t: 'name', name: squad.members[0].name });
        else broadcastLobby();
      });
      info.append(input);
    } else {
      const name = document.createElement('span');
      name.className = 'member-name';
      name.textContent = member.name;
      info.append(name);
    }
    const role = document.createElement('small');
    const isLeader = member.host || (leader && member.you);
    role.textContent = `${isLeader ? '★ LEADER' : member.bot ? (versus ? 'AI OPPONENT' : 'AI TEAMMATE') : 'FRIEND · ONLINE'}${member.you ? ' · YOU' : ''}`;
    info.append(role);
    const ready = document.createElement('span');
    ready.className = 'ready';
    ready.textContent = 'READY';
    li.append(avatar, info, ready);
    if (leader && !member.you) {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'remove';
      remove.textContent = '✕';
      remove.setAttribute('aria-label', `Remove ${member.name}`);
      remove.addEventListener('click', () => {
        if (member.friend) {
          const conn = net.conns.get(member.id);
          sendTo(member.id, { t: 'kick' });
          // off the list right away (so the new lobby isn't sent to them), closed once the kick has gone out
          net.conns.delete(member.id);
          setTimeout(() => { try { conn?.close(); } catch { /* already closed */ } }, 300);
        }
        squad.members = squad.members.filter((m) => m !== member);
        renderLobby();
        broadcastLobby();
      });
      li.append(remove);
    } else li.append(document.createElement('span'));
    list.append(li);
  }
  $('#squad-count').textContent = `${members.length} / ${partyMax()}`;
  $('#lobby-kind').textContent = versus ? 'VERSUS' : 'SQUAD';
  $('#solo-mode small').textContent = `YOU VS ${MATCH_PLAYERS - 1}`;
  $('#lobby-info').innerHTML = versus ? `<b>${partyMax()}</b> PLAYERS MAX <i></i> <b>SKIRMISH</b> ISLE` : `<b>${MATCH_PLAYERS}</b> PLAYERS <i></i> <b>12</b> LOCATIONS`;
  $('#menu-foot').textContent = versus ? 'EVERYONE FOR THEMSELVES · SKIRMISH ISLE' : 'BOTS FILL EMPTY SLOTS · VERDANT REACH';
  $('#squad-lobby').classList.toggle('versus', versus);
  $('#group-code').textContent = net.role === 'client' ? net.joinCode : squad.code;
  $('#copy-code').classList.toggle('hidden', net.role === 'client');
  $('.join-input').classList.toggle('hidden', net.role === 'client');
  $('#leave-squad').classList.toggle('hidden', net.role !== 'client');
  $('#join-label').textContent = net.role === 'client' ? (versus ? 'VERSUS LOBBY' : 'SQUAD') : versus ? 'JOIN A FRIEND\'S MATCH' : 'JOIN A FRIEND\'S SQUAD';
  $('#leave-squad').textContent = versus ? 'LEAVE LOBBY' : 'LEAVE SQUAD';
  updatePlayLabel();
}

function showModeCards() {
  for (const m of ['solo', 'squad', 'versus']) $(`#${m}-mode`).classList.toggle('selected', mode === m);
  $('#squad-lobby').classList.toggle('hidden', !isParty());
}

function setMode(next) {
  if (next === mode) return;
  if (net.role === 'client' && net.lobby && next !== 'solo') {
    joinStatus('The leader picks the mode. Leave the lobby to pick your own.', 'warn');
    return;
  }
  if (next === 'solo' && net.role === 'client') leaveNetwork();
  if (next === 'squad' && squad.members.length > SQUAD_MAX) {
    // a squad holds 4: drop AI players first; too many friends means staying in Versus
    while (squad.members.length > SQUAD_MAX && squad.members.some((m) => m.bot)) squad.members.splice(squad.members.findLastIndex((m) => m.bot), 1);
    if (squad.members.length > SQUAD_MAX) { joinStatus(`A squad holds ${SQUAD_MAX} players — you have ${squad.members.length} in the lobby.`, 'warn'); renderLobby(); return; }
  }
  mode = next;
  showModeCards();
  if (isParty() && !squad.code) squad.code = makeCode();
  if (isParty()) ensureHosting();
  renderLobby();
  if (net.role === 'host') broadcastLobby();
}
$('#solo-mode').addEventListener('click', () => setMode('solo'));
$('#squad-mode').addEventListener('click', () => setMode('squad'));
$('#versus-mode').addEventListener('click', () => setMode('versus'));
$('#copy-code').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(squad.code);
    joinStatus(`Code ${squad.code} copied — send it to your friends.`, 'ok');
  } catch {
    joinStatus(`Copy isn't available here — your code is ${squad.code}.`, 'warn');
  }
});
$('#join-code').addEventListener('input', (event) => {
  const input = event.target;
  const raw = input.value.toUpperCase();
  input.value = raw.length <= 2 ? raw.replace(/[^A-Z0-9]/g, '') : normalizeCode(raw);
});
$('#join-button').addEventListener('click', joinSquad);
$('#join-code').addEventListener('keydown', (event) => { if (event.key === 'Enter') joinSquad(); });
/** A steady timer: a worker's clock keeps going in a background tab, where the page's own timers get slowed to once a minute. */
function steadyInterval(fn, ms) {
  let timer = null;
  const fallback = () => { if (!timer) timer = setInterval(fn, ms); };
  try {
    const url = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${ms});`], { type: 'text/javascript' }));
    const worker = new Worker(url);
    let ticking = false;
    worker.onmessage = () => { ticking = true; if (!timer) fn(); };
    // a page that doesn't allow workers (some embedded previews) fails quietly: use a normal timer then
    worker.onerror = () => { worker.terminate(); fallback(); };
    setTimeout(() => { if (!ticking) { worker.terminate(); fallback(); } }, ms * 3);
  } catch { fallback(); }
}
// heartbeat: notice quickly when someone closes the page or loses their connection (a friend who only
// switched to another tab keeps answering)
steadyInterval(() => {
  net.beats++;
  const now = performance.now();
  if (net.role === 'host') {
    for (const [id, conn] of net.conns) {
      if (conn.open) conn.send({ t: 'ping' });
      if (now - (net.heard.get(id) ?? now) > 12000) { try { conn.close(); } catch { /* ignore */ } hostDrop(id); }
    }
  } else if (net.role === 'client' && net.lobby) {
    if (net.hostConn && net.hostConn.open) net.hostConn.send({ t: 'ping' });
    if (now - net.lastHeard > 10000) clientLost();
  }
}, 1000);
window.addEventListener('pagehide', () => leaveNetwork());
$('#leave-squad').addEventListener('click', () => {
  leaveNetwork();
  joinStatus('You left the squad.');
  renderLobby();
  ensureHosting();
});
renderLobby();

/* =====================================================================
   In-match networking
   ===================================================================== */
const STATE_CODES = { bus: 0, gliding: 1, ground: 2, spectate: 3, result: 4, menu: 5 };
const BOT_STATUS = ['bus', 'gliding', 'alive', 'dead'];
const FRIEND_OUTFITS = [
  DEFAULT_SKINS[0], DEFAULT_SKINS[6], DEFAULT_SKINS[2], DEFAULT_SKINS[10],
];
const avatarPool = [];

function selfState() {
  const flags = (player.aiming ? 1 : 0) | (player.sprinting ? 2 : 0) | (player.crouching ? 4 : 0) | (!player.grounded ? 8 : 0)
    | (player.reloading ? 16 : 0) | (matchTime - player.swingStart < 0.5 ? 32 : 0) | (player.using ? 64 : 0);
  return [net.myId, r2(player.pos.x), r2(player.pos.y), r2(player.pos.z), r2(player.yaw), r2(player.pitch),
    STATE_CODES[state] ?? 5, flags, WEAPON_NAMES.indexOf(player.weapon), Math.round(player.health), Math.round(player.shield), player.alive ? 1 : 0];
}

function makeRemote(id, name, color) {
  let avatar = avatarPool.find((a) => !a.inUse);
  if (!avatar) {
    const mesh = makeCharacter(FRIEND_OUTFITS[avatarPool.length % FRIEND_OUTFITS.length], WEAPON_NAMES, 0);
    scene.add(mesh);
    const glider = makeGlider(['#4f9cc4', '#5fb8a8', '#d08a4a', '#9a7ad0'][avatarPool.length % 4]);
    scene.add(glider);
    avatar = { mesh, glider, inUse: false };
    avatarPool.push(avatar);
  }
  avatar.inUse = true;
  setCharacterVisible(avatar.mesh, false);
  avatar.glider.visible = false;
  const rec = {
    id, name, color, avatar, remoteId: id, team: 0,
    pos: new THREE.Vector3(), view: new THREE.Vector3(), yaw: 0, pitch: 0, s: 0, flags: 0, weapon: 'SIDEARM',
    health: 100, shield: 0, alive: true, left: false, status: 'away', crouching: false, seen: false,
  };
  avatar.mesh.userData.hitBoxes.forEach((box) => { box.userData.rec = rec; box.userData.bot = null; });
  net.remote.set(id, rec);
  return rec;
}

function clearRemotes() {
  for (const rec of net.remote.values()) {
    rec.avatar.inUse = false;
    setCharacterVisible(rec.avatar.mesh, false);
    rec.avatar.glider.visible = false;
  }
  net.remote.clear();
}

function applyPlayerState(rec, s) {
  // ignore malformed updates (a broken or tampered message must not put NaN into the physics)
  if (!Array.isArray(s) || s.length < 12) return;
  for (let i = 1; i <= 10; i++) if (typeof s[i] !== 'number' || !Number.isFinite(s[i])) return;
  if (Math.abs(s[1]) > 5000 || Math.abs(s[3]) > 5000 || Math.abs(s[2]) > 2000) return;
  rec.pos.set(s[1], s[2], s[3]);
  if (!rec.seen) { rec.view.copy(rec.pos); rec.seen = true; resetRig(rec.avatar.mesh, s[1], s[3], s[4] + Math.PI); }
  rec.yaw = s[4];
  rec.pitch = s[5];
  rec.s = s[6];
  rec.flags = s[7];
  rec.weapon = WEAPON_NAMES[s[8]] || 'SIDEARM';
  rec.health = s[9];
  rec.shield = s[10];
  if (!rec.left) rec.alive = !!s[11];
  rec.crouching = !!(rec.flags & 4);
  rec.status = rec.alive && rec.s === STATE_CODES.ground ? 'alive' : 'away';
}

function remoteShot(rec, point) {
  const avatar = rec.avatar.mesh;
  fireFx(avatar);
  muzzleWorld(avatar, rec.weapon, tmpA);
  tmpB.set(point[0], point[1], point[2]);
  spawnTracer(tmpA, tmpB);
  const distance = Math.hypot(rec.pos.x - player.pos.x, rec.pos.z - player.pos.z);
  playGunshot(rec.weapon, Math.max(0, 0.22 * (1 - distance / 120)), distance);
}

/** Host: a friend's update (their character + shots they fired). */
function receivePlayerState(s, fx, id) {
  const rec = net.remote.get(id);
  if (!rec || !Array.isArray(s)) return;
  applyPlayerState(rec, s);
  if (Array.isArray(fx)) {
    for (const shot of fx.slice(0, 12)) {
      if (!Array.isArray(shot) || shot.length < 3 || !Number.isFinite(shot[0]) || !Number.isFinite(shot[1]) || !Number.isFinite(shot[2])) continue;
      remoteShot(rec, shot);
      net.fx.push(['p', id, shot[0], shot[1], shot[2]]);
      botNoise(rec.pos.x, rec.pos.z, 0, 125);
    }
  }
}

/** Client: the host's snapshot of bots, storm, bus and everybody's characters. */
function applySnapshot(msg) {
  if (!net.online) return;
  busTime = msg.bt;
  const st = msg.st;
  storm.index = st[0];
  storm.stage = ['wait', 'shrink', 'final'][st[1]];
  storm.remaining = st[2];
  storm.radius = st[3];
  storm.center.set(st[4], st[5]);
  storm.nextCenter.set(st[6], st[7]);
  storm.nextRadius = st[8];
  storm.damage = st[9];
  storm.stageTime = st[10];
  msg.b.forEach((e, i) => {
    const bot = bots[i];
    if (!bot) return;
    const status = BOT_STATUS[e[0]];
    if (status !== bot.status) {
      if (status === 'dead') {
        setCharacterVisible(bot.mesh, false);
        bot.glider.visible = false;
        if (bot.status === 'alive') { for (const name of CONSUMABLES) bot.heals[name] = 0; dropBotLoot(bot); }
      }
      if (status === 'gliding' || (status === 'alive' && bot.status === 'bus')) {
        bot.pos.set(e[1], e[2], e[3]);
        resetRig(bot.mesh, e[1], e[3], e[4]);
      }
      bot.status = status;
    }
    bot.netTarget = bot.netTarget || new THREE.Vector3();
    bot.netTarget.set(e[1], e[2], e[3]);
    bot.facing = e[4];
    bot.netFlags = e[5];
    bot.health = e[6];
    bot.shield = e[7];
    if (WEAPON_NAMES[e[8]]) bot.weapon = bot.held = WEAPON_NAMES[e[8]];
  });
  for (const s of msg.p) {
    if (s[0] === net.myId) continue;
    const rec = net.remote.get(s[0]);
    if (rec) applyPlayerState(rec, s);
  }
  for (const f of msg.fx) {
    if (f[0] === 'b') {
      const bot = bots[f[1]];
      if (!bot || bot.status === 'dead') continue;
      fireFx(bot.mesh);
      muzzleWorld(bot.mesh, bot.weapon, tmpA);
      tmpB.set(f[2], f[3], f[4]);
      spawnTracer(tmpA, tmpB, '#ffcf8a');
      const distance = Math.hypot(player.pos.x - bot.pos.x, player.pos.z - bot.pos.z);
      playGunshot(bot.weapon, Math.max(0, 0.2 * (1 - distance / 110)), distance);
    } else if (f[1] !== net.myId) {
      const rec = net.remote.get(f[1]);
      if (rec) remoteShot(rec, [f[2], f[3], f[4]]);
    }
  }
}

/** Every frame, on both sides: move and animate the other humans' characters. */
function updateRemoteAvatars(dt) {
  for (const rec of net.remote.values()) {
    const { mesh, glider } = rec.avatar;
    const visible = rec.seen && rec.alive && (rec.s === STATE_CODES.gliding || rec.s === STATE_CODES.ground);
    if (mesh.visible !== visible) setCharacterVisible(mesh, visible);
    glider.visible = visible && rec.s === STATE_CODES.gliding;
    if (!visible) continue;
    if (rec.view.distanceToSquared(rec.pos) > 400) rec.view.copy(rec.pos);
    else rec.view.lerp(rec.pos, 1 - Math.exp(-14 * dt));
    mesh.position.copy(rec.view);
    setCharacterShadow(mesh, mesh.position.distanceToSquared(camera.position) < 70 * 70);
    animateCharacter(mesh, dt, {
      facing: rec.yaw + Math.PI, pitch: rec.s === STATE_CODES.gliding ? clamp(rec.pitch, -0.5, 0.5) : rec.pitch,
      aim: !!(rec.flags & 1), sprint: !!(rec.flags & 2), crouch: !!(rec.flags & 4), airborne: !!(rec.flags & 8),
      gliding: rec.s === STATE_CODES.gliding, firing: mesh.userData.anim.recoil > 0.3, weapon: rec.weapon,
      reload: rec.flags & 16 ? 0.5 : -1, swing: rec.flags & 32 ? (matchTime * 2) % 1 : -1, use: rec.flags & 64 ? (matchTime * 0.4) % 1 : -1,
    });
    placeBlob(mesh, rec.view.x, rec.view.z, rec.view.y);
    if (glider.visible) {
      glider.position.set(rec.view.x, rec.view.y + GLIDER_Y, rec.view.z);
      glider.rotation.y = rec.yaw;
    }
  }
}

/** Client: bots are puppets driven by the host's snapshots. */
function updateBotPuppets(dt) {
  botFrame++;
  for (const bot of bots) {
    if (bot.status === 'dead' || bot.status === 'bus' || !bot.netTarget) {
      if (bot.mesh.visible && bot.status !== 'alive' && bot.status !== 'gliding') setCharacterVisible(bot.mesh, false);
      continue;
    }
    if (bot.pos.distanceToSquared(bot.netTarget) > 900) bot.pos.copy(bot.netTarget);
    else bot.pos.lerp(bot.netTarget, 1 - Math.exp(-12 * dt));
    const mesh = bot.mesh;
    mesh.position.copy(bot.pos);
    const d2 = mesh.position.distanceToSquared(camera.position);
    const near = d2 < 250 * 250;
    if (mesh.visible !== near) setCharacterVisible(mesh, near);
    setCharacterShadow(mesh, d2 < 70 * 70);
    bot.glider.visible = bot.status === 'gliding';
    if (bot.glider.visible) {
      bot.glider.position.set(bot.pos.x, bot.pos.y + GLIDER_Y, bot.pos.z);
      bot.glider.rotation.y = bot.facing + Math.PI;
    }
    // same level of detail as on the host: far characters animate every third frame
    bot.animDt = (bot.animDt || 0) + dt;
    if (near && (d2 < 90 * 90 || (botFrame + bot.id) % 3 === 0)) {
      const adt = Math.min(bot.animDt, 0.12);
      bot.animDt = 0;
      animateCharacter(mesh, adt, {
        facing: bot.facing, pitch: 0, aim: !!(bot.netFlags & 1), sprint: !!(bot.netFlags & 2), gliding: bot.status === 'gliding',
        airborne: !!(bot.netFlags & 4), firing: mesh.userData.anim.recoil > 0.3, weapon: bot.held || bot.weapon,
        reload: bot.netFlags & 16 ? (matchTime * 0.7) % 1 : -1, use: bot.netFlags & 8 ? (matchTime * 0.4) % 1 : -1,
        swing: bot.netFlags & 32 ? (matchTime * 2) % 1 : -1,
      });
      placeBlob(mesh, bot.pos.x, bot.pos.z, bot.pos.y);
    }
  }
}

/** Shots to show this snapshot; if more piled up (a big fight), the oldest are dropped instead of lagging behind. */
function takeEffects() {
  const fx = net.fx.splice(0, 60);
  net.fx.length = 0;
  return fx;
}
function hostSnapshot() {
  const stage = { wait: 0, shrink: 1, final: 2 }[storm.stage];
  return {
    t: 's',
    bt: r2(busTime),
    st: [storm.index, stage, r2(storm.remaining), r2(storm.radius), r2(storm.center.x), r2(storm.center.y),
      r2(storm.nextCenter.x), r2(storm.nextCenter.y), r2(storm.nextRadius), storm.damage, r2(storm.stageTime)],
    b: bots.map((bot) => [BOT_STATUS.indexOf(bot.status), r2(bot.pos.x), r2(bot.pos.y), r2(bot.pos.z), r2(bot.facing),
      (bot.aiming ? 1 : 0) | (bot.sprinting ? 2 : 0) | (bot.airborne ? 4 : 0) | (bot.using ? 8 : 0) | (bot.reloadUntil ? 16 : 0) | (matchTime - (bot.swingStart ?? -9) < 0.5 ? 32 : 0),
      Math.max(0, Math.round(bot.health)), Math.round(bot.shield || 0), WEAPON_NAMES.indexOf(bot.held)]),
    p: [selfState(), ...[...net.remote.values()].map((rec) => [rec.id, r2(rec.pos.x), r2(rec.pos.y), r2(rec.pos.z), r2(rec.yaw), r2(rec.pitch),
      rec.s, rec.flags, WEAPON_NAMES.indexOf(rec.weapon), rec.health, rec.shield, rec.alive ? 1 : 0])],
    fx: takeEffects(),
  };
}

const matesAlive = () => (matchMode === 'squad' ? bots.filter((bot) => bot.mate && bot.status !== 'dead').length : 0);
const humansAlive = () => (player.alive ? 1 : 0) + [...net.remote.values()].filter((rec) => rec.alive && !rec.left).length;

/** Host, versus: note everyone's placing as they fall; the match ends when one player (human or AI) is left. */
function versusCheck() {
  const left = countAlive();
  if (!player.alive && player.place == null) player.place = left + 1;
  for (const rec of net.remote.values()) if ((!rec.alive || rec.left) && rec.place == null) rec.place = left + 1;
  if (left > 1 && humansAlive() > 0) return;
  for (const rec of net.remote.values()) {
    if (rec.left) continue;
    sendTo(rec.id, { t: 'end', won: rec.alive && left <= 1, place: rec.alive ? 1 : rec.place ?? 2 });
  }
  finishMatch(player.alive && left <= 1, player.deathCause, player.alive ? 1 : player.place ?? 2);
}

function hostEnd(won, cause = '') {
  const rivals = new Set(bots.filter((bot) => bot.status !== 'dead' && !bot.mate).map((bot) => bot.team));
  const place = won ? 1 : rivals.size + 1;
  broadcast({ t: 'end', won, place, cause });
  finishMatch(won, cause, place);
}

/** Per frame networking: host streams snapshots, client streams its character. */
function updateNetwork(dt) {
  if (!net.online) return;
  updateRemoteAvatars(dt);
  net.sendClock -= dt;
  if (net.role === 'host') {
    if (net.sendClock <= 0 && net.conns.size) {
      net.sendClock = 1 / 12;
      const snapshot = hostSnapshot();
      // only to the friends still in the match (one who went back to the lobby doesn't need it)
      for (const [id, conn] of net.conns) if (conn.open && !net.remote.get(id)?.left) conn.send(snapshot);
    }
    if (state === 'bus' || state === 'gliding' || state === 'ground' || state === 'spectate') {
      if (matchMode === 'versus') versusCheck();
      else if (humansAlive() === 0 && matesAlive() === 0) hostEnd(false, player.deathCause);
      else if (bots.every((bot) => bot.status === 'dead' || bot.mate)) hostEnd(true);
    }
  } else if (net.sendClock <= 0 && net.hostConn && net.hostConn.open) {
    net.sendClock = 1 / 15;
    net.hostConn.send({ t: 'p', s: selfState(), fx: net.fx.splice(0, 12) });
  }
}

/** Your shot, as seen by the others (host relays it). */
function shareShot(point) {
  if (!net.online) return;
  if (net.role === 'host') net.fx.push(['p', net.myId, r2(point.x), r2(point.y), r2(point.z)]);
  else net.fx.push([r2(point.x), r2(point.y), r2(point.z)]);
}

/** Versus: damage you dealt to another human. Their own game applies it (the host relays guests' hits). */
function hitHuman(rec, amount) {
  const d = Math.round(amount * 10) / 10;
  if (net.role === 'host') sendTo(rec.id, { t: 'dmg', a: d, src: 'player', by: net.myId });
  else if (net.hostConn && net.hostConn.open) net.hostConn.send({ t: 'pvp', to: rec.id, d });
  // predicted locally so the damage number and the shield colour feel right; the snapshot corrects it
  const absorbed = Math.min(rec.shield || 0, d);
  rec.shield -= absorbed;
  rec.health = Math.max(0, rec.health - (d - absorbed));
  return false; // the elimination is confirmed by the host
}

const humanName = (id) => (id === net.myId ? squad.members[0].name : net.remote.get(id)?.name || 'PLAYER');
/** Host: a human was eliminated by another human. Credit the killer and tell everyone. */
function creditElimination(killerId, victimId) {
  if (!net.online || net.role !== 'host' || !killerId || killerId === victimId) return;
  if (killerId === net.myId) {
    player.eliminations++;
    showToast('ELIMINATION CONFIRMED');
    syncHud();
  } else sendTo(killerId, { t: 'elim' });
  const text = `${humanName(killerId)} ELIMINATED ${humanName(victimId)}`;
  broadcast({ t: 'feed', text });
  if (killerId !== net.myId && victimId !== net.myId) showToast(text);
}

/** Damage you dealt to a bot: applied directly, or sent to the host when you're a guest. */
function hitBot(bot, amount) {
  if (isClient()) {
    if (net.hostConn && net.hostConn.open) { net.hostConn.send({ t: 'hit', b: bot.id - 1, d: Math.round(amount * 10) / 10 }); net.hitsSent++; }
    return false;
  }
  return damageBot(bot, amount, true, player.pos);
}

const spectateBot = { view: null, yaw: 0, name: '' };
function spectateTarget() {
  for (const rec of net.remote.values()) if (rec.alive && !rec.left && rec.seen && (rec.s === STATE_CODES.gliding || rec.s === STATE_CODES.ground)) return rec;
  // no friend left: watch your AI teammates
  for (const bot of bots) {
    if (!bot.mate || (bot.status !== 'alive' && bot.status !== 'gliding')) continue;
    spectateBot.view = bot.mesh.position;
    spectateBot.yaw = bot.facing + Math.PI;
    spectateBot.name = bot.name;
    return spectateBot;
  }
  return null;
}

function enterSpectate() {
  setInventoryOpen(false);
  state = 'spectate';
  setCharacterVisible(playerMesh, false);
  playerGlider.visible = false;
  fireHeld = false;
  aimHeld = false;
  const target = spectateTarget();
  if (matchMode === 'versus') updatePhase('ELIMINATED', target ? `Spectating ${target.name}` : 'Waiting for the match to end');
  else updatePhase('ELIMINATED', target ? `Spectating ${target.name} — your squad fights on` : 'Your squad fights on');
  ui['interact-prompt'].classList.add('hidden');
  showToast('YOU WERE ELIMINATED · SPECTATING');
}

renderer.domElement.addEventListener('click', () => { if (!locked) tryLock(); });
document.addEventListener('pointerlockchange', () => {
  const was = locked;
  locked = document.pointerLockElement === renderer.domElement;
  // Esc while the mouse is captured: the browser takes that key to release the mouse, so open the game menu here
  if (was && !locked && inMatch() && !pauseOpen && !mapOpen && !invOpen) setPauseOpen(true);
});
document.addEventListener('pointerlockerror', () => {
  lockFailed = true;
  if (state !== 'menu') showToast('MOUSE CAPTURE BLOCKED · DRAG TO LOOK, OR USE ARROW KEYS');
});
const lookSensitivity = () => settings.sens * (state === 'ground' && player.aiming ? settings.aimSens : 1);
document.addEventListener('mousemove', (event) => {
  if (state === 'menu' || mapOpen || invOpen || pauseOpen) return;
  // Pointer lock when available; otherwise hold a mouse button and drag.
  if (!locked && !dragging) return;
  const sensitivity = lookSensitivity();
  player.yaw -= event.movementX * 0.0025 * sensitivity;
  player.pitch = clamp(player.pitch - event.movementY * 0.0018 * sensitivity * (settings.invert ? -1 : 1), pitchMin(), pitchMax());
});
renderer.domElement.addEventListener('contextmenu', (event) => event.preventDefault());
renderer.domElement.addEventListener('wheel', (event) => {
  if (state !== 'ground' && state !== 'gliding') return;
  if (mapOpen || Math.abs(event.deltaY) < 4) return;
  if (edit.b) closeEdit();
  if (player.build) { // in build mode the wheel goes through the pieces
    const at = BUILD_KINDS.indexOf(player.build);
    setBuildMode(BUILD_KINDS[(at + (event.deltaY > 0 ? 1 : 2)) % 3]);
    return;
  }
  cycleSlot(event.deltaY > 0 ? 1 : -1);
}, { passive: true });
for (const el of document.querySelectorAll('#hotbar .slot')) {
  el.addEventListener('pointerdown', (event) => { event.preventDefault(); event.stopPropagation(); selectSlot(Number(el.dataset.slot)); });
}
// Ctrl+W closes a browser tab and can't be blocked by a page: ask before leaving a running match.
window.addEventListener('beforeunload', (event) => {
  if (state === 'bus' || state === 'gliding' || state === 'ground' || state === 'spectate') { event.preventDefault(); event.returnValue = ''; }
});
/* ---- game menu (Esc): Resume / Options / Exit game. The match does NOT pause: it is online, and the storm keeps moving. ---- */
let pauseOpen = false, pauseOpenedAt = 0, exitArmed = 0;
const inMatch = () => state === 'bus' || state === 'gliding' || state === 'ground' || state === 'spectate';
function showPausePage(page) {
  $('#pause-main').classList.toggle('hidden', page !== 'main');
  $('#pause-opts').classList.toggle('hidden', page !== 'options');
  $('#pause-title').textContent = page === 'options' ? 'OPTIONS' : 'GAME MENU';
  disarmExit();
  if (page === 'options') syncOptions();
}
function setPauseOpen(open) {
  if (open && !inMatch()) return;
  if (open === pauseOpen) return;
  pauseOpen = open;
  $('#pause-menu').classList.toggle('hidden', !open);
  if (open) {
    pauseOpenedAt = performance.now();
    if (invOpen) setInventoryOpen(false);
    if (mapOpen) setMapOpen(false, false);
    keys.clear();
    fireHeld = false;
    aimHeld = false;
    dragging = false;
    const kind = matchMode === 'versus' ? 'VERSUS' : matchMode === 'squad' || net.remote.size ? 'SQUADS' : 'SOLO';
    $('#pause-eyebrow').textContent = `${matchIsland.name} · ${kind}`;
    showPausePage('main');
    document.exitPointerLock?.();
  } else tryLock();
}
/** Hide the menu without grabbing the mouse again (match over, back to the lobby). */
function closePause() {
  pauseOpen = false;
  $('#pause-menu').classList.add('hidden');
  disarmExit();
}
function disarmExit() {
  exitArmed = 0;
  $('#pause-exit').textContent = 'EXIT GAME';
  $('#pause-exit').classList.remove('armed');
  $('#pause-exit-note').classList.add('hidden');
}
$('#pause-resume').addEventListener('click', () => setPauseOpen(false));
$('#pause-options').addEventListener('click', () => showPausePage('options'));
$('#opts-back').addEventListener('click', () => showPausePage('main'));
$('#pause-exit').addEventListener('click', () => {
  // ask once: leaving can't be undone (and as the host it ends the match for your friends)
  if (performance.now() - exitArmed < 6000) { toMenu(); return; }
  exitArmed = performance.now();
  $('#pause-exit').textContent = 'CLICK AGAIN TO EXIT';
  $('#pause-exit').classList.add('armed');
  const note = $('#pause-exit-note');
  note.textContent = net.online && net.role === 'host' ? 'You are the leader: leaving ends the match for everyone.'
    : 'You will leave the match and go back to the lobby.';
  note.classList.remove('hidden');
});
$('#pause-button').addEventListener('click', () => setPauseOpen(!pauseOpen));
$('#pause-menu').addEventListener('pointerdown', (event) => { if (event.target.id === 'pause-menu') setPauseOpen(false); });

// options
const optionInputs = [['sens', 'opt-sens', (v) => `${v.toFixed(2)}×`], ['aimSens', 'opt-aim', (v) => `${v.toFixed(2)}×`], ['fov', 'opt-fov', (v) => `${Math.round(v)}°`], ['volume', 'opt-vol', (v) => `${Math.round(v * 100)}%`]];
function syncOptions() {
  for (const [key, id, fmt] of optionInputs) {
    const input = document.getElementById(id);
    input.value = settings[key];
    document.getElementById(`${id}-v`).textContent = fmt(Number(settings[key]));
    input.style.setProperty('--fill', `${((settings[key] - input.min) / (input.max - input.min)) * 100}%`);
  }
  const flag = (id, on) => { const b = document.getElementById(id); b.textContent = on ? 'ON' : 'OFF'; b.classList.toggle('on', on); };
  flag('opt-invert', settings.invert);
  flag('opt-hints', settings.hints);
  const gfx = document.getElementById('opt-gfx');
  gfx.textContent = { high: 'HIGH', balanced: 'BALANCED', fast: 'FAST' }[settings.graphics] || 'HIGH';
  gfx.classList.toggle('on', settings.graphics === 'high');
  flag('fullscreen-button', !!document.fullscreenElement);
}
for (const [key, id] of optionInputs) {
  document.getElementById(id).addEventListener('input', (event) => {
    settings[key] = Number(event.target.value);
    if (key === 'volume' && masterGain) masterGain.gain.value = settings.volume;
    syncOptions();
    saveSettings();
  });
}
$('#opt-invert').addEventListener('click', () => { settings.invert = !settings.invert; syncOptions(); saveSettings(); });
$('#opt-hints').addEventListener('click', () => { settings.hints = !settings.hints; syncOptions(); saveSettings(); });
$('#opt-gfx').addEventListener('click', () => {
  const order = ['high', 'balanced', 'fast'];
  settings.graphics = order[(order.indexOf(settings.graphics) + 1) % order.length];
  applyGraphics();
  syncOptions();
  saveSettings();
});
$('#opts-reset').addEventListener('click', () => {
  Object.assign(settings, DEFAULT_SETTINGS);
  if (masterGain) masterGain.gain.value = settings.volume;
  applyGraphics();
  syncOptions();
  saveSettings();
});
syncOptions();

/* ---- controls list: hidden during a match, T (or the button) shows / hides it ---- */
let hintsOpen = false;
function setHintsOpen(open) {
  hintsOpen = open;
  $('#control-hint').classList.toggle('hidden', !open);
  $('#controls-toggle').classList.toggle('on', open);
}
$('#controls-toggle').addEventListener('click', () => setHintsOpen(!hintsOpen));

// Full screen + Keyboard Lock (Chrome, Edge, Opera): every key goes to the game, Ctrl+W and Ctrl+T included.
// Hold Esc to leave full screen.
async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) { await document.exitFullscreen(); return; }
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    if (navigator.keyboard && navigator.keyboard.lock) await navigator.keyboard.lock();
    showToast(navigator.keyboard && navigator.keyboard.lock ? 'FULL SCREEN · BROWSER SHORTCUTS OFF · HOLD ESC TO EXIT' : 'FULL SCREEN · ESC TO EXIT');
  } catch { showToast('FULL SCREEN NOT AVAILABLE HERE'); }
  tryLock();
}
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement && navigator.keyboard && navigator.keyboard.unlock) navigator.keyboard.unlock();
  syncOptions();
});
document.getElementById('fullscreen-button').addEventListener('click', toggleFullscreen);
renderer.domElement.addEventListener('mousedown', (event) => {
  initAudio();
  dragging = true;
  if (event.button === 0) { fireHeld = true; if (state === 'ground') tryShoot(); }
  if (event.button === 2) aimHeld = true;
});
document.addEventListener('mouseup', (event) => {
  dragging = false;
  if (event.button === 0) fireHeld = false;
  if (event.button === 2) aimHeld = false;
});
const BUILD_KEYS = { KeyQ: 'wall', KeyZ: 'floor', KeyX: 'ramp' };
const MODIFIER_KEYS = ['ControlLeft', 'ControlRight', 'MetaLeft', 'MetaRight', 'AltLeft', 'AltRight', 'ShiftLeft', 'ShiftRight'];
document.addEventListener('keydown', (event) => {
  if (event.target && event.target.type === 'range' && event.code !== 'Escape') return; // option sliders
  if (event.target && (event.target.tagName === 'INPUT' && event.target.type !== 'range' || event.target.tagName === 'TEXTAREA')) return;
  // in a match, Ctrl/Alt + a key is a slip of the fingers (crouch + WASD), not a browser shortcut:
  // swallow Ctrl+S (save), Ctrl+D (bookmark), Ctrl+F, Alt+D… (Ctrl+W/T/N can only be blocked in full screen)
  if (state !== 'menu' && state !== 'result' && (event.ctrlKey || event.metaKey || event.altKey) && !MODIFIER_KEYS.includes(event.code)) event.preventDefault();
  if (state !== 'menu' && state !== 'result' && ['F1', 'F3', 'F6', 'F7'].includes(event.code)) event.preventDefault();
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)) event.preventDefault();
  if (event.code === 'Tab') {
    // Tab opens the inventory (instead of moving the browser focus)
    event.preventDefault();
    if (!event.repeat && !pauseOpen && (state === 'ground' || state === 'gliding')) setInventoryOpen(!invOpen);
    return;
  }
  if (event.code === 'Escape') {
    event.preventDefault();
    if (event.repeat) return;
    if (edit.b) closeEdit(); // (leaves the build as it was)
    else if (invOpen) setInventoryOpen(false);
    else if (mapOpen) setMapOpen(false, false);
    else if (pauseOpen) {
      if (performance.now() - pauseOpenedAt < 300) return; // the same Esc that released the mouse
      if (!$('#pause-opts').classList.contains('hidden')) showPausePage('main');
      else setPauseOpen(false);
    } else if (inMatch()) setPauseOpen(true);
    return;
  }
  if (pauseOpen) return; // the match keeps running, but your character takes no input while the menu is open
  if (event.code === 'KeyT' && !event.repeat && inMatch()) { setHintsOpen(!hintsOpen); return; }
  keys.add(event.code);
  if (event.repeat) return;
  if (event.code === 'Space' && state === 'bus') beginDrop(false);
  if (event.code === 'Space' && state === 'ground') jump();
  if (event.code === 'KeyE' && !invOpen) interact();
  if (event.code === 'KeyR') startReload();
  if (event.code === 'KeyG' && !mapOpen && !invOpen) { if (edit.b) confirmEdit(); else startEdit(); } // edit (like Fortnite)
  if (edit.b && (event.code === 'KeyF' || BUILD_KEYS[event.code] || /^Digit[1-5]$/.test(event.code))) closeEdit(); // another tool: edit dropped
  if (event.code === 'KeyF' && !mapOpen) selectSlot(-1);
  if (!mapOpen && !invOpen && BUILD_KEYS[event.code]) setBuildMode(BUILD_KEYS[event.code]);
  if (/^Digit[1-5]$/.test(event.code) && !mapOpen) selectSlot(Number(event.code.slice(5)) - 1);
  if (event.code === 'ControlLeft' || event.code === 'ControlRight' || event.code === 'KeyC') toggleCrouch();
  if (event.code === 'KeyM') setMapOpen(!mapOpen);
});
document.addEventListener('keyup', (event) => keys.delete(event.code));
window.addEventListener('blur', () => { keys.clear(); fireHeld = false; aimHeld = false; dragging = false; });

ui['touch-controls'].querySelectorAll('[data-key]').forEach((button) => {
  const code = `Key${button.dataset.key.toUpperCase()}`;
  button.addEventListener('pointerdown', (event) => { event.preventDefault(); keys.add(code); button.setPointerCapture(event.pointerId); });
  const release = () => keys.delete(code);
  button.addEventListener('pointerup', release);
  button.addEventListener('pointercancel', release);
  button.addEventListener('lostpointercapture', release);
});
$('#touch-fire').addEventListener('pointerdown', (event) => { event.preventDefault(); initAudio(); fireHeld = true; tryShoot(); });
for (const type of ['pointerup', 'pointercancel', 'pointerleave']) $('#touch-fire').addEventListener(type, () => { fireHeld = false; });
$('#touch-jump').addEventListener('pointerdown', (event) => {
  event.preventDefault();
  if (state === 'bus') beginDrop(false);
  else jump();
});
$('#touch-interact').addEventListener('pointerdown', (event) => { event.preventDefault(); interact(); });
$('#touch-reload').addEventListener('pointerdown', (event) => { event.preventDefault(); startReload(); });
// edit: aim at a build, EDIT, tap tiles with FIRE, OK
$('#touch-edit').addEventListener('pointerdown', (event) => {
  event.preventDefault();
  initAudio();
  if (edit.b) confirmEdit(); else startEdit();
});
// build: the button goes wall → floor → ramp → back to your weapon; FIRE places the piece
$('#touch-build').addEventListener('pointerdown', (event) => {
  event.preventDefault();
  initAudio();
  const at = BUILD_KINDS.indexOf(player.build);
  if (at === BUILD_KINDS.length - 1) selectSlot(player.active, true);
  else setBuildMode(BUILD_KINDS[at + 1]);
});
for (const el of ui['build-bar'].children) {
  el.addEventListener('pointerdown', (event) => { event.preventDefault(); event.stopPropagation(); initAudio(); setBuildMode(el.dataset.build); });
}
$('#touch-crouch').addEventListener('pointerdown', (event) => {
  event.preventDefault();
  toggleCrouch();
  $('#touch-crouch').classList.toggle('active', player.crouching);
});
$('#touch-aim').addEventListener('pointerdown', (event) => {
  event.preventDefault();
  aimHeld = !aimHeld;
  $('#touch-aim').classList.toggle('active', aimHeld);
});
ui['map-close'].addEventListener('click', () => setMapOpen(false));
ui['map-clear'].addEventListener('click', clearMarkers);
ui['map-canvas'].parentElement.addEventListener('click', () => { if (!mapOpen) setMapOpen(true); });
const mapPoint = (event) => {
  const rect = ui['map-full'].getBoundingClientRect();
  const scale = FULL_MAP / 2 / fullView();
  const x = matchIsland.x + ((event.clientX - rect.left) / rect.width * FULL_MAP - FULL_MAP / 2) / scale;
  const z = matchIsland.z + ((event.clientY - rect.top) / rect.height * FULL_MAP - FULL_MAP / 2) / scale;
  return { x, z, scale, rect };
};
ui['map-full'].addEventListener('click', (event) => {
  const { x, z, scale, rect } = mapPoint(event);
  const grab = 16 / (rect.width / FULL_MAP) / scale;
  const hit = markers.findIndex((marker) => Math.hypot(marker.x - x, marker.z - z) < grab);
  if (hit >= 0) removeMarker(hit);
  else if (landEdge(x, z) <= 1.05) addMarker(x, z);
});
ui['map-full'].addEventListener('contextmenu', (event) => {
  event.preventDefault();
  const { x, z, scale, rect } = mapPoint(event);
  const grab = 22 / (rect.width / FULL_MAP) / scale;
  const hit = markers.findIndex((marker) => Math.hypot(marker.x - x, marker.z - z) < grab);
  if (hit >= 0) removeMarker(hit);
});
let touchX = null, touchY = null;
renderer.domElement.addEventListener('touchstart', (event) => {
  if (state === 'menu' || event.touches.length !== 1) return;
  touchX = event.touches[0].clientX;
  touchY = event.touches[0].clientY;
}, { passive: true });
renderer.domElement.addEventListener('touchmove', (event) => {
  if (touchX === null || event.touches.length !== 1 || state === 'menu') return;
  const touch = event.touches[0];
  const sensitivity = lookSensitivity();
  player.yaw -= (touch.clientX - touchX) * 0.004 * sensitivity;
  player.pitch = clamp(player.pitch - (touch.clientY - touchY) * 0.003 * sensitivity * (settings.invert ? -1 : 1), pitchMin(), pitchMax());
  touchX = touch.clientX; touchY = touch.clientY;
}, { passive: true });
renderer.domElement.addEventListener('touchend', () => { touchX = null; touchY = null; });

window.addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  renderer.setPixelRatio(renderPixelRatio());
});

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch((error) => console.error('Service worker registration failed:', error)));
}

/* =====================================================================
   Debug hooks (only with ?debug in the URL) — used by automated tests
   ===================================================================== */
if (new URLSearchParams(location.search).has('debug')) {
  const faceTo = (dx, dz) => Math.atan2(-dx, -dz);
  const putPlayer = (x, z, yaw, pitch = -0.15) => {
    player.pos.set(x, groundAt(x, z, -Infinity), z);
    player.yaw = yaw;
    player.pitch = pitch;
    player.grounded = true;
    playerMesh.position.copy(player.pos);
    resetRig(playerMesh, x, z, yaw + Math.PI);
  };
  window.__game = {
    time: () => matchTime,
    state: () => state,
    land(x = locations[0].x + 30, z = locations[0].z + 30) {
      if (state === 'bus') beginDrop(true); // (debug: straight down, doors or not)
      if (state === 'gliding') { player.pos.set(x, groundAt(x, z) + 0.1, z); }
    },
    gotoHouse(i, mode) {
      const house = houses[i % houses.length];
      const g = house.group;
      const local = mode === 'front' ? new THREE.Vector3(0, 0, house.depth / 2 + 13)
        : mode === 'far' ? new THREE.Vector3(8, 0, house.depth / 2 + 38)
          : new THREE.Vector3(0, 0, house.depth * 0.3);
      const world = g.localToWorld(local.clone());
      const target = g.localToWorld(new THREE.Vector3(0, 0, mode === 'inside' ? -house.depth : 0));
      putPlayer(world.x, world.z, faceTo(target.x - world.x, target.z - world.z), mode === 'far' ? -0.12 : -0.05);
      return { w: house.width, d: house.depth, x: +g.position.x.toFixed(1), z: +g.position.z.toFixed(1) };
    },
    look(yawDelta, pitch, side) {
      if (yawDelta != null) player.yaw += yawDelta;
      if (pitch != null) player.pitch = pitch;
      if (side) player.yaw += Math.PI / 2;
    },
    pitch: () => +player.pitch.toFixed(3),
    aim(on) { aimHeld = on; },
    weapon(name) { const r = giveWeapon(name, 30); selectSlot(r.index, true); syncHud(); },
    setAim(v) { aimHeld = v; },
    perf: (reset) => {
      const out = { frames: perfStats.frames, logicMs: +(perfStats.logic / Math.max(1, perfStats.frames)).toFixed(2), renderMs: +(perfStats.render / Math.max(1, perfStats.frames)).toFixed(2), worstMs: +perfStats.worst.toFixed(1) };
      if (reset) Object.assign(perfStats, { on: true, frames: 0, logic: 0, render: 0, worst: 0 });
      return out;
    },
    triBreakdown: () => {
      const groups = new Map();
      scene.traverseVisible((o) => {
        if (!o.isMesh && !o.isPoints && !o.isLine) return;
        const g = o.geometry;
        const per = (g.index ? g.index.count : g.attributes.position ? g.attributes.position.count : 0) / 3;
        const n = o.isInstancedMesh ? o.count : 1;
        const mat = Array.isArray(o.material) ? o.material[0] : o.material;
        let top = o; while (top.parent && top.parent !== scene) top = top.parent;
        const key = `${o.type}|${o.isSkinnedMesh ? 'skin' : ''}|${mat.type}|${mat.color ? mat.color.getHexString() : ''}|${Math.round(per)}|top:${top.type}${top.userData.rig ? ':char' : ''}`;
        const e = groups.get(key) || { key, meshes: 0, tris: 0, shadow: o.castShadow, receive: o.receiveShadow, at: o.getWorldPosition(new THREE.Vector3()).toArray().map(Math.round) };
        e.meshes++; e.tris += per * n;
        groups.set(key, e);
      });
      return [...groups.values()].sort((x, y) => y.tris - x.tris).slice(0, 25).map((e) => ({ ...e, tris: Math.round(e.tris) }));
    },
    renderInfo: () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles, geos: renderer.info.memory.geometries, tex: renderer.info.memory.textures }),
    crossGap: () => ui.crosshair._gap,
    slots: () => ({ active: player.active, slots: player.slots.map((x) => x && x.name), pools: { ...player.pools } }),
    crouch: (v) => toggleCrouch(v),
    gotoNature() {
      for (let i = 0; i < 400; i++) {
        const a = Math.random() * TAU, r = 40 + Math.random() * 110;
        const x = Math.cos(a) * r, z = Math.sin(a) * r;
        if (locations.some((p) => Math.hypot(p.x - x, p.z - z) < 50)) continue;
        putPlayer(x, z, Math.random() * TAU, -0.05);
        return { x: +x.toFixed(1), z: +z.toFixed(1) };
      }
      return null;
    },
    overview() {
      const p = locations[0];
      putPlayer(p.x + 70, p.z + 70, faceTo(-1, -1), -0.55);
      cameraDistance = 40;
    },
    freezeBot(i) { const bot = bots[i]; bot.stats = { ...bot.stats, range: 0 }; bot.detour = 0; bot.wander.copy(bot.pos); bot.cooldown = 999; bot.frozen = true; },
    landBots() {
      for (const bot of bots) if (bot.status === 'bus') dropBot(bot);
      for (const bot of bots) if (bot.status === 'gliding') { bot.pos.y = groundAt(bot.pos.x, bot.pos.z, -Infinity) + 0.1; }
    },
    botInFront(distance = 9, index = null, side = 0) {
      const bot = index != null ? bots[index] : bots.find((b) => b.status !== 'dead');
      bot.status = 'alive';
      bot.glider.visible = false;
      camera.updateMatrixWorld();
      const dir = camera.getWorldDirection(new THREE.Vector3());
      bot.pos.set(camera.position.x + dir.x * distance - dir.z * side, 0, camera.position.z + dir.z * distance + dir.x * side);
      bot.pos.y = groundAt(bot.pos.x, bot.pos.z, -Infinity);
      bot.facing = Math.atan2(player.pos.x - bot.pos.x, player.pos.z - bot.pos.z);
      bot.enemy = null;
      bot.cooldown = 99;
      setCharacterVisible(bot.mesh, true);
      resetRig(bot.mesh, bot.pos.x, bot.pos.z, bot.facing);
    },
    botSet(i, props = {}, weapon = null) {
      const bot = bots[i];
      Object.assign(bot, props);
      if (weapon) setBotWeapon(bot, weapon);
      const r = bot.rush, on = rampUnder(bot.pos.x, bot.pos.z, bot.pos.y);
      return { x: bot.pos.x, y: bot.pos.y, z: bot.pos.z, rush: r ? r.phase : '', mats: bot.mats, status: bot.status, hp: Math.round(bot.health),
        why: bot.rushWhy, detail: r ? { last: r.last, dir: r.dir, need: r.need, ty: r.target.pos.y, you: r.target === player, on: on ? [on.spec.x, on.spec.z, on.y0, on.spec.d] : null } : null };
    },
    killOtherBots(i) { bots.forEach((b, k) => { if (k !== i && b.status !== 'dead') { b.status = 'dead'; setCharacterVisible(b.mesh, false); b.glider.visible = false; } }); },
    glideOver(i) {
      const house = houses[i % houses.length];
      state = 'gliding';
      playerGlider.visible = true;
      setCharacterVisible(playerMesh, true);
      player.pos.set(house.x, house.floorY + house.h + house.rise + 3.5, house.z);
      player.pos.x -= Math.cos(house.angle) * (house.w / 2 - 2);
      player.pos.z += Math.sin(house.angle) * (house.w / 2 - 2);
      player.yaw = house.angle - Math.PI / 2;
      player.pitch = -0.45;
      keys.clear();
    },
    fire() { fireHeld = false; tryShoot(); },
    aimAtBot() {
      const bot = bots.find((b) => b.status === 'alive');
      const dx = bot.pos.x - player.pos.x, dz = bot.pos.z - player.pos.z, dy = bot.pos.y + 2.2 - (player.pos.y + 2.5);
      player.yaw = Math.atan2(-dx, -dz);
      player.pitch = Math.atan2(dy, Math.hypot(dx, dz));
    },
    botHealth: () => bots.filter((b) => b.status !== 'dead').map((b) => `${Math.round(b.health)}+${Math.round(b.shield || 0)}`).slice(0, 3),
    dmgShown: () => [...document.querySelectorAll('.dmg')].filter((e) => e.style.display !== 'none').map((e) => `${e.textContent}${e.className.replace('dmg', '')}`),
    mountRot: () => +playerMesh.userData.rig.mount.rotation.x.toFixed(2),
    killMates: () => bots.forEach((b) => { if (b.mate && b.status !== 'dead') killBot(b); }),
    mateInfo: () => bots.filter((b) => b.mate).map((b) => ({ name: b.name, status: b.status, buddy: b.buddyKey, x: Math.round(b.pos.x), z: Math.round(b.pos.z) })),
    matesNear: () => bots.filter((b) => b.mate).map((b) => [b.status, +Math.hypot(b.pos.x - player.pos.x, b.pos.z - player.pos.z).toFixed(1)]),
    viewLocation(i, dist = 62, height = 26) {
      const place = locations[i % locations.length];
      const a = 0.6 + i * 0.9;
      const x = place.x + Math.cos(a) * dist, z = place.z + Math.sin(a) * dist;
      putPlayer(x, z, faceTo(place.x - x, place.z - z), -0.28);
      cameraDistance = height;
      return place.name;
    },
    resetCamera() { cameraDistance = 6.6; },
    item(name, count = 1) { giveItem(name, count); const i = player.slots.findIndex((s) => s && s.name === name); selectSlot(i, true); syncHud(); return i; },
    useItem() { player.swapStart = -10; tryShoot(); return !!player.using; },
    botUse(i, name, progress = 0.5) {
      const bot = bots[i];
      bot.team = 0; // on your side, so it keeps healing in front of you
      startBotUse(bot, name);
      const info = WEAPONS[name];
      bot.using.start = matchTime - info.use * progress;
      bot.using.end = matchTime + 999;
    },
    dropNear(name, dx = 2.5) {
      const info = WEAPONS[name];
      const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
      return !!dropItem(info.consumable ? { name, count: 2 } : { name, ammo: info.mag }, { x: player.pos.x + fx * 5 + fz * dx, y: player.pos.y, z: player.pos.z + fz * 5 - fx * dx }, 0);
    },
    lineup(back = false) {
      // one character per head style, side by side in front of the camera (debug only)
      camera.updateMatrixWorld();
      const dir = camera.getWorldDirection(new THREE.Vector3());
      DEFAULT_SKINS.slice(0, 6).forEach((outfit, k) => {
        const char = makeCharacter(outfit, ['RANGER AR']);
        const side = (k - 2.5) * 1.5;
        char.position.set(camera.position.x + dir.x * 6 - dir.z * side, 0, camera.position.z + dir.z * 6 + dir.x * side);
        char.position.y = groundAt(char.position.x, char.position.z, -Infinity);
        const face = Math.atan2(camera.position.x - char.position.x, camera.position.z - char.position.z) + (back ? Math.PI : 0);
        resetRig(char, char.position.x, char.position.z, face);
        scene.add(char);
        animateCharacter(char, 0.016, { facing: face, pitch: 0, aim: 0, weapon: 'RANGER AR', reload: -1 });
      });
    },
    turnBot(i, a) { bots[i].facing += a; },
    soundInfo: () => ({ loaded: Object.keys(sounds), ctx: audioCtx ? audioCtx.state : 'none', bus: !!busSound, reloadQueued: reloadSources.length, voices }),
    handDebug(i) {
      const ch = bots[i].mesh, rig = ch.userData.rig, sk = ch.userData.skin;
      const wi = playerModel.boneNames.findIndex((n) => n === 'WristR' || n === 'Wrist.R');
      const bone = sk.bones[wi];
      const wq = new THREE.Quaternion(); bone.getWorldQuaternion(wq);
      const cq = new THREE.Quaternion(); ch.getWorldQuaternion(cq);
      const local = cq.clone().invert().multiply(wq);
      const v = (q, x, y, z) => new THREE.Vector3(x, y, z).applyQuaternion(q).toArray().map((n) => +n.toFixed(2));
      return { mode: rig.handR, names: playerModel.boneNames.filter((n) => /Wrist/.test(n)), wi,
        goalFinger: rig.handGoal && v(rig.handGoal[0], 0, 1, 0), goalPalm: rig.handGoal && v(rig.handGoal[0], 0, 0, 1),
        skinHand: sk.hand && v(sk.hand[0], 0, 1, 0), boneFinger: v(local, 0, 1, 0), bonePalm: v(local, 0, 0, 1),
        role: playerModel.meta[wi].role,
        wristW: bone.getWorldPosition(new THREE.Vector3()).toArray().map((n) => +n.toFixed(2)),
        middleW: sk.bones[playerModel.boneNames.indexOf('Middle1R')].getWorldPosition(new THREE.Vector3()).toArray().map((n) => +n.toFixed(2)),
        gripW: rig.mount.localToWorld((weaponGrips[WEAPONS[bots[i].weapon]?.model]?.r || new THREE.Vector3()).clone()).toArray().map((n) => +n.toFixed(2)),
        lowerW: sk.bones[playerModel.boneNames.indexOf('LowerArmR')].getWorldPosition(new THREE.Vector3()).toArray().map((n) => +n.toFixed(2)),
        weapon: bots[i].weapon, gripLocal: weaponGrips[WEAPONS[bots[i].weapon]?.model]?.r?.toArray() };
    },
    fingerTest(sign, x, y, z) { fingerCurlSign = sign; fingerAxis.set(x, y, z).normalize(); },
    faceCamera(i) { const bot = bots[i]; bot.facing = Math.atan2(camera.position.x - bot.pos.x, camera.position.z - bot.pos.z); bot.team = 0; },
    botHold(i, name) { const bot = bots[i]; bot.team = 0; setBotWeapon(bot, name); },
    botHeld: (i) => `${bots[i].held}|${bots[i].netFlags ?? (bots[i].using ? 8 : 0)}`,
    botsHeld: () => bots.filter((b) => b.status === 'alive').slice(0, 5).map((b) => `${b.held}${b.using ? '*' : ''} ${b.airborne ? 'air' : ''}`),
    sampleDamage() {
      const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
      const at = (side, up) => new THREE.Vector3(player.pos.x + fx * 9 + fz * side, player.pos.y + up, player.pos.z + fz * 9 - fx * side);
      spawnDamageNumber(at(-1.5, 3), 21, '');
      spawnDamageNumber(at(1, 3.6), 17, 'shield');
      spawnDamageNumber(at(0, 4.4), 32, 'head');
    },
    netInfo: () => ({ beats: net.beats, hitsSent: net.hitsSent, hitsApplied: net.hitsApplied, ammo: player.ammo, role: net.role, online: net.online, status: net.status, myId: net.myId, lobby: lobbyMembers().map((m) => m.name),
      remotes: [...net.remote.values()].map((r) => ({ name: r.name, s: r.s, alive: r.alive, x: Math.round(r.pos.x), z: Math.round(r.pos.z), hp: Math.round(r.health ?? -1) })),
      bots: bots.filter((b) => b.status !== 'dead').length, state }),
    hurt: (amount) => damagePlayer(amount, 'bot'),
    god: (on = true) => { player.god = on; },
    pixelRatio: () => renderer.getPixelRatio(),
    heapInfo: () => ({ heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) : -1, drops: drops.length, sceneChildren: scene.children.length, ...(() => { let n = 0; scene.traverse(() => n++); return { objects: n }; })() }),
    aimAtRemote(name) {
      const rec = [...net.remote.values()].find((r) => r.alive && r.seen && (!name || r.name === name));
      if (!rec) return false;
      const dx = rec.view.x - player.pos.x, dz = rec.view.z - player.pos.z, dy = rec.view.y + 2.0 - (player.pos.y + 2.5);
      player.yaw = Math.atan2(-dx, -dz);
      player.pitch = Math.atan2(dy, Math.hypot(dx, dz));
      return true;
    },
    vsInfo: () => ({ mode: matchMode, island: matchIsland.name, hp: Math.round(player.health), shield: Math.round(player.shield), alive: player.alive, elims: player.eliminations, killer: player.killer, state,
      title: ui['result-title'].textContent, copy: ui['result-copy'].textContent, place: ui['result-place'].textContent, van: bus.userData.van.visible }),
    chestAt(i) {
      const chest = chests[i];
      putPlayer(chest.position.x + 2.2, chest.position.z, faceTo(-1, 0), -0.1);
      player.pos.y = groundAt(player.pos.x, player.pos.z, chest.position.y + 0.5); // (upstairs chests: on their floor)
      return { opened: chest.opened, x: Math.round(chest.position.x), z: Math.round(chest.position.z) };
    },
    use: () => interact(),
    // breaking & building
    mats: (n) => { if (n != null) { player.mats = n; syncHud(); } return player.mats; },
    buildMode: (kind) => { setBuildMode(kind); return player.build; },
    build: () => { lastBuildAt = -1; tryBuild(); return builds.size; },
    buildPlan: (kind) => buildPlan(kind || player.build || 'wall'),
    buildList: () => [...builds.values()].map((b) => ({ id: b.id, type: b.type, hp: Math.round(b.hp), x: b.spec.x, z: b.spec.z, y: b.y0, d: b.spec.d, temp: b.temp || 0, mask: b.mask, falling: !!b.falling, grounded: !!b.grounded, ground: +mapGround(b.cx, b.cz, b.y0 + 1).toFixed(1) })),
    editStart: () => { startEdit(); return edit.b ? edit.b.id : null; },
    editState: () => ({ on: !!edit.b, id: edit.b ? edit.b.id : null, mask: edit.mask, hover: edit.hover }),
    editSet: (mask) => { edit.mask = mask; return edit.mask; },
    editClick: () => { editClick(); return edit.mask; },
    editConfirm: () => { confirmEdit(); return !edit.b; },
    editBuild: (id, mask) => { const b = builds.get(id); return b ? editBuild(b, mask) : null; },
    collapsing: () => collapseQueue.length,
    housePieces() {
      let best = null, bd = Infinity;
      for (const h of houses) {
        if (h.storeys || !h.support) continue;
        const dd = Math.hypot(h.x - player.pos.x, h.z - player.pos.z);
        if (dd < bd) { bd = dd; best = h; }
      }
      return best ? { walls: best.support.walls.map((p) => p.id), roof: best.roofPiece.id } : null;
    },
    swing: () => { player.lastShot = -10; swingPickaxe(); return { mats: player.mats, view: pieceView.piece ? { label: pieceView.piece.label, hp: pieceView.piece.hp, id: pieceView.piece.id, broken: pieceView.piece.broken } : null }; },
    pickTarget: () => { const t = pickaxeTarget(); return t ? { id: t.piece.id, label: t.piece.label, hp: t.piece.hp, kind: t.piece.kind } : null; },
    pieceInfo: (i) => { const p = pieceById(i); return p ? { id: p.id, kind: p.kind, label: p.label, hp: p.hp, broken: p.broken } : null; },
    pieceCount: () => ({ pieces: pieces.length, broken: brokenPieces.length, builds: builds.size }),
    hitPiece: (i, d) => { const p = pieceById(i); return p ? !!hitPiece(p, d, null, true) : null; },
    nearestPiece(kind, label) {
      let best = null, bd = Infinity;
      const m = new THREE.Matrix4(), v = new THREE.Vector3();
      for (const p of pieces) {
        if (p.broken || p.kind !== kind || (label && p.label !== label)) continue;
        if (p.inst.length) { p.inst[0].mesh.getMatrixAt(p.inst[0].index, m); v.setFromMatrixPosition(m); } else if (p.colliders.length) v.set(p.colliders[0].x, 0, p.colliders[0].z); else continue;
        const dd = Math.hypot(v.x - player.pos.x, v.z - player.pos.z);
        if (dd < bd) { bd = dd; best = { id: p.id, x: v.x, z: v.z, r: p.colliders[0]?.r || 0, y: groundAt(v.x, v.z, 1e9), dist: dd }; }
      }
      return best;
    },
    ground: (x, z) => groundAt(x, z, 1e9),
    shadowCost(n = 5) {
      const gl = renderer.getContext(), px = new Uint8Array(4);
      const time = (shadow) => {
        let total = 0;
        for (let i = 0; i < n; i++) {
          if (shadow) { renderer.shadowMap.needsUpdate = true; sun.shadow.needsUpdate = true; }
          const t0 = performance.now();
          renderer.render(scene, camera);
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
          total += performance.now() - t0;
        }
        return +(total / n).toFixed(1);
      };
      return { plain: time(false), withShadow: time(true), plain2: time(false) };
    },
    pieceHud: () => ({ shown: !ui['piece-hp'].classList.contains('hidden'), name: ui['piece-name'].textContent, value: ui['piece-value'].textContent }),
    chestOpened: (i) => chests[i].opened,
    slotsNames: () => player.slots.map((x) => x && x.name),
    botState: (i) => ({ status: bots[i].status, hp: Math.round(bots[i].health), sh: Math.round(bots[i].shield || 0), x: Math.round(bots[i].pos.x), z: Math.round(bots[i].pos.z) }),
    lookAtBot(i) {
      const bot = bots[i];
      const dx = bot.pos.x - player.pos.x, dz = bot.pos.z - player.pos.z, dy = bot.pos.y + 2.2 - (player.pos.y + 2.5);
      player.yaw = Math.atan2(-dx, -dz);
      player.pitch = Math.atan2(dy, Math.hypot(dx, dz));
    },
    teleportNear(x, z) { putPlayer(x, z, player.yaw, -0.1); },
    viewFrom(v) { debugCam = v; },
    // a lone figure to look at the walk / run cycles: moves along `ang` (relative to where it faces) at `speed`
    animPreview({ x = 0, z = 0, speed = 11, ang = 0, facing = 0, weapon = 'PICKAXE', crouch = false, aim = 0, sprint = false, airborne = false, dt = 1 / 60, frames = 1, reset = false, swing = -1, pitch = 0 } = {}) {
      let ch = this._previewChar;
      if (!ch) { ch = this._previewChar = makeCharacter(DEFAULT_SKINS[0], Object.keys(WEAPONS)); scene.add(ch); setCharacterVisible(ch, true); reset = true; }
      if (reset) { ch.position.set(x, groundAt(x, z, 1e9), z); resetRig(ch, x, z, facing); }
      for (let i = 0; i < frames; i++) {
        ch.position.x += Math.sin(facing + ang) * speed * dt;
        ch.position.z += Math.cos(facing + ang) * speed * dt;
        ch.position.y = groundAt(ch.position.x, ch.position.z, ch.position.y + 1);
        animateCharacter(ch, dt, { facing, pitch, aim, sprint, weapon, crouch, airborne, reload: -1, swing });
      }
      placeBlob(ch, ch.position.x, ch.position.z, ch.position.y);
      return [ch.position.x, ch.position.y, ch.position.z, ch.userData.anim.phase];
    },
    place: (name) => { const p = locations.find((l) => l.name === name); return p && { x: p.x, z: p.z, y: terrainY(p.x, p.z), turn: p.offset }; },
    blocks: () => houses.filter((h) => h.storeys).map((h) => ({ x: h.x, z: h.z, floorY: h.floorY, n: h.storeys.n, cos: h.cos, sin: h.sin, w: h.w, d: h.d, zA: h.storeys.zA, zB: h.storeys.zB, access: h.storeys.access })),
    setPlayer(x, y, z, yaw, pitch) { player.pos.set(x, y, z); player.yaw = yaw; player.pitch = pitch; player.grounded = true; },
    placeAt(x, z, yaw, pitch = -0.1) { putPlayer(x, z, yaw, pitch); return [Math.round(player.pos.y * 10) / 10, Math.round(terrainY(x, z) * 10) / 10]; },
        markerCount: () => markers.length,
    collide: (x, z) => { const p = new THREE.Vector3(x, groundAt(x, z, -Infinity), z); resolveCollisions(p, 0.75); return [p.x, p.z]; },
    playerPos: () => [player.pos.x, player.pos.y, player.pos.z],
    houseList: () => houses.map((h) => ({ x: h.x, z: h.z, w: h.w, d: h.d, angle: h.angle, floorY: h.floorY, h: h.h })),
    houses: () => houses.length,
  };
}

animate();
