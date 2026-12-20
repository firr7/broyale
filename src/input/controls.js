import { $ } from '../ui/query.js';
import { camera, renderPixelRatio, renderer, settings } from '../engine/scene.js';
import { keys, input } from './state.js';
import { landEdge } from '../world/terrain.js';
import { BUILD_KINDS } from '../config/building.js';
import { clamp } from '../core/math.js';
import { initAudio } from '../engine/audio.js';
import { matchIsland } from '../match/storm.js';
import { player } from '../match/player.js';
import { match, markers, pitchMin, pitchMax } from '../match/session.js';
import { ui, FULL_MAP } from '../ui/dom.js';
import { tryLock, showToast } from '../ui/hud.js';
import { beginDrop } from '../match/drop.js';
import { startMatch } from '../match/lifecycle.js';
import { toMenu } from '../match/menu.js';
import { selectSlot, cycleSlot, setInventoryOpen } from '../gameplay/inventory.js';
import { inventory } from '../ui/inventory.js';
import { interact, startReload } from '../combat/items.js';
import { setBuildMode, startEdit, closeEdit, confirmEdit } from '../building/controls.js';
import { edit } from '../building/editState.js';
import { tryShoot } from '../combat/weapons.js';
import { toggleCrouch, jump } from '../gameplay/movement.js';
import { fullView, addMarker, removeMarker, clearMarkers, setMapOpen } from '../ui/map.js';
import { squad, joinStatus } from '../network/session.js';
import { inMatch, showPausePage, setPauseOpen, hintsOpen, setHintsOpen } from '../ui/options.js';

/* =====================================================================
   Input
   ===================================================================== */
$('#play-button').addEventListener('click', () => {
  if (match.lobbyMode === 'versus' && squad.members.length < 2) {
    joinStatus('Versus needs an opponent: share your code with a friend or add an AI opponent.', 'warn');
    return;
  }
  startMatch();
});
$('#drop-button').addEventListener('click', () => beginDrop(false));
$('#return-button').addEventListener('click', toMenu);

renderer.domElement.addEventListener('click', () => { if (!input.locked) tryLock(); });
document.addEventListener('pointerlockchange', () => {
  const was = input.locked;
  input.locked = document.pointerLockElement === renderer.domElement;
  // Esc while the mouse is captured: the browser takes that key to release the mouse, so open the game menu here
  if (was && !input.locked && inMatch() && !input.pauseOpen && !input.mapOpen && !inventory.open) setPauseOpen(true);
});
document.addEventListener('pointerlockerror', () => {
  input.lockFailed = true;
  if (match.state !== 'menu') showToast('MOUSE CAPTURE BLOCKED · DRAG TO LOOK, OR USE ARROW KEYS');
});
const lookSensitivity = () => settings.sens * (match.state === 'ground' && player.aiming ? settings.aimSens : 1);
document.addEventListener('mousemove', (event) => {
  if (match.state === 'menu' || input.mapOpen || inventory.open || input.pauseOpen) return;
  // Pointer lock when available; otherwise hold a mouse button and drag.
  if (!input.locked && !input.dragging) return;
  const sensitivity = lookSensitivity();
  player.yaw -= event.movementX * 0.0025 * sensitivity;
  player.pitch = clamp(player.pitch - event.movementY * 0.0018 * sensitivity * (settings.invert ? -1 : 1), pitchMin(), pitchMax());
});
renderer.domElement.addEventListener('contextmenu', (event) => event.preventDefault());
renderer.domElement.addEventListener('wheel', (event) => {
  if (match.state !== 'ground' && match.state !== 'gliding') return;
  if (input.mapOpen || Math.abs(event.deltaY) < 4) return;
  if (edit.b) closeEdit();
  if (player.build) { // in build mode the wheel goes through the pieces
    const at = BUILD_KINDS.indexOf(player.build);
    setBuildMode(BUILD_KINDS[(at + (event.deltaY > 0 ? 1 : 2)) % 3]);
    return;
  }
  cycleSlot(event.deltaY > 0 ? 1 : -1);
}, { passive: true });
for (const el of document.querySelectorAll('#hotbar .slot')) {
  el.addEventListener('pointerdown', (event) => { event.preventDefault(); event.stopPropagation(); selectSlot(Number(el.dataset.slot)); });
}
// Ctrl+W closes a browser tab and can't be blocked by a page: ask before leaving a running match.
window.addEventListener('beforeunload', (event) => {
  if (match.state === 'bus' || match.state === 'gliding' || match.state === 'ground' || match.state === 'spectate') { event.preventDefault(); event.returnValue = ''; }
});
/* ---- game menu (Esc): Resume / Options / Exit game. The match does NOT pause: it is online, and the storm keeps moving. ---- */

renderer.domElement.addEventListener('mousedown', (event) => {
  initAudio();
  input.dragging = true;
  if (event.button === 0) { input.fireHeld = true; if (match.state === 'ground') tryShoot(); }
  if (event.button === 2) input.aimHeld = true;
});
document.addEventListener('mouseup', (event) => {
  input.dragging = false;
  if (event.button === 0) input.fireHeld = false;
  if (event.button === 2) input.aimHeld = false;
});
const BUILD_KEYS = { KeyQ: 'wall', KeyZ: 'floor', KeyX: 'ramp' };
const MODIFIER_KEYS = ['ControlLeft', 'ControlRight', 'MetaLeft', 'MetaRight', 'AltLeft', 'AltRight', 'ShiftLeft', 'ShiftRight'];
document.addEventListener('keydown', (event) => {
  if (event.target && event.target.type === 'range' && event.code !== 'Escape') return; // option sliders
  if (event.target && (event.target.tagName === 'INPUT' && event.target.type !== 'range' || event.target.tagName === 'TEXTAREA')) return;
  // in a match, Ctrl/Alt + a key is a slip of the fingers (crouch + WASD), not a browser shortcut:
  // swallow Ctrl+S (save), Ctrl+D (bookmark), Ctrl+F, Alt+D… (Ctrl+W/T/N can only be blocked in full screen)
  if (match.state !== 'menu' && match.state !== 'result' && (event.ctrlKey || event.metaKey || event.altKey) && !MODIFIER_KEYS.includes(event.code)) event.preventDefault();
  if (match.state !== 'menu' && match.state !== 'result' && ['F1', 'F3', 'F6', 'F7'].includes(event.code)) event.preventDefault();
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)) event.preventDefault();
  if (event.code === 'Tab') {
    // Tab opens the inventory (instead of moving the browser focus)
    event.preventDefault();
    if (!event.repeat && !input.pauseOpen && (match.state === 'ground' || match.state === 'gliding')) setInventoryOpen(!inventory.open);
    return;
  }
  if (event.code === 'Escape') {
    event.preventDefault();
    if (event.repeat) return;
    if (edit.b) closeEdit(); // (leaves the build as it was)
    else if (inventory.open) setInventoryOpen(false);
    else if (input.mapOpen) setMapOpen(false, false);
    else if (input.pauseOpen) {
      if (performance.now() - input.pauseOpenedAt < 300) return; // the same Esc that released the mouse
      if (!$('#pause-opts').classList.contains('hidden')) showPausePage('main');
      else setPauseOpen(false);
    } else if (inMatch()) setPauseOpen(true);
    return;
  }
  if (input.pauseOpen) return; // the match keeps running, but your character takes no input while the menu is open
  if (event.code === 'KeyT' && !event.repeat && inMatch()) { setHintsOpen(!hintsOpen); return; }
  keys.add(event.code);
  if (event.repeat) return;
  if (event.code === 'Space' && match.state === 'bus') beginDrop(false);
  if (event.code === 'Space' && (match.state === 'ground' || match.state === 'gliding')) jump();
  if (event.code === 'KeyE' && !inventory.open) interact();
  if (event.code === 'KeyR') startReload();
  if (event.code === 'KeyG' && !input.mapOpen && !inventory.open) { if (edit.b) confirmEdit(); else startEdit(); } // edit (like Fortnite)
  if (edit.b && (event.code === 'KeyF' || BUILD_KEYS[event.code] || /^Digit[1-5]$/.test(event.code))) closeEdit(); // another tool: edit dropped
  if (event.code === 'KeyF' && !input.mapOpen) selectSlot(-1);
  if (!input.mapOpen && !inventory.open && BUILD_KEYS[event.code]) setBuildMode(BUILD_KEYS[event.code]);
  if (/^Digit[1-5]$/.test(event.code) && !input.mapOpen) selectSlot(Number(event.code.slice(5)) - 1);
  if (event.code === 'ControlLeft' || event.code === 'ControlRight' || event.code === 'KeyC') toggleCrouch();
  if (event.code === 'KeyM') setMapOpen(!input.mapOpen);
});
document.addEventListener('keyup', (event) => keys.delete(event.code));
window.addEventListener('blur', () => { keys.clear(); input.fireHeld = false; input.aimHeld = false; input.dragging = false; });

ui['touch-controls'].querySelectorAll('[data-key]').forEach((button) => {
  const code = `Key${button.dataset.key.toUpperCase()}`;
  button.addEventListener('pointerdown', (event) => { event.preventDefault(); keys.add(code); button.setPointerCapture(event.pointerId); });
  const release = () => keys.delete(code);
  button.addEventListener('pointerup', release);
  button.addEventListener('pointercancel', release);
  button.addEventListener('lostpointercapture', release);
});
$('#touch-fire').addEventListener('pointerdown', (event) => { event.preventDefault(); initAudio(); input.fireHeld = true; tryShoot(); });
for (const type of ['pointerup', 'pointercancel', 'pointerleave']) $('#touch-fire').addEventListener(type, () => { input.fireHeld = false; });
$('#touch-jump').addEventListener('pointerdown', (event) => {
  event.preventDefault();
  if (match.state === 'bus') beginDrop(false);
  else jump();
});
$('#touch-interact').addEventListener('pointerdown', (event) => { event.preventDefault(); interact(); });
$('#touch-reload').addEventListener('pointerdown', (event) => { event.preventDefault(); startReload(); });
// edit: aim at a build, EDIT, tap tiles with FIRE, OK
$('#touch-edit').addEventListener('pointerdown', (event) => {
  event.preventDefault();
  initAudio();
  if (edit.b) confirmEdit(); else startEdit();
});
// build: the button goes wall → floor → ramp → back to your weapon; FIRE places the piece
$('#touch-build').addEventListener('pointerdown', (event) => {
  event.preventDefault();
  initAudio();
  const at = BUILD_KINDS.indexOf(player.build);
  if (at === BUILD_KINDS.length - 1) selectSlot(player.active, true);
  else setBuildMode(BUILD_KINDS[at + 1]);
});
for (const el of ui['build-bar'].children) {
  el.addEventListener('pointerdown', (event) => { event.preventDefault(); event.stopPropagation(); initAudio(); setBuildMode(el.dataset.build); });
}
$('#touch-crouch').addEventListener('pointerdown', (event) => {
  event.preventDefault();
  toggleCrouch();
  $('#touch-crouch').classList.toggle('active', player.crouching);
});
$('#touch-aim').addEventListener('pointerdown', (event) => {
  event.preventDefault();
  input.aimHeld = !input.aimHeld;
  $('#touch-aim').classList.toggle('active', input.aimHeld);
});
ui['map-close'].addEventListener('click', () => setMapOpen(false));
ui['map-clear'].addEventListener('click', clearMarkers);
ui['map-canvas'].parentElement.addEventListener('click', () => { if (!input.mapOpen) setMapOpen(true); });
const mapPoint = (event) => {
  const rect = ui['map-full'].getBoundingClientRect();
  const scale = FULL_MAP / 2 / fullView();
  const x = matchIsland.x + ((event.clientX - rect.left) / rect.width * FULL_MAP - FULL_MAP / 2) / scale;
  const z = matchIsland.z + ((event.clientY - rect.top) / rect.height * FULL_MAP - FULL_MAP / 2) / scale;
  return { x, z, scale, rect };
};
ui['map-full'].addEventListener('click', (event) => {
  const { x, z, scale, rect } = mapPoint(event);
  const grab = 16 / (rect.width / FULL_MAP) / scale;
  const hit = markers.findIndex((marker) => Math.hypot(marker.x - x, marker.z - z) < grab);
  if (hit >= 0) removeMarker(hit);
  else if (landEdge(x, z) <= 1.05) addMarker(x, z);
});
ui['map-full'].addEventListener('contextmenu', (event) => {
  event.preventDefault();
  const { x, z, scale, rect } = mapPoint(event);
  const grab = 22 / (rect.width / FULL_MAP) / scale;
  const hit = markers.findIndex((marker) => Math.hypot(marker.x - x, marker.z - z) < grab);
  if (hit >= 0) removeMarker(hit);
});
// Looking around follows the one finger that started on the game view, whatever the other fingers do (holding the
// arrows to walk or FIRE to shoot): `event.touches` counts every finger on the screen, so it can't be the test.
let lookTouch = null, touchX = 0, touchY = 0;
const findTouch = (list) => { for (const t of list) if (t.identifier === lookTouch) return t; return null; };
renderer.domElement.addEventListener('touchstart', (event) => {
  if (match.state === 'menu' || lookTouch !== null) return;
  const touch = event.changedTouches[0];
  lookTouch = touch.identifier;
  touchX = touch.clientX;
  touchY = touch.clientY;
}, { passive: true });
renderer.domElement.addEventListener('touchmove', (event) => {
  const touch = lookTouch === null ? null : findTouch(event.changedTouches);
  if (!touch || match.state === 'menu') return;
  const sensitivity = lookSensitivity();
  player.yaw -= (touch.clientX - touchX) * 0.004 * sensitivity;
  player.pitch = clamp(player.pitch - (touch.clientY - touchY) * 0.003 * sensitivity * (settings.invert ? -1 : 1), pitchMin(), pitchMax());
  touchX = touch.clientX; touchY = touch.clientY;
}, { passive: true });
const endLook = (event) => { if (findTouch(event.changedTouches)) lookTouch = null; };
renderer.domElement.addEventListener('touchend', endLook);
renderer.domElement.addEventListener('touchcancel', endLook); // (a system gesture took the finger: don't jump on the next touch)

window.addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  renderer.setPixelRatio(renderPixelRatio());
});
