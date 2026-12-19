/**
 * Turns a GLB model into a small built-in model for the game (src/models/<name>.js).
 *
 *   node tools/prep-model.mjs art/models/pickaxe.glb src/models/pickaxe.js [--ratio 0.5] [--error 0.01]
 *
 * (needs, only for this tool: npm i --no-save @gltf-transform/core meshoptimizer pngjs)
 *
 * Every vertex gets its final colour baked in (material colour × vertex colour × texture), so the game can draw the
 * model with one vertex-coloured material and merge it with the rest of the map. Parts are split into "metal" and
 * "matte" (by the materials' metalness). Optionally the triangles are cut down (meshoptimizer).
 *
 * Output format (little endian): "SKM1", u32 parts; per part: u8 kind (0 matte, 1 metal), 3 pad, f32 metalness,
 * f32 roughness, u32 vertices, u32 indices, f32 positions[3v], i8 normals[3v] (pad 4), u8 sRGB colours[3v] (pad 4),
 * u16 or u32 indices (u32 if v > 65535) (pad 4). The JS file exports it as base64.
 */
import { NodeIO } from '@gltf-transform/core';
import { MeshoptSimplifier } from 'meshoptimizer';
import { PNG } from 'pngjs';
import fs from 'fs';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(name); return i >= 0 ? Number(args[i + 1]) : def; };
const [input, output] = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && ['--ratio', '--error'].includes(args[i - 1])));
const ratio = opt('--ratio', 1), maxError = opt('--error', 0.01);
const flat = args.includes('--flat'); // faceted model: weld by position (and colour) only, simplify, then flat normals again

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const toSrgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);

const io = new NodeIO();
const doc = await io.read(input);
const root = doc.getRoot();
const textures = new Map();
const sampler = (texture) => {
  if (!texture) return null;
  if (!textures.has(texture)) {
    const png = PNG.sync.read(Buffer.from(texture.getImage()));
    textures.set(texture, png);
  }
  const png = textures.get(texture);
  return (u, v) => {
    const x = ((Math.floor(u * png.width) % png.width) + png.width) % png.width;
    const y = ((Math.floor(v * png.height) % png.height) + png.height) % png.height;
    const o = (y * png.width + x) * 4;
    return [toLinear(png.data[o] / 255), toLinear(png.data[o + 1] / 255), toLinear(png.data[o + 2] / 255)];
  };
};

const groups = { 0: { pos: [], nrm: [], col: [], idx: [], metal: 0, rough: 0, w: 0 }, 1: { pos: [], nrm: [], col: [], idx: [], metal: 0, rough: 0, w: 0 } };
const mul = (m, x, y, z, w) => [m[0] * x + m[4] * y + m[8] * z + m[12] * w, m[1] * x + m[5] * y + m[9] * z + m[13] * w, m[2] * x + m[6] * y + m[10] * z + m[14] * w];
for (const node of root.listNodes()) {
  const mesh = node.getMesh();
  if (!mesh) continue;
  const m = node.getWorldMatrix();
  for (const prim of mesh.listPrimitives()) {
    const P = prim.getAttribute('POSITION'), N = prim.getAttribute('NORMAL'), C = prim.getAttribute('COLOR_0'), T = prim.getAttribute('TEXCOORD_0');
    const material = prim.getMaterial();
    const factor = material ? material.getBaseColorFactor() : [1, 1, 1, 1];
    const tex = material ? sampler(material.getBaseColorTexture()) : null;
    const metal = material ? material.getMetallicFactor() : 0, rough = material ? material.getRoughnessFactor() : 0.8;
    const kind = metal >= 0.4 ? 1 : 0;
    const g = groups[kind];
    const base = g.pos.length / 3, n = P.getCount();
    const a = [], b = [], c = [], t = [];
    for (let i = 0; i < n; i++) {
      P.getElement(i, a);
      g.pos.push(...mul(m, a[0], a[1], a[2], 1));
      if (N) { N.getElement(i, b); const v = mul(m, b[0], b[1], b[2], 0), l = Math.hypot(...v) || 1; g.nrm.push(v[0] / l, v[1] / l, v[2] / l); } else g.nrm.push(0, 1, 0);
      let col = [factor[0], factor[1], factor[2]];
      if (C) { C.getElement(i, c); col = [col[0] * c[0], col[1] * c[1], col[2] * c[2]]; }
      if (tex && T) { T.getElement(i, t); const s = tex(t[0], t[1]); col = [col[0] * s[0], col[1] * s[1], col[2] * s[2]]; }
      g.col.push(...col);
    }
    const I = prim.getIndices();
    if (I) for (let i = 0; i < I.getCount(); i++) g.idx.push(base + I.getScalar(i));
    else for (let i = 0; i < n; i++) g.idx.push(base + i);
    g.metal += metal * n; g.rough += rough * n; g.w += n;
  }
}

await MeshoptSimplifier.ready;
const parts = [];
for (const kind of [1, 0]) {
  const g = groups[kind];
  if (!g.idx.length) continue;
  // weld identical vertices (position + normal + colour)
  const key = new Map(), pos = [], nrm = [], col = [], remap = [];
  for (let i = 0; i < g.pos.length / 3; i++) {
    const k = [...g.pos.slice(i * 3, i * 3 + 3).map((v) => Math.round(v * 1e4)), ...(flat ? [] : g.nrm.slice(i * 3, i * 3 + 3).map((v) => Math.round(v * 100))), ...g.col.slice(i * 3, i * 3 + 3).map((v) => Math.round(toSrgb(v) * 255))].join(',');
    if (!key.has(k)) { key.set(k, pos.length / 3); pos.push(...g.pos.slice(i * 3, i * 3 + 3)); nrm.push(...g.nrm.slice(i * 3, i * 3 + 3)); col.push(...g.col.slice(i * 3, i * 3 + 3)); }
    remap.push(key.get(k));
  }
  let idx = new Uint32Array(g.idx.map((i) => remap[i]));
  const before = idx.length / 3;
  if (ratio < 1) {
    const target = Math.max(3, Math.floor((idx.length * ratio) / 3) * 3);
    const [out, err] = MeshoptSimplifier.simplify(idx, new Float32Array(pos), 3, target, maxError);
    idx = out;
    console.log(`  ${kind ? 'metal' : 'matte'}: ${before} → ${idx.length / 3} triangles (error ${err.toFixed(4)})`);
  } else console.log(`  ${kind ? 'metal' : 'matte'}: ${before} triangles`);
  if (flat) {
    // every triangle its own face normal again
    const fn = [];
    for (let t = 0; t < idx.length; t += 3) {
      const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]].map((i) => pos.slice(i * 3, i * 3 + 3));
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n) || 1;
      fn.push(n[0] / l, n[1] / l, n[2] / l);
    }
    const key2 = new Map(), P3 = [], N3 = [], C3 = [], I3 = [];
    for (let t = 0; t < idx.length; t++) {
      const i = idx[t], f = Math.floor(t / 3);
      const k = `${i},${Math.round(fn[f * 3] * 100)},${Math.round(fn[f * 3 + 1] * 100)},${Math.round(fn[f * 3 + 2] * 100)}`;
      if (!key2.has(k)) { key2.set(k, P3.length / 3); P3.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]); N3.push(fn[f * 3], fn[f * 3 + 1], fn[f * 3 + 2]); C3.push(col[i * 3], col[i * 3 + 1], col[i * 3 + 2]); }
      I3.push(key2.get(k));
    }
    pos.length = 0; pos.push(...P3); nrm.length = 0; nrm.push(...N3); col.length = 0; col.push(...C3);
    idx = new Uint32Array(I3);
  }
  // drop the vertices nothing uses any more
  const used = new Map(), P2 = [], N2 = [], C2 = [];
  const idx2 = Array.from(idx, (i) => {
    if (!used.has(i)) { used.set(i, P2.length / 3); P2.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]); N2.push(nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]); C2.push(col[i * 3], col[i * 3 + 1], col[i * 3 + 2]); }
    return used.get(i);
  });
  parts.push({ kind, metal: g.metal / g.w, rough: g.rough / g.w, pos: P2, nrm: N2, col: C2, idx: idx2 });
}

const pad4 = (n) => (4 - (n % 4)) % 4;
let size = 8;
for (const p of parts) {
  const v = p.pos.length / 3, big = v > 65535;
  size += 4 + 4 + 4 + 4 + 4 + v * 12 + v * 3 + pad4(v * 3) + v * 3 + pad4(v * 3) + p.idx.length * (big ? 4 : 2) + pad4(p.idx.length * (big ? 4 : 2));
}
const buf = Buffer.alloc(size);
let o = 0;
buf.write('SKM1', 0, 'ascii'); o = 4;
buf.writeUInt32LE(parts.length, o); o += 4;
for (const p of parts) {
  const v = p.pos.length / 3, big = v > 65535;
  buf.writeUInt8(p.kind, o); o += 4;
  buf.writeFloatLE(p.metal, o); o += 4;
  buf.writeFloatLE(p.rough, o); o += 4;
  buf.writeUInt32LE(v, o); o += 4;
  buf.writeUInt32LE(p.idx.length, o); o += 4;
  for (const x of p.pos) { buf.writeFloatLE(x, o); o += 4; }
  for (const x of p.nrm) { buf.writeInt8(Math.max(-127, Math.min(127, Math.round(x * 127))), o); o += 1; }
  o += pad4(v * 3);
  for (const x of p.col) { buf.writeUInt8(Math.max(0, Math.min(255, Math.round(toSrgb(Math.min(1, x)) * 255))), o); o += 1; }
  o += pad4(v * 3);
  for (const i of p.idx) { if (big) { buf.writeUInt32LE(i, o); o += 4; } else { buf.writeUInt16LE(i, o); o += 2; } }
  o += pad4(p.idx.length * (big ? 4 : 2));
}
const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
for (const p of parts) for (let i = 0; i < p.pos.length; i += 3) for (let k = 0; k < 3; k++) { box[k] = Math.min(box[k], p.pos[i + k]); box[k + 3] = Math.max(box[k + 3], p.pos[i + k]); }
const name = output.split('/').pop().replace(/\.js$/, '');
fs.writeFileSync(output, `// "${name}" — made from ${input.split('/').pop()} with tools/prep-model.mjs (see there); bounds ${box.map((v) => v.toFixed(3)).join(' ')}\nexport default '${buf.toString('base64')}';\n`);
console.log(`${output}: ${parts.map((p) => `${p.kind ? 'metal' : 'matte'} ${p.pos.length / 3} v / ${p.idx.length / 3} t`).join(', ')}; ${size} bytes → ${fs.statSync(output).size} bytes of JS`);
