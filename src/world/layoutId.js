import { houses } from './buildings.js';
import { chests } from './chests.js';
import { pieces } from './pieces.js';

// Check that the same IDs denote the same world before accepting a teammate.
// Ignore transient state and sub-centimetre floating point differences.
let cached;
export function layoutId() {
  if (cached) return cached;
  let value = 17;
  const add = n => { value = (Math.imul(value, 31) + Math.round(n * 100)) | 0; };
  for (const h of houses) {
    add(h.x); add(h.z); add(h.w); add(h.d); add(h.cos); add(h.sin); add(h.floorY);
  }
  for (const { position: p } of chests) { add(p.x); add(p.y); add(p.z); }
  for (const piece of pieces) {
    add(piece.id); add(piece.colliders.length);
    for (const c of piece.colliders) { add(c.x); add(c.z); }
  }
  cached = [houses.length, chests.length, pieces.length, value].join('/');
  return cached;
}
