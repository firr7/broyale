import { $ } from '../ui/query.js';
import { camera, renderPixelRatio, renderer, settings } from '../engine/scene.js';
import { keys, input, isDown, press, release } from './state.js';
import { actionFor, onBindingsChange } from './bindings.js';
import { wheelStepper } from './wheel.js';
import { landEdge } from '../world/terrain.js';
import { BUILD_KINDS } from '../config/building.js';
import { clamp } from '../core/math.js';
import { initAudio } from '../engine/audio.js';
import { matchIsland } from '../match/storm.js';
import { player } from '../match/player.js';
import { match, markers, pitchMin, pitchMax } from '../match/session.js';
import { ui, FULL_MAP } from '../ui/dom.js';
import { tryLock, freeMouse, showToast, syncHud } from '../ui/hud.js';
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
import { inMatch, settingsBack, setPauseOpen, hintsOpen, setHintsOpen } from '../ui/options.js';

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
  if (input.locked) {
    input.freed = false;
    if (!inMatch() || input.mapOpen || inventory.open || input.pauseOpen) freeMouse(); // (a panel opened in the meantime)
    return;
  }
  if (!was) return;
  // freed for a panel: if it's closed again already (two quick taps of Tab or M), back to the game
  if (input.freed) { input.freed = false; tryLock(); return; }
  // Esc while the mouse is captured: the browser takes that key to release the mouse, so open the game menu here
  input.releasedAt = performance.now();
  if (inMatch() && !input.pauseOpen && !input.mapOpen && !inventory.open) setPauseOpen(true);
});
document.addEventListener('pointerlockerror', () => {
  // for a second or so after Esc the browser won't give the mouse back: ask again as soon as that's over
  const wait = input.releasedAt + 1400 - performance.now();
  if (wait > 0) setTimeout(tryLock, wait);
  else if (inMatch()) showToast('CLICK TO CAPTURE THE MOUSE · OR DRAG TO LOOK');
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
document.addEventListener('contextmenu', (event) => { if (event.target === renderer.domElement || (inMatch() && !input.pauseOpen)) event.preventDefault(); });
const wheelStep = wheelStepper();
document.addEventListener('wheel', (event) => {
  // Ctrl (crouch) + wheel would zoom the page
  if (event.ctrlKey && inMatch()) event.preventDefault();
  if (event.target !== renderer.domElement || (match.state !== 'ground' && match.state !== 'gliding') || input.mapOpen) return;
  const step = wheelStep(event);
  if (!step) return;
  if (edit.b) closeEdit();
  if (player.build) { // in build mode the wheel goes through the pieces
    const at = BUILD_KINDS.indexOf(player.build);
    setBuildMode(BUILD_KINDS[(at + (step > 0 ? 1 : 2)) % 3]);
    return;
  }
  cycleSlot(step);
}, { passive: false });
for (const el of document.querySelectorAll('#hotbar .slot')) {
  el.addEventListener('pointerdown', (event) => { event.preventDefault(); event.stopPropagation(); selectSlot(Number(el.dataset.slot)); });
}
// Ctrl+W closes a browser tab and can't be blocked by a page: ask before leaving a running match.
window.addEventListener('beforeunload', (event) => {
  if (match.state === 'bus' || match.state === 'gliding' || match.state === 'ground' || match.state === 'spectate') { event.preventDefault(); event.returnValue = ''; }
});
/* ---- game menu (Esc): Resume / Options / Exit game. The match does NOT pause: it is online, and the storm keeps moving. ---- */

/* ---- actions: the same for keys and mouse buttons (which one does what: input/bindings.js) ---- */
const slotOf = (action) => (/^slot[1-5]$/.test(action) ? Number(action[4]) - 1 : -1);
function startAction(action) {
  const covered = input.mapOpen || inventory.open;
  const slot = slotOf(action);
  if (edit.b && (action === 'pickaxe' || slot >= 0 || BUILD_KINDS.includes(action))) closeEdit(); // another tool: edit dropped
  if (slot >= 0) { if (!input.mapOpen) selectSlot(slot); return; }
  if (BUILD_KINDS.includes(action)) { if (!covered) setBuildMode(action); return; }
  switch (action) {
    case 'fire':
      if (covered) break;
      initAudio();
      input.fireHeld = true;
      if (match.state === 'ground') tryShoot();
      break;
    case 'aim': if (!covered) input.aimHeld = true; break;
    case 'jump': if (match.state === 'bus') beginDrop(false); else if (match.state === 'ground' || match.state === 'gliding') jump(); break;
    case 'interact': if (!inventory.open) interact(); break;
    case 'reload': startReload(); break;
    case 'edit': if (!covered) { if (edit.b) confirmEdit(); else startEdit(); } break; // (like Fortnite)
    case 'pickaxe': if (!input.mapOpen) selectSlot(-1); break;
    case 'crouch': toggleCrouch(); break;
    case 'inventory': if (match.state === 'ground' || match.state === 'gliding') setInventoryOpen(!inventory.open); break;
    case 'map': setMapOpen(!input.mapOpen); break;
    case 'hints': setHintsOpen(!hintsOpen); break;
    default: break; // moving and sprinting: read every frame with isDown()
  }
}
function endAction(code) {
  release(code);
  const action = actionFor(code);
  if (action === 'fire' && !isDown('fire')) input.fireHeld = false;
  if (action === 'aim' && !isDown('aim')) input.aimHeld = false;
}
onBindingsChange(() => { if (inMatch()) syncHud(); }); // (the weapon line names some keys)

document.addEventListener('mousedown', (event) => {
  const onGame = event.target === renderer.domElement;
  // over the map or the inventory the left and right buttons work the panel; the others can still close it
  if (!onGame && !(inMatch() && (input.mapOpen || inventory.open) && event.button !== 0 && event.button !== 2)) return;
  if (event.button === 1 || event.button > 2) event.preventDefault(); // no autoscroll, no "back"
  if (onGame) { initAudio(); input.dragging = true; }
  if (!inMatch() || input.pauseOpen) return;
  press(`Mouse${event.button}`);
  startAction(actionFor(`Mouse${event.button}`));
});
document.addEventListener('mouseup', (event) => {
  if (event.button > 2 && inMatch()) event.preventDefault(); // the side buttons would go back a page
  input.dragging = false;
  endAction(`Mouse${event.button}`);
});
const MODIFIER_KEYS = ['ControlLeft', 'ControlRight', 'MetaLeft', 'MetaRight', 'AltLeft', 'AltRight', 'ShiftLeft', 'ShiftRight'];
document.addEventListener('keydown', (event) => {
  if (event.target && event.target.type === 'range' && event.code !== 'Escape') return; // option sliders
  if (event.target && (event.target.tagName === 'INPUT' && event.target.type !== 'range' || event.target.tagName === 'TEXTAREA')) return;
  // in a match, Ctrl/Alt + a key is a slip of the fingers (crouch + WASD), not a browser shortcut:
  // swallow Ctrl+S (save), Ctrl+D (bookmark), Ctrl+F, Alt+D… (Ctrl+W/T/N can only be blocked in full screen)
  if (match.state !== 'menu' && match.state !== 'result' && (event.ctrlKey || event.metaKey || event.altKey) && !MODIFIER_KEYS.includes(event.code)) event.preventDefault();
  if (match.state !== 'menu' && match.state !== 'result' && ['F1', 'F3', 'F6', 'F7'].includes(event.code)) event.preventDefault();
  if (event.code === 'Escape') {
    event.preventDefault();
    if (event.repeat) return;
    input.escHeld = true; // (the mouse is captured again when it comes up: tryLock)
    if (settingsBack()) return; // a page of the settings: one step back
    if (edit.b) closeEdit(); // (leaves the build as it was)
    else if (inventory.open) setInventoryOpen(false);
    else if (input.mapOpen) setMapOpen(false);
    else if (input.pauseOpen) {
      if (performance.now() - input.pauseOpenedAt < 300) return; // the same Esc that released the mouse
      setPauseOpen(false);
    } else if (inMatch()) setPauseOpen(true);
    return;
  }
  if (input.pauseOpen || !inMatch()) return; // the match keeps running, but your character takes no input while the menu is open
  // a key of the game never does its browser job too (Tab: focus, Space: page down…)
  const action = actionFor(event.code);
  if (action || ['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)) event.preventDefault();
  if (event.repeat) return;
  press(event.code);
  startAction(action);
});
function escUp() {
  input.escHeld = false;
  if (!input.lockAfterEsc) return;
  input.lockAfterEsc = false;
  setTimeout(tryLock, 30);
}
document.addEventListener('keyup', (event) => {
  if (event.code === 'Escape') escUp();
  // (Firefox presses the focused button, and Windows opens the browser's menu with Alt, when the key comes up)
  else if (inMatch() && !input.pauseOpen && (actionFor(event.code) || event.code === 'Space')) event.preventDefault();
  endAction(event.code);
});
window.addEventListener('blur', () => { keys.clear(); input.fireHeld = false; input.aimHeld = false; input.dragging = false; input.escHeld = false; input.lockAfterEsc = false; });

ui['touch-controls'].querySelectorAll('[data-key]').forEach((button) => {
  const code = `touch:${{ w: 'forward', a: 'left', s: 'back', d: 'right' }[button.dataset.key]}`;
  button.addEventListener('pointerdown', (event) => { event.preventDefault(); keys.add(code); button.setPointerCapture(event.pointerId); });
  const letGo = () => keys.delete(code);
  button.addEventListener('pointerup', letGo);
  button.addEventListener('pointercancel', letGo);
  button.addEventListener('lostpointercapture', letGo);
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

function fitWindow() {
  if (!innerWidth || !innerHeight) return; // (a minimised window)
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  if (renderer.getPixelRatio() !== renderPixelRatio()) renderer.setPixelRatio(renderPixelRatio());
  renderer.setSize(innerWidth, innerHeight);
}
window.addEventListener('resize', fitWindow);
// moved to a screen with another scaling: the window can keep the same size in CSS pixels, and then there's no 'resize'
const watchScale = () => matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener?.('change', () => { fitWindow(); watchScale(); }, { once: true });
watchScale();
