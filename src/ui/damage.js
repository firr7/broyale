import * as THREE from 'three';
import { camera } from '../engine/scene.js';
import { ui } from './dom.js';

const dmgPool = Array.from({ length: 28 }, () => {
  const el = document.createElement('div');
  el.className = 'dmg';
  el.style.display = 'none';
  ui['damage-numbers'].append(el);
  return { el, pos: new THREE.Vector3(), life: 0, drift: 0 };
});
let dmgCursor = 0;
const DMG_LIFE = 0.95;
/** Floating number at the hit point: white = health, blue = shield, yellow = headshot. */
function spawnDamageNumber(point, amount, kind = '') {
  const d = dmgPool[dmgCursor++ % dmgPool.length];
  d.pos.copy(point);
  d.pos.y += 0.5;
  d.life = DMG_LIFE;
  d.drift = (Math.random() - 0.5) * 60;
  d.el.className = `dmg ${kind}`;
  d.el.textContent = String(Math.max(1, Math.round(amount)));
  d.el.style.display = '';
}
const dmgVec = new THREE.Vector3();
function updateDamageNumbers(dt) {
  for (const d of dmgPool) {
    if (d.life <= 0) continue;
    d.life -= dt;
    dmgVec.copy(d.pos).project(camera);
    if (d.life <= 0 || dmgVec.z > 1) { d.el.style.display = 'none'; if (d.life <= 0) continue; continue; }
    d.el.style.display = '';
    const t = 1 - d.life / DMG_LIFE;
    const x = (dmgVec.x * 0.5 + 0.5) * innerWidth + d.drift * t;
    const y = (-dmgVec.y * 0.5 + 0.5) * innerHeight - 70 * t;
    const pop = t < 0.12 ? 1.45 - t * 3.75 : 1;
    d.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%) scale(${pop.toFixed(2)})`;
    d.el.style.opacity = t > 0.6 ? ((1 - t) / 0.4).toFixed(2) : '1';
  }
}

export { spawnDamageNumber, updateDamageNumbers };
