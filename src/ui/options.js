import { $ } from './query.js';
import { keys, input } from '../input/state.js';
import { DEFAULT_SETTINGS, settings, applyGraphics, saveSettings } from '../engine/scene.js';
import { masterGain } from '../engine/audio.js';
import { matchIsland } from '../match/storm.js';
import { match } from '../match/session.js';
import { tryLock, freeMouse, showToast } from './hud.js';
import { inventory } from './inventory.js';
import { openKeys, stopListening } from './keybinds.js';
import { setInventoryOpen } from '../gameplay/inventory.js';
import { setMapOpen } from './map.js';
import { net } from '../network/session.js';

const inMatch = () => match.state === 'bus' || match.state === 'gliding' || match.state === 'ground' || match.state === 'spectate';
function showPausePage(page) {
  $('#pause-main').classList.toggle('hidden', page !== 'main');
  $('#pause-opts').classList.toggle('hidden', page !== 'options');
  $('#pause-keys').classList.toggle('hidden', page !== 'keys');
  $('#pause-menu').classList.toggle('keys', page === 'keys');
  $('#pause-title').textContent = { options: lobbySettings ? 'SETTINGS' : 'OPTIONS', keys: 'KEY BINDINGS' }[page] || 'GAME MENU';
  stopListening();
  if (page === 'keys') openKeys();
  disarmExit();
  if (page === 'options') syncOptions();
}
/* The lobby opens the same options, on the same panel, without the game menu before them. */
let lobbySettings = false;
function setLobbySettings(open) {
  if (open === lobbySettings || (open && match.state !== 'menu')) return;
  lobbySettings = open;
  $('#pause-menu').classList.toggle('lobby', open);
  $('#pause-menu').classList.toggle('hidden', !open);
  $('#menu').inert = open;
  if (open) {
    $('#pause-eyebrow').textContent = 'LOBBY';
    showPausePage('options');
    $('#opts-back').focus({ preventScroll: true });
  } else {
    stopListening();
    if (match.state === 'menu') $('#settings-button').focus({ preventScroll: true });
  }
}
/** Esc and BACK: keys → options → game menu (or the lobby). False when no page of the settings is open. */
function settingsBack() {
  if (!input.pauseOpen && !lobbySettings) return false;
  if (!$('#pause-keys').classList.contains('hidden')) showPausePage('options');
  else if (lobbySettings) setLobbySettings(false);
  else if (!$('#pause-opts').classList.contains('hidden')) showPausePage('main');
  else return false;
  return true;
}
function setPauseOpen(open) {
  if (open && !inMatch()) return;
  if (open === input.pauseOpen) return;
  input.pauseOpen = open;
  $('#pause-menu').classList.toggle('hidden', !open);
  if (open) {
    input.pauseOpenedAt = performance.now();
    if (inventory.open) setInventoryOpen(false);
    if (input.mapOpen) setMapOpen(false, false);
    keys.clear();
    input.fireHeld = false;
    input.aimHeld = false;
    input.dragging = false;
    const kind = match.mode === 'versus' ? 'VERSUS' : match.mode === 'squad' || net.remote.size ? 'SQUADS' : 'SOLO';
    $('#pause-eyebrow').textContent = `${matchIsland.name} · ${kind}`;
    $('#pause-main .debug-entry').hidden = net.online || match.state === 'spectate';
    showPausePage('main');
    freeMouse();
  } else { stopListening(); tryLock(); }
}
/** Hide the menu without grabbing the mouse again (match over, back to the lobby). */
function closePause() {
  $('#debug-panel').close();
  setLobbySettings(false);
  stopListening();
  input.pauseOpen = false;
  $('#pause-menu').classList.add('hidden');
  disarmExit();
}
function disarmExit() {
  input.exitArmed = 0;
  $('#pause-exit').textContent = 'EXIT GAME';
  $('#pause-exit').classList.remove('armed');
  $('#pause-exit-note').classList.add('hidden');
}
$('#pause-resume').addEventListener('click', () => setPauseOpen(false));
$('#pause-options').addEventListener('click', () => showPausePage('options'));
$('#opts-back').addEventListener('click', settingsBack);
$('#keys-back').addEventListener('click', settingsBack);
$('#opt-keys').addEventListener('click', () => showPausePage('keys'));
$('#settings-button').addEventListener('click', () => setLobbySettings(true));

$('#pause-button').addEventListener('click', () => setPauseOpen(!input.pauseOpen));
$('#pause-menu').addEventListener('pointerdown', (event) => { if (event.target.id !== 'pause-menu') return; if (lobbySettings) setLobbySettings(false); else setPauseOpen(false); });

// options
const optionInputs = [['sens', 'opt-sens', (v) => `${v.toFixed(2)}×`], ['aimSens', 'opt-aim', (v) => `${v.toFixed(2)}×`], ['fov', 'opt-fov', (v) => `${Math.round(v)}°`], ['volume', 'opt-vol', (v) => `${Math.round(v * 100)}%`]];
function syncOptions() {
  for (const [key, id, fmt] of optionInputs) {
    const input = document.getElementById(id);
    input.value = settings[key];
    document.getElementById(`${id}-v`).textContent = fmt(Number(settings[key]));
    input.style.setProperty('--fill', `${((settings[key] - input.min) / (input.max - input.min)) * 100}%`);
  }
  const flag = (id, on) => { const b = document.getElementById(id); b.textContent = on ? 'ON' : 'OFF'; b.classList.toggle('on', on); };
  flag('opt-invert', settings.invert);
  flag('opt-hints', settings.hints);
  const gfx = document.getElementById('opt-gfx');
  gfx.textContent = { high: 'HIGH', balanced: 'BALANCED', fast: 'FAST' }[settings.graphics] || 'HIGH';
  gfx.classList.toggle('on', settings.graphics === 'high');
  flag('fullscreen-button', !!document.fullscreenElement);
}
for (const [key, id] of optionInputs) {
  document.getElementById(id).addEventListener('input', (event) => {
    settings[key] = Number(event.target.value);
    if (key === 'volume' && masterGain) masterGain.gain.value = settings.volume;
    syncOptions();
    saveSettings();
  });
}
$('#opt-invert').addEventListener('click', () => { settings.invert = !settings.invert; syncOptions(); saveSettings(); });
$('#opt-hints').addEventListener('click', () => { settings.hints = !settings.hints; syncOptions(); saveSettings(); });
$('#opt-gfx').addEventListener('click', () => {
  const order = ['high', 'balanced', 'fast'];
  settings.graphics = order[(order.indexOf(settings.graphics) + 1) % order.length];
  settings.picked = true;
  applyGraphics();
  syncOptions();
  saveSettings();
});
$('#opts-reset').addEventListener('click', () => {
  Object.assign(settings, DEFAULT_SETTINGS);
  if (masterGain) masterGain.gain.value = settings.volume;
  applyGraphics();
  syncOptions();
  saveSettings();
});
syncOptions();

/* ---- controls list: hidden during a match, T (or the button) shows / hides it ---- */
let hintsOpen = false;
function setHintsOpen(open) {
  hintsOpen = open;
  $('#control-hint').classList.toggle('hidden', !open);
  $('#controls-toggle').classList.toggle('on', open);
}
$('#controls-toggle').addEventListener('click', () => setHintsOpen(!hintsOpen));

// Full screen + Keyboard Lock (Chrome, Edge, Opera): every key goes to the game, Ctrl+W and Ctrl+T included.
// Hold Esc to leave full screen.
async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) { await document.exitFullscreen(); return; }
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    if (navigator.keyboard && navigator.keyboard.lock) await navigator.keyboard.lock();
    showToast(navigator.keyboard && navigator.keyboard.lock ? 'FULL SCREEN · BROWSER SHORTCUTS OFF · HOLD ESC TO EXIT' : 'FULL SCREEN · ESC TO EXIT');
  } catch { showToast('FULL SCREEN NOT AVAILABLE HERE'); }
  tryLock();
}
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement && navigator.keyboard && navigator.keyboard.unlock) navigator.keyboard.unlock();
  syncOptions();
});
document.getElementById('fullscreen-button').addEventListener('click', toggleFullscreen);

export { inMatch, showPausePage, settingsBack, setPauseOpen, closePause, hintsOpen, setHintsOpen };
