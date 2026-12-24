import * as THREE from 'three';
import { makeCharacter, animateCharacter, resetRig, setCharacterVisible } from '../character/avatar.js';
import { DEFAULT_SKINS } from '../character/body.js';
import { OUTFIT_VARIANTS } from '../character/skin.js';
import { squadColors } from '../ui/dom.js';
import { camera } from '../engine/scene.js';
import { approach, clamp } from '../core/math.js';

/* =====================================================================
   Lobby stage: its own little scene, drawn only in the menu.
   A blue low-poly backdrop, you in the middle on a glowing pad and the
   rest of your squad beside you (left, right, further right, like the
   party line-up of other battle royales), a name over every head and a
   "+" on the open pads. The camera fits the line-up into the part of the
   screen the menu panels leave free, on any screen.
   ===================================================================== */

const lobbyScene = new THREE.Scene();
const STAGE_FOV = 40;
const PAD_TOP = 0.24; // feet on the pad
const HEAD_TOP = 3.4; // top of the head above the pad
const TAG_ROOM = 1.0; // room for the name over the head
const PAD_R = 1.12;

// slot 0 is always you; the others in the lobby's order (squad: left, right, further right; versus: up to 8)
const SLOTS = [
  [0, 0], [-2.75, -1.1], [2.75, -1.1], [5.5, -2.2],
  [-5.5, -2.2], [8.25, -3.3], [-8.25, -3.3], [11, -4.4],
];

/* ---------- textures (drawn once, or again when the screen's shape changes) ---------- */
function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function seeded(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

/** The backdrop: deep blue, a soft light behind the squad, low-poly facets and a few skewed light bands. */
function paintBackdrop(ctx, w, h) {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#081443');
  g.addColorStop(0.42, '#1a4bb0');
  g.addColorStop(0.7, '#1c55c4');
  g.addColorStop(1, '#0a1849');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // low-poly facets: a jittered grid split into triangles, each a slightly different blue
  const rnd = seeded(7);
  const cols = 16, rows = Math.max(6, Math.round(cols * h / w));
  const pts = [];
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= cols; c++) {
      const edge = r === 0 || c === 0 || r === rows || c === cols;
      pts.push([(c + (edge ? 0 : (rnd() - 0.5) * 0.8)) * w / cols, (r + (edge ? 0 : (rnd() - 0.5) * 0.8)) * h / rows]);
    }
  }
  const at = (r, c) => pts[r * (cols + 1) + c];
  const tri = (a, b, c) => {
    const light = rnd();
    ctx.fillStyle = light > 0.5 ? `rgba(140, 200, 255, ${(light - 0.5) * 0.16})` : `rgba(4, 10, 40, ${(0.5 - light) * 0.22})`;
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.lineTo(c[0], c[1]);
    ctx.closePath();
    ctx.fill();
  };
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if ((r + c) % 2) { tri(at(r, c), at(r, c + 1), at(r + 1, c)); tri(at(r, c + 1), at(r + 1, c + 1), at(r + 1, c)); }
      else { tri(at(r, c), at(r, c + 1), at(r + 1, c + 1)); tri(at(r, c), at(r + 1, c + 1), at(r + 1, c)); }
    }
  }
  // skewed light bands, like the menu's cards
  ctx.save();
  ctx.translate(w * 0.5, h * 0.5);
  ctx.rotate(-0.38);
  for (const [x, bw, a] of [[-0.42, 0.08, 0.05], [-0.3, 0.025, 0.07], [0.18, 0.13, 0.04], [0.36, 0.03, 0.06]]) {
    ctx.fillStyle = `rgba(160, 215, 255, ${a})`;
    ctx.fillRect(x * w * 1.6, -h * 1.5, bw * w, h * 3);
  }
  ctx.restore();
  // darker top and bottom, so the menu's text and the floor read well
  const v = ctx.createLinearGradient(0, 0, 0, h);
  v.addColorStop(0, 'rgba(4, 10, 40, 0.55)');
  v.addColorStop(0.25, 'rgba(4, 10, 40, 0)');
  v.addColorStop(0.72, 'rgba(4, 10, 40, 0)');
  v.addColorStop(1, 'rgba(4, 10, 40, 0.6)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, w, h);
}

const radial = (stops, size = 256) => canvasTexture(size, size, (ctx, w) => {
  const g = ctx.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
  for (const [t, c] of stops) g.addColorStop(t, c);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, w);
});

const floorTexture = canvasTexture(512, 512, (ctx, w) => {
  const g = ctx.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
  g.addColorStop(0, 'rgba(70, 140, 255, 0.55)');
  g.addColorStop(0.35, 'rgba(36, 86, 200, 0.42)');
  g.addColorStop(1, 'rgba(10, 30, 100, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, w);
  ctx.strokeStyle = 'rgba(150, 205, 255, 0.12)';
  ctx.lineWidth = 2;
  for (const r of [0.12, 0.2, 0.29, 0.38]) { ctx.beginPath(); ctx.arc(w / 2, w / 2, r * w, 0, Math.PI * 2); ctx.stroke(); }
});
const padTexture = radial([[0, 'rgba(255,255,255,0.95)'], [0.55, 'rgba(255,255,255,0.55)'], [0.86, 'rgba(255,255,255,0.9)'], [0.93, 'rgba(255,255,255,0.25)'], [1, 'rgba(255,255,255,0)']]);
const glowTexture = radial([[0, 'rgba(150, 205, 255, 0.55)'], [0.45, 'rgba(90, 150, 255, 0.18)'], [1, 'rgba(60, 120, 255, 0)']]);
const beamTexture = canvasTexture(4, 128, (ctx, w, h) => {
  const g = ctx.createLinearGradient(0, h, 0, 0);
  g.addColorStop(0, 'rgba(255,255,255,0.75)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.22)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
});

let backdropAspect = 0;
function updateBackdrop(aspect) {
  if (Math.abs(aspect - backdropAspect) < 0.04) return;
  backdropAspect = aspect;
  lobbyScene.background?.dispose?.();
  const w = 1024;
  lobbyScene.background = canvasTexture(w, Math.round(clamp(w / aspect, 256, 2048)), paintBackdrop);
}

/* ---------- the stage ---------- */
const floor = new THREE.Mesh(new THREE.CircleGeometry(24, 64), new THREE.MeshBasicMaterial({ map: floorTexture, transparent: true, depthWrite: false }));
floor.rotation.x = -Math.PI / 2;
lobbyScene.add(floor);
const backGlow = new THREE.Mesh(new THREE.PlaneGeometry(34, 20), new THREE.MeshBasicMaterial({ map: glowTexture, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
backGlow.position.set(1.5, 5, -10);
lobbyScene.add(backGlow);

lobbyScene.add(new THREE.HemisphereLight('#c4dcff', '#1c2c66', 1.5));
const keyLight = new THREE.DirectionalLight('#fff1dc', 2.3);
keyLight.position.set(5, 9, 11);
const rim = new THREE.DirectionalLight('#62b4ff', 2.4);
rim.position.set(-7, 7, -9);
lobbyScene.add(keyLight, rim);

const padBase = new THREE.CylinderGeometry(PAD_R - 0.08, PAD_R, PAD_TOP, 40);
const padTop = new THREE.CircleGeometry(PAD_R - 0.1, 40);
const padRing = new THREE.RingGeometry(PAD_R + 0.04, PAD_R + 0.2, 48);
const beamGeometry = new THREE.CylinderGeometry(PAD_R - 0.14, PAD_R + 0.04, 3.8, 40, 1, true);
beamGeometry.translate(0, 1.9 + PAD_TOP, 0);
const baseMaterial = new THREE.MeshStandardMaterial({ color: '#13265f', roughness: 0.45, metalness: 0.35 });

const pads = SLOTS.map(([x, z]) => {
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  const base = new THREE.Mesh(padBase, baseMaterial);
  base.position.y = PAD_TOP / 2;
  const top = new THREE.Mesh(padTop, new THREE.MeshBasicMaterial({ map: padTexture, transparent: true, depthWrite: false }));
  top.rotation.x = -Math.PI / 2;
  top.position.y = PAD_TOP + 0.005;
  const ring = new THREE.Mesh(padRing, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.02;
  const beam = new THREE.Mesh(beamGeometry, new THREE.MeshBasicMaterial({ map: beamTexture, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, blending: THREE.AdditiveBlending }));
  group.add(base, top, ring, beam);
  group.visible = false;
  lobbyScene.add(group);
  return { group, base, top, ring, beam, char: null, key: '', flash: 0 };
});

/* ---------- who stands where ---------- */
const BOT_OUTFITS = DEFAULT_SKINS.slice(1); // (the same outfits the match gives the k-th AI player: see match/actors.js)
const characters = new Map();
function characterFor(look) {
  let char = characters.get(look);
  if (!char) {
    const [kind, k] = look.split(':');
    const n = Number(k) || 0;
    char = kind === 'bot'
      ? makeCharacter(BOT_OUTFITS[n % BOT_OUTFITS.length], ['PICKAXE'], 1 + (n % (OUTFIT_VARIANTS.length - 1)))
      : makeCharacter(DEFAULT_SKINS[0], ['PICKAXE'], 0); // you and the other players (friends wear this outfit in the match too)
    lobbyScene.add(char);
    lobbyScene.add(char.userData.blob);
    char.userData.anim.t = Math.random() * 20;
    characters.set(look, char);
  }
  return char;
}

const stage = { members: [], party: false, versus: false, leader: true, onAdd: null };
/** Called by the lobby whenever it changes: who is in it and what the leader can do. */
function setStageMembers(members, { party, versus, leader, onAdd }) {
  Object.assign(stage, { members, party, versus, leader, onAdd });
}

function slotPlan() {
  const members = stage.members;
  const youIndex = Math.max(0, members.findIndex((m) => m.you));
  const order = stage.party ? [youIndex, ...members.map((_, i) => i).filter((i) => i !== youIndex)] : [youIndex];
  const shown = !stage.party ? 1 : stage.versus ? clamp(members.length + 1, 4, SLOTS.length) : 4;
  let bots = 0, humans = 0;
  const rank = members.map((m) => (m.you ? 0 : m.bot ? bots++ : humans++));
  return Array.from({ length: shown }, (_, s) => {
    const i = order[s];
    const member = i === undefined ? null : members[i] || null;
    return { member, index: i ?? -1, look: !member ? '' : member.you ? 'you' : `${member.bot ? 'bot' : 'human'}:${rank[i]}` };
  });
}

/* ---------- names over the heads, "+" on open pads ---------- */
let tagLayer = null;
const tags = [];
function tagFor(s) {
  if (!tagLayer) {
    tagLayer = document.createElement('div');
    tagLayer.className = 'stage-tags';
    document.getElementById('menu').prepend(tagLayer);
  }
  if (!tags[s]) {
    const el = document.createElement('div');
    el.className = 'stage-tag';
    el.setAttribute('aria-hidden', 'true'); // (the squad list says the same)
    el.innerHTML = '<b><i></i><span></span></b><small></small>';
    const plus = document.createElement('button');
    plus.type = 'button';
    plus.className = 'stage-plus';
    plus.innerHTML = '<span>+</span>';
    plus.addEventListener('click', () => stage.onAdd?.());
    tagLayer.append(el, plus);
    tags[s] = { el, plus, name: el.querySelector('b span'), pip: el.querySelector('b i'), role: el.querySelector('small'), text: '', roleText: '', color: '' };
  }
  return tags[s];
}
const _p = new THREE.Vector3();
function toScreen(x, y, z, w, h) {
  _p.set(x, y, z).project(camera);
  return [(_p.x + 1) * 0.5 * w, (1 - _p.y) * 0.5 * h, _p.z < 1];
}

/* ---------- framing: fit the line-up into the screen space the panels leave free ---------- */
const fitCam = new THREE.PerspectiveCamera(STAGE_FOV, 1, 0.1, 200);
const FORWARD = new THREE.Vector3(0, -Math.sin(0.06), -Math.cos(0.06)); // a touch from above, like a photo of the squad
const RIGHT = new THREE.Vector3(1, 0, 0);
const CAM_UP = new THREE.Vector3().crossVectors(RIGHT, FORWARD).normalize();
const view = { pos: new THREE.Vector3(0, 2, 12), look: new THREE.Vector3(0, 2, 0), ready: false, key: '', covered: false };
const target = { pos: new THREE.Vector3(), look: new THREE.Vector3() };
const _c = new THREE.Vector3();

function freeRects(vw, vh) {
  const rect = (q) => { const el = document.querySelector(q); const r = el?.getBoundingClientRect(); return r && r.width > 0 && r.height > 0 ? r : null; };
  const gap = Math.max(10, vw * 0.012);
  const bar = rect('.lobby-bar');
  const base = { left: gap, right: vw - gap, top: (bar ? bar.bottom : 0) + gap, bottom: vh - gap };
  const panel = rect('.lobby-right');
  if (panel) {
    if (panel.width < vw * 0.6) base.right = Math.min(base.right, panel.left - gap);
    else base.bottom = Math.min(base.bottom, panel.top - gap);
  }
  // each card in the way either pushes the free area's side in or its top down: try both, keep what shows the squad biggest
  const cards = ['.beta-card', '.lobby-news'].map(rect).filter((r) => r && r.bottom > base.top && r.top < base.bottom);
  let rects = [base];
  for (const r of cards) {
    rects = rects.flatMap((f) => {
      if (r.right < f.left || r.left > f.right) return [f];
      const onLeft = r.left + r.right < f.left + f.right;
      const side = onLeft ? { ...f, left: Math.max(f.left, r.right + gap) } : { ...f, right: Math.min(f.right, r.left - gap) };
      return [side, { ...f, top: Math.max(f.top, r.bottom + gap) }];
    });
  }
  const ok = rects.filter((f) => f.right - f.left > 120 && f.bottom - f.top > 110);
  // no room left (a phone held upright with the squad list open): the line-up stays behind the panels, without names
  return ok.length ? ok : [{ left: 0, right: vw, top: 0, bottom: vh, covered: true }];
}

function placeFit(center, d, sx, sy) {
  fitCam.position.copy(center).addScaledVector(FORWARD, -d).addScaledVector(RIGHT, sx).addScaledVector(CAM_UP, sy);
  _c.copy(fitCam.position).add(FORWARD);
  fitCam.lookAt(_c);
  fitCam.updateMatrixWorld();
}
function projectedBox(points, vw, vh) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const p of points) {
    _p.copy(p).project(fitCam);
    const x = (_p.x + 1) * 0.5 * vw, y = (1 - _p.y) * 0.5 * vh;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  return { x0, x1, y0, y1 };
}
const fitPoints = [];
function frame(plan, vw, vh) {
  fitCam.aspect = vw / vh;
  fitCam.fov = STAGE_FOV;
  fitCam.updateProjectionMatrix();
  fitPoints.length = 0;
  const center = new THREE.Vector3();
  plan.forEach((_, s) => {
    const [x, z] = SLOTS[s];
    center.x += x / plan.length;
    center.z += z / plan.length;
    for (const dx of [-PAD_R, PAD_R]) {
      fitPoints.push(new THREE.Vector3(x + dx * 0.75, 0, z + PAD_R + 0.2)); // (the front of the glowing ring)
      fitPoints.push(new THREE.Vector3(x + dx * 0.8, PAD_TOP + HEAD_TOP + TAG_ROOM, z));
    }
  });
  center.y = (PAD_TOP + HEAD_TOP + TAG_ROOM) / 2;
  const f = vh / 2 / Math.tan(THREE.MathUtils.degToRad(STAGE_FOV / 2));
  const minD = (HEAD_TOP / 0.62) * f / vh; // one character never fills more than ~62% of the screen's height
  let best = null;
  for (const free of freeRects(vw, vh)) {
    const fw = (free.right - free.left) * 0.96, fh = (free.bottom - free.top) * 0.96;
    let lo = 3, hi = 80;
    for (let k = 0; k < 22; k++) {
      const d = (lo + hi) / 2;
      placeFit(center, d, 0, 0);
      const b = projectedBox(fitPoints, vw, vh);
      if (b.x1 - b.x0 <= fw && b.y1 - b.y0 <= fh) hi = d; else lo = d;
    }
    const d = Math.max(hi, minD);
    if (!best || d < best.d - 0.01) best = { d, free };
  }
  // shift the camera (not the stage) so the line-up sits in the middle of the free area
  const { d, free } = best;
  view.covered = !!free.covered;
  let sx = 0, sy = 0;
  for (let k = 0; k < 3; k++) {
    placeFit(center, d, sx, sy);
    const b = projectedBox(fitPoints, vw, vh);
    sx += ((b.x0 + b.x1) / 2 - (free.left + free.right) / 2) * d / f;
    sy -= ((b.y0 + b.y1) / 2 - (free.top + free.bottom) / 2) * d / f; // (camera down: the picture moves up)
  }
  placeFit(center, d, sx, sy);
  target.pos.copy(fitCam.position);
  target.look.copy(fitCam.position).addScaledVector(FORWARD, d);
}

/* ---------- every frame in the menu ---------- */
let lastPlan = [];
let reframeAt = 0;
function updateLobbyStage(dt, desiredCamera, cameraLook) {
  const vw = window.innerWidth, vh = window.innerHeight;
  updateBackdrop(vw / vh);
  const plan = slotPlan();
  lastPlan = plan;
  // the panels can move (mode change, squad list growing, resize): measure them a few times a second
  const now = performance.now();
  const key = `${vw}x${vh}:${plan.length}`;
  if (key !== view.key || now >= reframeAt) {
    frame(plan, vw, vh);
    reframeAt = now + 250;
    if (!view.ready) { view.pos.copy(target.pos); view.look.copy(target.look); view.ready = true; }
    view.key = key;
  }
  view.pos.x = approach(view.pos.x, target.pos.x, 5, dt);
  view.pos.y = approach(view.pos.y, target.pos.y, 5, dt);
  view.pos.z = approach(view.pos.z, target.pos.z, 5, dt);
  view.look.x = approach(view.look.x, target.look.x, 5, dt);
  view.look.y = approach(view.look.y, target.look.y, 5, dt);
  view.look.z = approach(view.look.z, target.look.z, 5, dt);
  desiredCamera.copy(view.pos);
  cameraLook.copy(view.look);

  const t = now / 1000;
  pads.forEach((pad, s) => {
    const slot = plan[s];
    pad.group.visible = !!slot;
    if (!slot) { if (pad.char) setCharacterVisible(pad.char, false); pad.char = null; pad.key = ''; return; }
    const [x, z] = SLOTS[s];
    const color = slot.member ? squadColors[slot.index % squadColors.length] : '#7f9cff';
    if (pad.key !== slot.look) {
      // somebody new on this pad: a quick flash of light as they appear
      if (pad.char) setCharacterVisible(pad.char, false);
      pad.char = slot.look ? characterFor(slot.look) : null;
      pad.key = slot.look;
      if (pad.char) {
        // (one look can only stand on one pad)
        pads.forEach((other) => { if (other !== pad && other.char === pad.char) { other.char = null; other.key = ''; } });
        const facing = Math.atan2(-x * 0.5, 14);
        pad.char.position.set(x, PAD_TOP, z);
        resetRig(pad.char, x, z, facing);
        setCharacterVisible(pad.char, true);
        pad.char.scale.setScalar(0.82);
        pad.flash = 1;
      }
    }
    const filled = !!pad.char;
    pad.base.visible = filled;
    pad.top.visible = filled;
    pad.beam.visible = filled;
    pad.top.material.color.set(color);
    pad.beam.material.color.set(color);
    pad.ring.material.color.set(color);
    pad.ring.material.opacity = filled ? 0.9 : 0.35 + Math.sin(t * 2.4 + s) * 0.1;
    pad.flash = Math.max(0, pad.flash - dt * 2.2);
    pad.beam.material.opacity = 0.55 + Math.sin(t * 1.6 + s * 1.3) * 0.06 + pad.flash * 0.9;
    if (filled) {
      const char = pad.char;
      char.scale.setScalar(approach(char.scale.x, 1, 9, dt));
      animateCharacter(char, dt, { facing: Math.atan2(-x * 0.5, 14) + Math.sin(t * 0.4 + s * 1.7) * 0.1, pitch: 0, aim: 0, weapon: 'PICKAXE', reload: -1 });
      const blob = char.userData.blob;
      blob.position.set(x, PAD_TOP + 0.012, z);
      blob.scale.setScalar(1);
    }
  });
  placeTags(plan, vw, vh);
}

function placeTags(plan, vw, vh) {
  for (let s = 0; s < Math.max(plan.length, tags.length); s++) {
    const slot = plan[s];
    if (!slot) { if (tags[s]) { tags[s].el.hidden = true; tags[s].plus.hidden = true; } continue; }
    const tag = tagFor(s);
    const [x, z] = SLOTS[s];
    const member = slot.member;
    tag.el.hidden = !member || view.covered;
    tag.plus.hidden = !!member || !stage.leader || view.covered;
    if (member) {
      const [sx, sy, front] = toScreen(x, PAD_TOP + HEAD_TOP + 0.3, z, vw, vh);
      tag.el.hidden = !front || view.covered;
      tag.el.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -100%)`;
      const name = member.name || 'PLAYER';
      if (tag.text !== name) { tag.name.textContent = name; tag.text = name; }
      const leaderMark = member.host || (stage.leader && member.you && stage.party);
      const role = leaderMark ? '★ LEADER' : member.bot ? (stage.versus ? 'AI OPPONENT' : 'AI TEAMMATE') : member.you ? (stage.party ? 'YOU' : 'READY') : 'FRIEND';
      if (tag.roleText !== role) { tag.role.textContent = role; tag.roleText = role; }
      const color = squadColors[slot.index % squadColors.length];
      if (tag.color !== color) { tag.pip.style.background = color; tag.color = color; }
      tag.el.classList.toggle('you', !!member.you);
      tag.el.classList.toggle('leader', !!leaderMark);
    } else if (!tag.plus.hidden) {
      const [sx, sy] = toScreen(x, PAD_TOP + HEAD_TOP * 0.5, z, vw, vh);
      tag.plus.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -50%)`;
      tag.plus.setAttribute('aria-label', stage.versus ? 'Add an AI opponent' : 'Add an AI teammate');
      tag.plus.title = stage.versus ? 'ADD AI OPPONENT' : 'ADD AI TEAMMATE';
    }
  }
}

/** For the debug hooks: what stands on the stage and where it shows on screen. */
function stageInfo() {
  const vw = window.innerWidth, vh = window.innerHeight;
  if (!lastPlan.length) return [];
  return lastPlan.map((slot, s) => {
    const [x, z] = SLOTS[s];
    const [hx, hy] = toScreen(x, PAD_TOP + HEAD_TOP, z, vw, vh);
    const [fx, fy] = toScreen(x, PAD_TOP, z, vw, vh);
    const tag = tags[s];
    const el = slot.member ? tag?.el : tag?.plus;
    const r = el && !el.hidden ? el.getBoundingClientRect() : null;
    return {
      slot: s, name: slot.member?.name ?? null, you: !!slot.member?.you, bot: !!slot.member?.bot,
      shown: !!pads[s].char && pads[s].char.visible, head: [hx, hy], feet: [fx, fy],
      tag: r ? [r.left, r.top, r.right, r.bottom] : null, covered: view.covered, settled: view.pos.distanceTo(target.pos) < 0.05,
    };
  });
}

export { lobbyScene, setStageMembers, updateLobbyStage, stageInfo, STAGE_FOV };
