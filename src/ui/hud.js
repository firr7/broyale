import { slotStats } from '../config/arsenal.js';
import { $ } from './query.js';
import { renderer } from '../engine/scene.js';
import { BUILD_COST, BUILD_LABELS } from '../config/building.js';
import { clamp } from '../core/math.js';
import { AMMO_NAMES } from '../config/items.js';
import { bots } from '../match/actors.js';
import { player, activeSlot } from '../match/player.js';
import { match } from '../match/session.js';
import { input } from '../input/state.js';
import { keyName } from '../input/bindings.js';
import { ui, hotbarSlots, setText, itemIcon, setHTML } from './dom.js';
import { inventory, renderInventory } from './inventory.js';
import { editName, gridSize } from '../building/patterns.js';
import { edit } from '../building/editState.js';
import { net } from '../network/session.js';

/* =====================================================================
   HUD helpers
   ===================================================================== */
/** Capture the mouse, if you're playing and no panel is open. */
function tryLock() {
  if (!matchMedia('(pointer: fine)').matches || input.locked || input.mapOpen || inventory.open || input.pauseOpen || match.state === 'menu' || match.state === 'result') return;
  // Esc closed the panel: browsers free the mouse again when that key comes up, so wait for it (see input/controls.js)
  if (input.escHeld) { input.lockAfterEsc = true; return; }
  try { renderer.domElement.requestPointerLock?.()?.catch?.(() => {}); } catch { /* not allowed here: 'pointerlockerror' says so */ }
}
/** Let go of the mouse for a panel of ours (when the browser does it by itself, it was Esc: the game menu opens). */
function freeMouse() {
  if (input.locked) input.freed = true;
  document.exitPointerLock?.();
}
function showToast(message) {
  ui.toast.textContent = message;
  ui.toast.classList.add('visible');
  match.toastTimer = 2.1;
}
function updatePhase(label, subtitle) {
  setText(ui['phase-label'], label);
  setText(ui['phase-subtitle'], subtitle);
  // no hints up there any more: only who you're watching, once you're out
  const show = label === 'ELIMINATED';
  ui['phase-label'].classList.toggle('hidden', !show);
  ui['phase-subtitle'].classList.toggle('hidden', !show);
}
const formatClock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
function countAlive() {
  let n = player.alive ? 1 : 0;
  for (const rec of net.remote.values()) if (rec.alive && !rec.left) n++;
  for (const bot of bots) if (bot.status !== 'dead') n++;
  return n;
}
const editTips = {
  wall: 'Window · middle tile   Door · bottom pair   Arch · bottom 2×2',
  floor: 'Remove a corner, two adjacent quarters or three quarters',
  ramp: 'Remove one or two full lanes along the slope',
};
let guideType, guideMask;
export function syncEditGuide() {
  const { type } = edit.b;
  if (guideType === type && guideMask === edit.mask) return;
  guideType = type;
  guideMask = edit.mask;
  const name = editName(type, edit.mask), n = gridSize(type);
  setText(ui['edit-pattern'], `${n}×${n}  ·  ${name || 'INVALID PATTERN'}`);
  setText(ui['edit-tip'], editTips[type]);
  ui['edit-guide'].classList.toggle('invalid', !name);
}

const finePointer = matchMedia('(pointer: fine)');
const press = () => (finePointer.matches ? keyName('fire') : 'FIRE'); // (on touch screens the FIRE button does it)

function syncHud() {
  const weapon = player.stats;
  ui['health-bar'].style.width = `${player.health}%`;
  setText(ui['health-value'], String(Math.ceil(player.health)));
  ui['shield-bar'].style.width = `${clamp(player.shield, 0, 100)}%`;
  setText(ui['shield-value'], String(Math.ceil(player.shield)));
  setText(ui['elimination-count'], String(player.eliminations));
  setText(ui['ammo-count'], weapon.melee ? 'MELEE'
    : weapon.consumable ? (player.using ? `${weapon.label}…` : `×${activeSlot().count} · ${press()} TO USE · ${weapon.kind === 'shield' ? `+${weapon.amount} SHIELD` : `+${weapon.amount} HP`}${weapon.cap < 100 ? ` (MAX ${weapon.cap})` : ''}`)
      : player.reloading ? 'RELOADING…' : `${player.ammo} / ${player.reserve} ${AMMO_NAMES[weapon.ammo]}`);
  setText(ui['weapon-name'], edit.b ? `EDIT · ${edit.b.label}` : player.build ? `BUILD · ${BUILD_LABELS[player.build]}` : player.weapon);
  if (edit.b) {
    syncEditGuide();
    setText(ui['ammo-count'], !finePointer.matches ? 'FIRE · OK' : `${keyName('edit')} CONFIRM · ${keyName('aim')} RESET`);
  } else if (player.build) setText(ui['ammo-count'], `${BUILD_COST} MATS · ${press()} TO PLACE`);
  setHTML(ui['weapon-glyph'], itemIcon(weapon));
  setText(ui['mats-count'], String(player.mats));
  ui['mats-count'].parentElement.classList.toggle('low', player.mats < BUILD_COST);
  for (const el of ui['build-bar'].children) el.classList.toggle('active', el.dataset.build === player.build);
  $('#touch-build').classList.toggle('active', !!player.build);
  $('#touch-edit').classList.toggle('active', !!edit.b);
  setText($('#touch-edit'), edit.b ? 'OK' : 'EDIT');
  ui.hud.classList.toggle('editing', !!edit.b);
  setText($('#touch-build'), player.build ? BUILD_LABELS[player.build] : 'BUILD');
  ui.hud.classList.toggle('building', !!player.build);
  for (const el of hotbarSlots) {
    const index = Number(el.dataset.slot);
    const item = index < 0 ? { name: 'PICKAXE' } : player.slots[index];
    const info = item && slotStats(item);
    el.classList.toggle('active', index === player.active && !player.build);
    el.classList.toggle('empty', !item);
    el.dataset.rarity = info ? info.rarity : '';
    el.title = item ? (info.ammo ? info.rarity.toUpperCase() + ' ' : '') + item.name : `Slot ${index + 1} (empty)`;
    setHTML(el.querySelector('.glyph'), itemIcon(info));
    const small = el.querySelector('small');
    if (small) setText(small, !info || info.melee ? '' : info.consumable ? `×${item.count}` : String(item.ammo));
    el.classList.toggle('consumable', !!(info && info.consumable));
  }
  match.aliveCount = countAlive();
  setText(ui['players-alive'], String(match.aliveCount));
  if (inventory.open) renderInventory();
}

/**
 * The touch AIM and CRCH buttons light up while aiming / crouching. Aiming and crouching are also switched off elsewhere
 * (inventory, map, options, a new match), so the buttons follow the state instead of only their own taps.
 */
const touchToggles = [];
function syncTouchToggles() {
  if (!touchToggles.length) touchToggles.push([document.getElementById('touch-aim'), () => input.aimHeld, null], [document.getElementById('touch-crouch'), () => player.crouching, null]);
  for (const t of touchToggles) {
    const on = !!t[1]();
    if (t[2] !== on) { t[0].classList.toggle('active', on); t[2] = on; }
  }
}

export { tryLock, freeMouse, showToast, updatePhase, formatClock, countAlive, syncHud, syncTouchToggles };
