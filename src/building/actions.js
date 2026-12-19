import * as THREE from 'three';
import { camera } from '../engine/scene.js';
import { pieces } from '../world/pieces.js';
import { breakPiece } from './destruction.js';
import { COLL_CELL, collGrid, cellKey } from '../physics/colliders.js';
import { builds, destroyBuild, buildNeighbors, settleBuilds } from './structures.js';
import { tintBuild } from './geometry.js';
import { bushGrid } from '../world/nature.js';
import { clamp, rand } from '../core/math.js';
import { MATS_MAX, MATS_PER_DAMAGE } from '../config/building.js';
import { WEAPONS } from '../config/items.js';
import { spawnImpact } from '../graphics/effects.js';
import { player } from '../match/player.js';
import { match } from '../match/session.js';
import { ui, setText, setStyle } from '../ui/dom.js';
import { screenCenter, eyeHeight } from '../combat/aim.js';
import { occluderHit } from '../physics/sight.js';
import { spawnDamageNumber } from '../ui/damage.js';
import { isClient, isOnlineHost, r2 } from '../network/session.js';
import { broadcast, sendHost } from '../network/transport.js';

const tmpC = new THREE.Vector3();

/* =====================================================================
   Breaking things and building (gameplay): materials, piece health on screen, build mode
   ===================================================================== */
const pieceView = { piece: null, until: 0, scanAt: 0 };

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
/** Award only the HP actually removed. The host resolves competing swings. */
export function gainMaterials(dealt) {
  const gain = Math.min(MATS_MAX - player.mats, Math.round(dealt * MATS_PER_DAMAGE));
  if (gain <= 0) return;
  player.mats += gain;
  const el = ui['mats-count'].parentElement;
  el.dataset.gain = `+${gain}`;
  el.classList.remove('gain');
  void el.offsetWidth;
  el.classList.add('gain');
}
/** Someone here (you, or a bot on the host) hits a piece: online, the host keeps the score. */
function hitPiece(p, amount, point = null, mine = false) {
  if (!p || p.broken || !(amount > 0)) return false;
  const before = p.hp;
  // Only a confirmed break may remove a collider. A guessed break used
  // to be irreversible on the guest when a previous HP update was in flight.
  const broke = !isClient() && applyPieceDamage(p, amount);
  if (isClient()) {
    if (p.temp || !sendHost({ t: 'pk', i: p.id, d: r2(amount), harvest: mine && !p.build })) return false;
  } else if (isOnlineHost()) broadcast({ t: 'ph', i: p.id, hp: r2(p.hp) });
  if (mine) {
    if (!isClient() && !p.build) gainMaterials(Math.min(before, amount));
    pieceView.piece = p;
    pieceView.until = match.time + 2.5;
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
  if (match.state === 'ground' && player.alive && player.weapon === 'PICKAXE' && !player.build) {
    if (match.time >= pieceView.scanAt) {
      pieceView.scanAt = match.time + 0.12;
      pieceView.aimed = pickaxeTarget()?.piece || null;
    }
    show = pieceView.aimed;
  }
  if (!show && match.time < pieceView.until) show = pieceView.piece;
  if (show && show.broken) show = null;
  ui['piece-hp'].classList.toggle('hidden', !show);
  if (!show) return;
  setText(ui['piece-name'], show.label);
  setText(ui['piece-value'], `${Math.ceil(show.hp)} / ${show.maxHp}`);
  setStyle(ui['piece-bar'], 'width', `${((show.hp / show.maxHp) * 100).toFixed(1)}%`);
  ui['piece-hp'].classList.toggle('mine', !!show.build);
}

export { pieceView, pieceById, applyPieceDamage, setPieceHealth, hitPiece, pickaxeTarget, updatePieceHud };
