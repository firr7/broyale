import { PIECE_HP } from '../config/building.js';
import * as THREE from 'three';

/* =====================================================================
   Breakable pieces: every wall, floor, flight of stairs, roof, bit of furniture, tree, rock and prop that the
   pickaxe (and, for builds, bullets) can break. Map pieces get the same ids on every device (the world is built
   from fixed seeds), so online only ids and health travel.
   ===================================================================== */
const pieces = [];
const generation = { pieceNow: null }; // while the world is built: the piece new geometry and colliders belong to
function newPiece(kind, hp = PIECE_HP[kind] ?? 150, extra = {}) {
  const p = { id: pieces.length, kind, label: kind, hp, maxHp: hp, ranges: [], colliders: [], inst: [], broken: false, ...extra };
  pieces.push(p);
  return p;
}
/** Everything made inside fn belongs to piece p. */
function inPiece(p, fn) {
  const prev = generation.pieceNow;
  generation.pieceNow = p;
  try { fn(); } finally { generation.pieceNow = prev; }
  return p;
}
const tagGeometry = (g) => { if (generation.pieceNow) g.userData.piece = generation.pieceNow; };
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

export { pieces, generation, newPiece, inPiece, tagGeometry, bindPieces, pieceOfHit, ZERO_MATRIX, restorePiece, instancePiece };
