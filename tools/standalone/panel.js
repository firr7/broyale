import { installDebugHooks } from '../../src/debug/hooks.js';
import { look } from '../../src/graphics/look/index.js';
import { renderer, settings, applyGraphics } from '../../src/engine/scene.js';
import { resetStorm } from '../../src/match/storm.js';
import { closePause } from '../../src/ui/options.js';
import { bots } from '../../src/match/actors.js';
import { player } from '../../src/match/player.js';
import { damageBot } from '../../src/combat/damage.js';
import { motion } from '../../src/character/avatar.js';
import { openSpot, showInfo, show, startShowcase, stopShowcase, updateShowcase } from './showcase.js';
import { match } from '../../src/match/session.js';

/* The panel of the standalone test page (in Italian, for the owner): old and new graphics, places to look at, quality. */
installDebugHooks();
const g = window.__game;
const face = (dx, dz) => Math.atan2(dx, dz); // looking at a place from an offset
const near = (name, dx, dz, pitch = 0.02) => () => { const p = g.place(name); g.placeAt(p.x + dx, p.z + dz, face(dx, dz), pitch); };
const PLACES = [
  ['Bosco', () => g.placeAt(60, -150, 0.6, 0.02)],
  ['Spiaggia', () => {
    for (let r = 700; r > 300; r -= 2) { const [, y] = g.placeAt(Math.cos(0.6) * r, Math.sin(0.6) * r, 0, -0.08); if (y > -8.6) break; }
    const p = g.playerPos();
    g.placeAt(p[0], p[2], Math.atan2(-Math.cos(1.5), -Math.sin(1.5)), -0.1);
  }],
  ['Controluce', () => g.placeAt(60, -150, Math.atan2(330, -262), 0.33)],
  ['Castello', () => g.gotoHouse(3, 'far')],
  ['Città', near('SKYLINE', 22, 4, 0.05)],
  ['Sorgenti', near('CRYSTAL SPRINGS', 14, 12, -0.12)],
  ['Fonderia', near('OLD FOUNDRY', 40, 38, 0.05)],
  ['Pineta', near('PINEWATCH', 44, 40, 0.03)],
  ['Interno', () => g.gotoHouse(5, 'inside')],
  ['Isola Versus', () => g.placeAt(2575, 330, 2.6, 0.03)],
  ['Tempesta', () => { g.placeAt(60, -150, 0.6, 0.05); g.stormAt(40); }],
];
const EFFECTS = [['nearShadows', 'Ombre nitide'], ['grass', 'Erba'], ['ao', 'Ombre negli angoli'], ['bloom', 'Bagliori'], ['rays', 'Raggi di sole']];

const style = document.createElement('style');
style.textContent = `
#prova{position:fixed;z-index:9999;top:max(8px,env(safe-area-inset-top));left:max(8px,env(safe-area-inset-left));width:236px;max-height:calc(100dvh - 16px);overflow:auto;padding:10px;border-radius:10px;background:rgba(10,16,38,.88);color:#eef3ff;font:600 13px/1.35 system-ui,sans-serif;letter-spacing:0;text-transform:none;user-select:none;-webkit-user-select:none}
#prova.chiuso{width:auto;padding:6px}
#prova.chiuso .corpo{display:none}
#prova header{display:flex;gap:6px;align-items:center}
#prova header button{flex:1}
#prova button{min-height:36px;padding:6px 8px;border:0;border-radius:7px;background:#26325c;color:inherit;font:inherit;cursor:pointer}
#prova button:hover{background:#34437a}
#prova button:focus-visible{outline:2px solid #ffd84a}
#prova button.si{background:#ffd84a;color:#171c30}
#prova .apri{flex:0 0 40px!important}
#prova h2{margin:10px 0 5px;color:#aab8e8;font:600 12px/1.3 system-ui,sans-serif;letter-spacing:0;text-transform:none}
#prova .griglia{display:grid;grid-template-columns:1fr 1fr;gap:5px}
#prova .due{margin-top:6px}
#prova .due .anim{grid-column:1/-1}
#prova.chiuso .due{display:none}
#prova .tre{grid-template-columns:repeat(3,1fr)}
#prova p{margin:8px 0 0;color:#c3cdec;font-weight:500;font-size:12px}
#prova .fps{font-variant-numeric:tabular-nums;color:#fff}`;
document.head.append(style);
const box = document.createElement('div');
box.id = 'prova';
box.innerHTML = `<header><button class="conf"></button><button class="apri" aria-label="Apri o chiudi il pannello">–</button></header>
<div class="griglia due"><button class="anim"></button><button class="vetrina">Vetrina animazioni</button><button class="lento">Rallentatore</button></div>
<div class="corpo"><p class="fps"></p>
<h2>Vai a</h2><div class="griglia luoghi"></div>
<h2>Qualità</h2><div class="griglia tre livelli"></div>
<h2>Effetti</h2><div class="griglia effetti"></div>
<p><b>V</b> grafica prima/dopo · <b>B</b> animazioni prima/dopo · <b>L</b> vetrina · <b>N</b> prossimo luogo · <b>P</b> nasconde il pannello. Clicca sul gioco per giocare, <b>Esc</b> per tornare qui. Andando in un luogo diventi invulnerabile.</p></div>`;
document.body.append(box);
const q = (s) => box.querySelector(s);
for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'touchstart', 'touchmove', 'touchend', 'wheel']) box.addEventListener(type, (e) => e.stopPropagation(), { passive: true });
// a click on the panel leaves the mouse free (a click on the game captures it, as usual) and closes the game menu
const canvas = renderer.domElement, capture = canvas.requestPointerLock;
let freeUntil = 0;
canvas.requestPointerLock = function requestPointerLock(...a) { return performance.now() < freeUntil ? undefined : capture?.apply(this, a); };
const fromPanel = () => { freeUntil = performance.now() + 400; closePause(); };
const button = (parent, text, fn) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.addEventListener('click', () => { fromPanel(); fn(); b.blur(); sync(); }); q(parent).append(b); return b; };

let placeNo = -1, stormMoved = false;
function goTo(i) {
  placeNo = i;
  stopShowcase();
  const go = () => { g.god(true); if (stormMoved) resetStorm(); stormMoved = PLACES[i][0] === 'Tempesta'; PLACES[i][1](); };
  const waitGround = () => (g.state() === 'ground' ? go() : setTimeout(waitGround, 60));
  if (match.state === 'menu' || match.state === 'result') {
    if (match.state === 'result') document.querySelector('#return-button')?.click();
    document.querySelector('#solo-mode')?.click();
    document.querySelector('#play-button').click();
  }
  if (g.state() !== 'ground') { g.land(); waitGround(); } else go();
}
const off = {};
const setEffect = (k) => { if (k in off) delete off[k]; else off[k] = k === 'grass' ? 0 : false; look.set({ off: { ...off } }); };
const toggle = () => look.set({ on: !look.on });
q('.conf').addEventListener('click', (e) => { fromPanel(); toggle(); e.currentTarget.blur(); sync(); });
const toggleMotion = () => { motion.on = !motion.on; };
/** An open, flat spot, then the two characters in front of you. */
function showcase() {
  if (show.on) { stopShowcase(); return; }
  goTo(PLACES.findIndex(([n]) => n === 'Fonderia'));
  const ready = () => {
    if (g.state() !== 'ground') { setTimeout(ready, 80); return; }
    setTimeout(() => { const p = openSpot(); g.placeAt(p.x, p.z, p.yaw, -0.06); startShowcase(); sync(); }, 120);
  };
  ready();
}
for (const [s, fn] of [['.anim', toggleMotion], ['.vetrina', showcase], ['.lento', () => { show.slow = !show.slow; }]]) q(s).addEventListener('click', (e) => { fromPanel(); fn(); e.currentTarget.blur(); sync(); });
q('.apri').addEventListener('click', (e) => { box.classList.toggle('chiuso'); e.currentTarget.blur(); sync(); });
const places = PLACES.map(([name], i) => button('.luoghi', name, () => goTo(i)));
const levels = [['high', 'Alta'], ['balanced', 'Media'], ['fast', 'Veloce']].map(([k, name]) => [k, button('.livelli', name, () => { settings.graphics = k; applyGraphics(); look.set({ level: k }); })]);
const effects = EFFECTS.map(([k, name]) => [k, button('.effetti', name, () => setEffect(k))]);
function sync() {
  q('.conf').textContent = look.on ? 'Grafica: NUOVA' : 'Grafica: ATTUALE';
  q('.conf').classList.toggle('si', look.on);
  q('.apri').textContent = box.classList.contains('chiuso') ? '+' : '–';
  q('.anim').textContent = motion.on ? 'Animazioni: NUOVE' : 'Animazioni: ATTUALI';
  q('.anim').classList.toggle('si', motion.on);
  q('.vetrina').classList.toggle('si', show.on);
  q('.lento').classList.toggle('si', show.slow);
  places.forEach((b, i) => b.classList.toggle('si', i === placeNo));
  for (const [k, b] of levels) b.classList.toggle('si', settings.graphics === k);
  for (const [k, b] of effects) b.classList.toggle('si', look.on && !!look[k]);
}
window.addEventListener('keydown', (e) => {
  if (e.repeat || e.ctrlKey || e.metaKey || /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName)) return;
  const k = e.key.toLowerCase();
  if (k === 'v') toggle();
  else if (k === 'b') toggleMotion();
  else if (k === 'l') showcase();
  else if (k === 'n') goTo((placeNo + 1) % PLACES.length);
  else if (k === 'p') box.classList.toggle('chiuso');
  else return;
  sync();
});
if (matchMedia('(max-width: 900px), (max-height: 500px)').matches) box.classList.add('chiuso');
g.showcase = { show, start: startShowcase, step: updateShowcase, info: showInfo, bots: () => bots, hit: (i, d) => damageBot(bots[i], d, true, player.pos) }; // (for the tests)
let last = performance.now();
let frames = 0, since = performance.now();
(function count() {
  requestAnimationFrame(count);
  frames++;
  const now = performance.now();
  updateShowcase((now - last) / 1000);
  last = now;
  if (show.on && match.state !== 'ground') { stopShowcase(); sync(); }
  if (now - since < 500) return;
  const r = g.renderInfo();
  q('.fps').textContent = `${Math.round((frames * 1000) / (now - since))} FPS · ${Math.round(r.tris / 1000)} mila triangoli`;
  frames = 0;
  since = now;
}());
setTimeout(sync, 0);
sync();
