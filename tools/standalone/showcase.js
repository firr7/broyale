import * as THREE from 'three';
import { makeCharacter, setCharacterVisible, resetRig, animateCharacter, placeBlob, fireFx, flinch, collapse, isFalling, muzzleWorld } from '../../src/character/avatar.js';
import { DEFAULT_SKINS } from '../../src/character/body.js';
import { WEAPONS } from '../../src/config/items.js';
import { scene, camera } from '../../src/engine/scene.js';
import { groundAt } from '../../src/world/ground.js';
import { player } from '../../src/match/player.js';
import { playerMesh } from '../../src/match/actors.js';
import { collGrid, cellKey, COLL_CELL } from '../../src/physics/colliders.js';
import { coastRadius, terrainY } from '../../src/world/terrain.js';

/* Two characters in front of you doing the same things: one moves the old way, one the new way. */
const RUN = 6.5; // metres left and right of the middle
const lane = (speed, extra = {}) => ({ speed, time: extra.time || 4.2, ...extra });
const ACTS = [
  ['Fermo', { speed: 0, time: 4, o: () => ({}) }],
  ['Cammina mirando', lane(6.8, { o: () => ({ aim: 1 }) })],
  ['Corre', lane(11)],
  ['Scatta', lane(16, { o: () => ({ sprint: true }) })],
  ['Di lato', lane(11, { face: 'camera' })],
  ['All’indietro', lane(11, { face: 'back' })],
  ['Accovacciato', lane(5.5, { o: () => ({ crouch: true }) })],
  ['Salta sul posto', { speed: 0, time: 3.4, jump: 1.7 }],
  ['Salta correndo', lane(11, { jump: 1.45, time: 4.4 })],
  ['Spara', { speed: 0, time: 3, fire: 0.13, o: () => ({ aim: 1, firing: true }) }],
  ['Ricarica', { speed: 0, time: 2.6, o: (t) => ({ reload: t > 0.3 && t < 2.2 ? (t - 0.3) / 1.9 : -1 }) }],
  ['Piccone', { speed: 0, time: 3, weapon: 'PICKAXE', o: (t) => ({ swing: (t * 2) % 1 }) }],
  ['Colpito', { speed: 0, time: 3.2, hits: [0.5, 1.1, 1.7, 2.3], o: () => ({ aim: 1 }) }],
  ['Eliminato', { speed: 0, time: 3.4, die: 0.5 }],
];
const show = { on: false, slow: false, act: 0, locked: false };
let pair = null, t = 0, origin = null, right = null, forth = null, label = null;
const tags = [];
function build() {
  pair = [true, false].map((old) => {
    const c = makeCharacter(DEFAULT_SKINS[0], ['RANGER AR', 'PICKAXE'], old ? 1 : 0);
    c.userData.oldMotion = old;
    scene.add(c);
    const tag = document.createElement('div');
    tag.textContent = old ? 'ATTUALE' : 'NUOVA';
    tag.style.cssText = `position:fixed;top:0;left:0;z-index:9998;padding:3px 9px;border-radius:6px;font:700 13px system-ui,sans-serif;pointer-events:none;background:${old ? '#26325c' : '#ffd84a'};color:${old ? '#fff' : '#171c30'}`;
    document.body.append(tag);
    tags.push(tag);
    return c;
  });
  label = document.createElement('div');
  label.style.cssText = 'position:fixed;left:50%;bottom:9%;transform:translateX(-50%);z-index:9998;padding:6px 16px;border-radius:8px;background:rgba(10,16,38,.85);color:#fff;font:700 20px system-ui,sans-serif;pointer-events:none';
  document.body.append(label);
}
function begin() {
  t = 0;
  const [name] = ACTS[show.act];
  label.textContent = name;
  pair.forEach((c, i) => {
    const s = c.userData.show = { x: ACTS[show.act][1].speed ? (i ? -RUN : RUN) * 0.9 : i ? 1.9 : -1.9, dir: i ? 1 : -1, jump: 0, v: 0, y: 0, shot: 0, hit: 0 };
    setCharacterVisible(c, false);
    const [x, y, z] = at(s, i);
    c.position.set(x, y, z);
    setCharacterVisible(c, true);
    resetRig(c, x, z, facing(ACTS[show.act][1], s));
  });
}
const depth = (i) => (ACTS[show.act][1].speed ? (i ? 2.5 : 6) : 0.5);
function at(s, i) {
  const x = origin.x + forth.x * depth(i) + right.x * s.x, z = origin.z + forth.z * depth(i) + right.z * s.x;
  return [x, groundAt(x, z, origin.y + 6), z];
}
function facing(a, s) {
  const to = Math.atan2(right.x * s.dir, right.z * s.dir), cam = Math.atan2(-forth.x, -forth.z);
  return a.face === 'camera' ? cam : a.face === 'back' ? to + Math.PI : a.speed ? to : cam + 0.6;
}
/** Your own character steps out of the picture (the game keeps moving it as usual). */
function hidePlayer(on) {
  const all = [playerMesh, playerMesh.userData.blob].filter(Boolean);
  for (const o of all) o.traverse((c) => (on ? c.layers.disable(0) : c.layers.enable(0)));
}
function startShowcase(act = -1) {
  if (!pair) build();
  show.on = true;
  show.locked = act >= 0;
  show.act = Math.max(act, 0);
  hidePlayer(true);
  origin = player.pos.clone();
  forth = new THREE.Vector3(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
  right = new THREE.Vector3(Math.cos(player.yaw), 0, -Math.sin(player.yaw));
  begin();
}
function stopShowcase() {
  hidePlayer(false);
  show.on = false;
  if (!pair) return;
  pair.forEach((c) => setCharacterVisible(c, false));
  [...tags, label].forEach((e) => { e.style.display = 'none'; });
}
/** The flattest clearing around: nothing solid in front of the camera or right behind it. */
let clearing = null;
function openSpot() {
  if (clearing) return clearing;
  let best = Infinity;
  const yaw = 0.6, f = [-Math.sin(yaw), -Math.cos(yaw)], r = [Math.cos(yaw), -Math.sin(yaw)];
  const solidNear = (x, z, gap) => {
    const ix = Math.floor(x / COLL_CELL), iz = Math.floor(z / COLL_CELL);
    for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) for (const c of collGrid.get(cellKey(ix + i, iz + k)) || []) if (Math.hypot(c.x - x, c.z - z) < gap + (c.r || Math.hypot(c.hx, c.hz))) return true;
    return false;
  };
  for (let gx = -420; gx <= 420; gx += 14) for (let gz = -420; gz <= 420; gz += 14) {
    if (Math.hypot(gx, gz) > coastRadius(Math.atan2(gz, gx)) * 0.72) continue;
    const y = terrainY(gx, gz);
    let bad = 0;
    for (let d = -9; d <= 27 && bad < best; d += 6) for (let s = -12; s <= 12; s += 6) {
      const x = gx + f[0] * d + r[0] * s, z = gz + f[1] * d + r[1] * s;
      if (solidNear(x, z, 4)) { bad = Infinity; break; }
      bad += Math.abs(terrainY(x, z) - y);
    }
    if (bad < best) { best = bad; clearing = { x: gx, z: gz, yaw }; }
  }
  return clearing;
}
const _p = new THREE.Vector3();
function updateShowcase(real) {
  if (!show.on) return;
  const dt = Math.min(real, 0.05) * (show.slow ? 0.25 : 1), [, a] = ACTS[show.act];
  t += dt;
  if (t > a.time) { if (!show.locked) show.act = (show.act + 1) % ACTS.length; begin(); return; }
  label.style.display = '';
  pair.forEach((c, i) => {
    const s = c.userData.show, old = c.userData.oldMotion, gone = a.die && t > a.die;
    if (gone && !s.dead) { s.dead = true; if (old || !collapse(c, { x: forth.x, z: forth.z }, groundAt)) setCharacterVisible(c, false); }
    if (!s.dead) {
      if (a.speed) {
        s.x += s.dir * a.speed * dt;
        if (Math.abs(s.x) > RUN && Math.sign(s.x) === s.dir) s.dir *= -1;
      }
      if (a.jump && t % a.jump > a.jump - 0.9 && !s.up) { s.up = true; s.v = 9.5; }
      if (s.up) { s.v -= 24 * dt; s.y += s.v * dt; if (s.y <= 0) { s.y = 0; s.up = false; } }
      const [x, y, z] = at(s, i);
      c.position.set(x, y + s.y, z);
      if (a.fire && t > 0.5 && t < 2.4 && t - s.shot > a.fire) { s.shot = t; fireFx(c, 1); }
      if (a.hits && t > (a.hits[s.hit] ?? 99)) { s.hit++; flinch(c, s.hit % 2 ? forth : right, 1); }
      animateCharacter(c, dt, { facing: facing(a, s), pitch: 0, aim: 0, weapon: a.weapon && WEAPONS[a.weapon] ? a.weapon : 'RANGER AR', reload: -1, airborne: !!s.up, ground: groundAt, ...(a.o ? a.o(t) : {}) });
      placeBlob(c, x, z, y + s.y);
    }
    _p.set(c.position.x, c.position.y + 3.9, c.position.z).project(camera);
    tags[i].style.display = _p.z < 1 && (c.visible || isFalling(c)) ? '' : 'none';
    tags[i].style.transform = `translate(${((_p.x + 1) / 2) * innerWidth}px,${((1 - _p.y) / 2) * innerHeight}px) translate(-50%,-100%)`;
  });
}
/** (for the tests) Where the gun points against where it should, in degrees. */
const showInfo = () => pair.map((c) => {
  const m = muzzleWorld(c, 'RANGER AR', new THREE.Vector3()), q = c.userData.rig.mount.getWorldQuaternion(new THREE.Quaternion()), d = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
  const want = facing(ACTS[show.act][1], c.userData.show), deg = (r) => Math.round((Math.atan2(Math.sin(r), Math.cos(r)) * 180) / Math.PI);
  return { old: !!c.userData.oldMotion, gun: deg(Math.atan2(d.x, d.z) - want), body: deg(c.rotation.y - want), muzzle: m && [+(m.x - c.position.x).toFixed(2), +(m.y - c.position.y).toFixed(2), +(m.z - c.position.z).toFixed(2)] };
});
export { showInfo, openSpot, show, ACTS, startShowcase, stopShowcase, updateShowcase };
