import * as THREE from 'three';
import { camera } from '../engine/scene.js';
import { playTone } from '../engine/audio.js';
import { player } from '../match/player.js';
import { splitHit, bearing } from '../combat/feedback.js';
import { ui } from './dom.js';

function overlay(className) {
  const el = document.createElement('div');
  el.className = className;
  el.style.display = 'none';
  ui['damage-numbers'].append(el);
  return el;
}
const pool = Array.from({ length: 28 }, () => ({ el: overlay('dmg'), pos: new THREE.Vector3(), life: 0 }));
const directions = Array.from({ length: 5 }, () => ({ el: overlay('hit-arc'), angle: 0, life: 0 }));
const LIFE = 0.92;
let cursor = 0;

export function resetFeedback() {
  for (const d of [...pool, ...directions]) {
    d.life = 0;
    d.el.style.display = 'none';
  }
  ui['damage-flash'].classList.remove('flash', 'shattered');
}

export function indicateHit(origin, source, shield) {
  const angle = bearing(origin, source);
  // Refresh nearby hits in a burst while keeping separate shooters visible.
  const d = directions.find(a => a.life > 0 && Math.cos(a.angle - angle) > 0.94)
    || directions.reduce((a, b) => a.life < b.life ? a : b);
  d.angle = angle;
  d.life = 1.15;
  d.el.classList.toggle('protected', shield);
  d.el.style.display = '';
}

export function shieldBreak(point) {
  if (point) spawnDamageNumber(point, 0, 'crack');
  else ui['damage-flash'].classList.add('shattered');
  const pitch = point ? 1 : 0.77;
  for (const [i, hz] of [2450, 1680, 3020, 830].entries()) {
    playTone(hz * pitch, 0.09 + i * 0.04, 0.075, 'triangle', i * 0.023);
  }
}

export function showHit(point, target, amount, head) {
  const { absorbed, lost, broken } = splitHit(amount, target.shield || 0, target.health);
  if (absorbed) spawnDamageNumber(point, absorbed, head ? 'shield head' : 'shield', lost ? -1 : 0);
  if (lost) spawnDamageNumber(point, lost, head ? 'health head' : 'health', absorbed ? 1 : 0);
  if (broken) shieldBreak(point);
}

export function spawnDamageNumber(point, amount, kind = '', lane = 0) {
  const d = pool[cursor++ % pool.length];
  d.pos.copy(point);
  d.pos.y += 0.5;
  d.life = LIFE;
  d.crack = kind === 'crack';
  d.offset = lane * 40;
  d.drift = d.crack ? 0 : (lane || (cursor % 2 ? 1 : -1)) * 28;
  d.el.className = `dmg ${kind}`;
  d.el.textContent = d.crack ? 'SHIELD BREAK' : String(Math.max(1, Math.round(amount)));
  d.el.style.display = '';
}

const projected = new THREE.Vector3();
export function updateDamageNumbers(dt) {
  for (const d of directions) {
    if (d.life <= 0) continue;
    d.life -= dt;
    if (d.life <= 0) { d.el.style.display = 'none'; continue; }
    d.el.style.transform = `translate(-50%, -50%) rotate(${d.angle + player.yaw}rad)`;
    d.el.style.opacity = Math.min(1, d.life * 2.4);
  }
  for (const d of pool) {
    if (d.life <= 0) continue;
    d.life -= dt;
    projected.copy(d.pos).project(camera);
    if (d.life <= 0 || Math.abs(projected.z) > 1) { d.el.style.display = 'none'; continue; }
    d.el.style.display = '';
    const t = 1 - d.life / LIFE;
    const x = (projected.x * 0.5 + 0.5) * innerWidth + d.offset + d.drift * t;
    const y = (-projected.y * 0.5 + 0.5) * innerHeight - 80 * t * (1.7 - 0.7 * t) + (d.crack ? 17 : -22);
    const pop = 1 + (d.crack ? 0.18 : 0.42) * Math.max(0, 1 - t * 7);
    d.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%) scale(${pop.toFixed(2)})`;
    d.el.style.opacity = Math.min(1, (1 - t) / 0.35);
  }
}
