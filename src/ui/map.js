import * as THREE from 'three';
import { scene, camera } from '../engine/scene.js';
import { districts } from '../config/districts.js';
import { ISLANDS, locations, terrainY } from '../world/terrain.js';
import { groundAt } from '../world/ground.js';
import { broadTrunks, pineTrunks } from '../world/nature.js';
import { houses } from '../world/buildings.js';
import { chests, chestGrid } from '../world/chests.js';
import { TAU } from '../core/math.js';
import { playTone } from '../engine/audio.js';
import { matchIsland, storm } from '../match/storm.js';
import { bus, bots } from '../match/actors.js';
import { player } from '../match/player.js';
import { match, busRoute, markers } from '../match/session.js';
import { input } from '../input/state.js';
import { ui, mapCtx, fullMapCtx, FULL_MAP, squadColors } from './dom.js';
import { tryLock } from './hud.js';
import { net } from '../network/session.js';
import { STATE_CODES } from '../network/protocol.js';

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

/* =====================================================================
   Mini-map
   ===================================================================== */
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
  // Canopies are baked once into the cached island, never traced per frame.
  if (!full) {
    const matrix = new THREE.Matrix4();
    for (const trees of [broadTrunks, pineTrunks]) {
      for (let i = 0; i < trees.count; i++) {
        trees.getMatrixAt(i, matrix);
        const x = X(matrix.elements[12]), z = Z(matrix.elements[14]);
        const r = 3.6 * sc * matrix.getMaxScaleOnAxis();
        if (x < -r || z < -r || x > size + r || z > size + r) continue;
        ctx.fillStyle = 'rgba(24,49,44,.48)';
        ctx.beginPath(); ctx.arc(x + r * 0.35, z + r * 0.55, r, 0, TAU); ctx.fill();
        ctx.fillStyle = trees === pineTrunks ? '#315e46' : '#4e7943';
        ctx.beginPath(); ctx.arc(x, z, r, 0, TAU); ctx.fill();
        ctx.fillStyle = 'rgba(194,225,122,.3)';
        ctx.beginPath(); ctx.arc(x - r * 0.25, z - r * 0.25, r * 0.58, 0, TAU); ctx.fill();
      }
    }
  }
  // themed ground: wheat fields, quarry gravel, plazas
  for (const place of locations) {
    if (place.island !== isl.id) continue;
    const x = X(place.x), z = Z(place.z);
    const district = districts[place.name];
    const radius = (place.padInner || 46) * sc * 1.65;
    const ground = ctx.createRadialGradient(x, z, 0, x, z, radius);
    ground.addColorStop(0, district.soil);
    ground.addColorStop(0.58, district.soil + 'cc');
    ground.addColorStop(1, district.soil + '00');
    ctx.fillStyle = ground;
    ctx.fillRect(x - radius, z - radius, radius * 2, radius * 2);
    for (const road of place.roads || []) {
      ctx.save();
      ctx.translate(X(road.x), Z(road.z));
      ctx.rotate(road.angle);
      ctx.fillStyle = '#6d6f72';
      ctx.fillRect((-road.len / 2) * sc, (-road.wid / 2) * sc, road.len * sc, road.wid * sc);
      ctx.restore();
    }
    ctx.fillStyle = district.path;
    ctx.beginPath();
    ctx.arc(X(place.landmarkX), Z(place.landmarkZ), (place.theme === 'springs' ? 12 : 8) * sc, 0, TAU);
    ctx.fill();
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
  const focus = full ? null : (match.state === 'bus' && bus.visible ? bus.position : player.pos);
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
  const chestSize = 5 * u;
  const drawChest = (chest) => {
    if (chest.opened) return;
    ctx.fillRect(X(chest.position.x) - chestSize / 2, Z(chest.position.z) - chestSize / 2, chestSize, chestSize);
  };
  if (full) chests.forEach(drawChest);
  else chestGrid.forEachNearbyPoint(fx, fz, view + chestSize / (2 * sc), drawChest);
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
    // Keep the centre arrow clear when passing through a named location.
    if (!full && Math.abs(x - c) < w / 2 + 16 * u && Math.abs(z - c) < 30 * u) z = c - 30 * u;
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
    if (match.mode === 'versus' && match.state !== 'spectate') break;
    if (!rec.alive || rec.left || !rec.seen || (rec.s !== STATE_CODES.gliding && rec.s !== STATE_CODES.ground)) continue;
    ctx.fillStyle = squadColors[rec.color];
    ctx.strokeStyle = '#101812';
    ctx.lineWidth = 2 * u;
    ctx.beginPath(); ctx.arc(X(rec.view.x), Z(rec.view.z), 7 * u, 0, TAU); ctx.fill(); ctx.stroke();
  }
  if (match.state !== 'bus' && match.state !== 'spectate') {
    ctx.save();
    ctx.translate(X(player.pos.x), Z(player.pos.z));
    ctx.rotate(Math.atan2(-Math.cos(player.yaw), -Math.sin(player.yaw)));
    const a = (full ? 2.3 : 2.7) * u;
    ctx.fillStyle = full ? '#d7f47d' : '#fff';
    ctx.strokeStyle = '#101812';
    ctx.lineWidth = 1.6 * u;
    ctx.beginPath(); ctx.moveTo(6 * a, 0); ctx.lineTo(-4 * a, 4 * a); ctx.lineTo(-2 * a, 0); ctx.lineTo(-4 * a, -4 * a); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
  }
}
const drawMap = () => renderMap(mapCtx, ui['map-canvas'].width, false);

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
  if (match.state === 'menu') return;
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
  if (open && !(match.state === 'bus' || match.state === 'gliding' || match.state === 'ground')) return;
  input.mapOpen = open;
  ui['map-overlay'].classList.toggle('hidden', !open);
  if (open) {
    document.exitPointerLock?.();
    input.fireHeld = false;
    input.aimHeld = false;
    renderMap(fullMapCtx, FULL_MAP, true);
  } else if (relock) tryLock();
}

export { fullView, renderMap, drawMap, addMarker, removeMarker, clearMarkers, updateWaypoints, setMapOpen };
