import * as THREE from 'three';
import { scene } from '../engine/scene.js';
import { MAX_COAST, ISLANDS, landEdge } from '../world/terrain.js';
import { TAU, clamp, lerp } from '../core/math.js';
import { stormPhases, arenaPhases } from '../config/storm.js';
import { bus } from './actors.js';
import { match } from './session.js';
import { ui, setText, setStyle } from '../ui/dom.js';
import { showToast, formatClock } from '../ui/hud.js';

/* =====================================================================
   Storm: zone data + visuals
   ===================================================================== */
const STORM_START = MAX_COAST * 1.2;
/* Which island this match is on: the big one, or the Versus arena (own storm, own vehicle). */
let matchIsland = ISLANDS.main;

let activePhases = stormPhases;
let stormStart = STORM_START;
/** Storm, vehicle and route settings for the island the next match is on. */
function setMatchIsland(isl) {
  matchIsland = isl;
  const arena = isl === ISLANDS.arena;
  activePhases = arena ? arenaPhases : stormPhases;
  stormStart = arena ? isl.max * 1.35 : STORM_START;
  match.busLength = arena ? 26 : 66;
  match.busAltitude = arena ? 210 : 320; // way up (like Fortnite): you skydive most of the way down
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
  new THREE.MeshBasicMaterial({ map: stormTexture, color: '#9a5cff', transparent: true, opacity: 0.55, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false, fog: true }),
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
  new THREE.MeshBasicMaterial({ map: makeGlowTexture(), color: '#ffffff', transparent: true, opacity: 0.4, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false, fog: false }),
);
nextZoneRing.position.y = 25;
nextZoneRing.visible = false;
scene.add(nextZoneRing);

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
   Storm
   ===================================================================== */
/** What the storm is about to do, when its stage changes (online, guests get the stage from the host: sync.js). */
function stormNews() {
  if (storm.stage === 'shrink') showToast('THE STORM IS CLOSING IN');
  else if (storm.stage === 'wait' && storm.index > 0) showToast('NEW SAFE ZONE MARKED ON THE MAP');
}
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
      stormNews();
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
        stormNews();
      }
    }
  }
}

function updateStormHud() {
  const total = activePhases.length;
  const phase = activePhases[Math.min(storm.index, total - 1)];
  setText(ui['storm-phase'], `PHASE ${Math.min(storm.index + 1, total)}/${total}`);
  let label, time, progress;
  if (storm.stage === 'wait') { label = 'STORM CLOSES IN'; time = formatClock(Math.ceil(storm.remaining)); progress = storm.stageTime / phase.wait; }
  else if (storm.stage === 'shrink') { label = 'STORM SHRINKING'; time = formatClock(Math.ceil(storm.remaining)); progress = storm.stageTime / phase.shrink; }
  else { label = 'FINAL ZONE'; time = '—'; progress = 1; }
  const seconds = Math.ceil(storm.remaining);
  const countdown = storm.stage === 'wait' && seconds > 0 && seconds <= 5;
  ui['storm-countdown'].classList.toggle('hidden', !countdown);
  if (countdown) setText(ui['storm-seconds'], seconds + 's');
  setText(ui['storm-label'], label);
  setText(ui['storm-time'], time);
  setText(ui['map-storm-time'], time);
  setStyle(ui['storm-progress'], 'width', `${(clamp(progress, 0, 1) * 100).toFixed(1)}%`);
  ui['storm-panel'].classList.toggle('shrinking', storm.stage === 'shrink');
  setText(ui['storm-detail'], storm.stage === 'final' ? `RADIUS ${Math.round(storm.radius)} M · ${storm.damage} DMG/S` : `NEXT ZONE ${Math.round(storm.nextRadius)} M · ${storm.damage} DMG/S`);
}

export { matchIsland, setMatchIsland, storm, stormTexture, stormWall, nextZoneRing, resetStorm, inCircle, outsideStorm, stormNews, updateStorm, updateStormHud };
