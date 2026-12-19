import * as THREE from 'three';
import { scene, camera } from '../engine/scene.js';
import { BUILD_G, BUILD_H, BUILD_COST, MATS_MAX, BUILD_LIMIT, ALL_TILES, BUILD_KINDS, DIRS } from '../config/building.js';
import { builds, buildKeys, buildCols, colKey, allocateBuildId, buildKey, buildFrame, validSpec, createBuild, editBuild, destroyBuild, _bRay, _bPoint, buildRayHit, rampUnder } from './structures.js';
import { buildGeo, tileSpan, BUILD_BOX, tileBoxes } from './geometry.js';
import { clamp } from '../core/math.js';
import { cancelReload, playTone } from '../engine/audio.js';
import { player } from '../match/player.js';
import { match } from '../match/session.js';
import { input } from '../input/state.js';
import { showToast, syncHud } from '../ui/hud.js';
import { cancelUse } from '../gameplay/cancelUse.js';
import { screenCenter, eyeHeight } from '../combat/aim.js';
import { edit } from './editState.js';
import { occluderHit } from '../physics/sight.js';
import { net, isClient, isOnlineHost } from '../network/session.js';
import { broadcast } from '../network/transport.js';

const tmpC = new THREE.Vector3();

let tempBuildSeq = 0;
const placement = { lastBuildAt: -1, lastNoMatsToast: -10 };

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
  if (kind && (match.state !== 'ground' || !player.alive)) return;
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
  if (tempBuildSeq && isClient() && Math.floor(match.time * 2) !== Math.floor((match.time - 1 / 30) * 2)) {
    for (const b of builds.values()) {
      if (b.temp && match.time - b.sentAt > 5) { destroyBuild(b, false); player.mats = Math.min(MATS_MAX, player.mats + BUILD_COST); syncHud(); }
    }
  }
  updateEdit();
  if (!player.build || edit.b) return;
  if (match.state !== 'ground' || !player.alive) { player.build = null; syncHud(); return; }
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
  if (!player.build || match.state !== 'ground' || !player.alive || match.time - placement.lastBuildAt < (held ? 0.09 : 0.03)) return;
  const spec = buildPlan(player.build);
  if (buildKeys.has(buildKey(spec))) return;
  if (player.mats < BUILD_COST) {
    if (match.time - placement.lastNoMatsToast > 1.5) { showToast('NOT ENOUGH MATERIALS · BREAK THINGS WITH THE PICKAXE'); placement.lastNoMatsToast = match.time; playTone(150, 0.05, 0.05, 'square'); }
    return;
  }
  let b;
  if (isClient()) {
    const q = ++tempBuildSeq;
    b = createBuild(spec, -q, net.myId);
    if (b) { b.temp = q; b.sentAt = match.time; net.hostConn?.open && net.hostConn.send({ t: 'bd', ...spec, q }); }
  } else {
    b = createBuild(spec, allocateBuildId(), net.myId || 'me');
    if (b && isOnlineHost()) broadcast({ t: 'bo', id: b.id, ...spec, by: net.myId });
  }
  if (!b) { if (builds.size >= BUILD_LIMIT) showToast('TOO MANY BUILDS STANDING'); return; }
  placement.lastBuildAt = match.time;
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
  if (match.mode === 'versus') return b.owner === who;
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
  if (match.state !== 'ground' || !player.alive || edit.b) return;
  const b = editTarget();
  if (!b) { showToast('AIM AT A BUILD TO EDIT IT'); return; }
  if (!canEdit(b)) { showToast(b.temp ? 'ONE MOMENT…' : "YOU CAN ONLY EDIT YOUR OWN BUILDS"); return; }
  edit.b = b;
  edit.mask = b.mask;
  edit.hover = -1;
  edit.dragTo = null;
  edit.aimWas = input.aimHeld;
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
  if (!builds.has(b.id) || match.state !== 'ground' || !player.alive || Math.hypot(b.cx - player.pos.x, b.cz - player.pos.z) > 15) { closeEdit(); return; }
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
  if (!input.fireHeld) edit.dragTo = null;
  else if (edit.dragTo !== null && edit.hover >= 0) edit.mask = edit.dragTo ? edit.mask | (1 << edit.hover) : edit.mask & ~(1 << edit.hover);
  // right click: everything back
  if (input.aimHeld && !edit.aimWas) edit.mask = 0;
  edit.aimWas = input.aimHeld;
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

export { placement, buildPhase, buildPlan, buildPlanAt, setBuildMode, updateBuildGhost, tryBuild, liftOntoRamp, editAllowed, startEdit, closeEdit, confirmEdit, editClick, receiveBuild };
