import { PICK_PERIOD, PICK_IMPACT } from '../config/pickaxe.js';
import { clamp } from '../core/math.js';
import { loadBinary } from '../core/assets.js';
import { settings } from './scene.js';
import { player } from '../match/player.js';

/* =====================================================================
   Audio (tiny procedural SFX, created on the first user gesture)
   ===================================================================== */
let audioCtx = null;
let noiseBuffer = null;
function initAudio() {
  if (audioCtx) { audioCtx.resume?.(); return; }
  try {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    noiseBuffer = audioCtx.createBuffer(1, audioCtx.sampleRate * 0.4, audioCtx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  } catch { audioCtx = null; }
  if (audioCtx) loadSounds();
}

/* In another tab the match stops, but sounds would not: the bus engine or the wind went on humming for as long as you
   were away. And whatever an online leader's match plays in the meantime must not all go off when you come back. */
let asleep = false;
document.addEventListener('visibilitychange', () => {
  asleep = document.hidden;
  if (asleep) audioCtx?.suspend?.(); else audioCtx?.resume?.();
});

/* ---- MP3 samples in public/sounds ---- */
const SOUND_FILES = {
  storm: './sounds/storm.mp3', exit: './sounds/exit.mp3', dive: './sounds/dive.mp3',
  glider: './sounds/glider.mp3', drink: './sounds/drink.mp3', heal: './sounds/heal.mp3',
  pistol: './sounds/pistol.mp3', rifle: './sounds/rifle.mp3', burst: './sounds/burst.mp3', shotgun: './sounds/shotgun.mp3',
  pickaxe: './sounds/pickaxe.mp3', pickhit: './sounds/pickhit.mp3', dry: './sounds/dry.mp3', equip: './sounds/equip.mp3',
  reload: './sounds/reload.mp3', bus: './sounds/bus.mp3',
};
const sounds = {};
let soundsRequested = false;
/** Fetch and decode them all; one promise per sound (they never fail: a missing sound falls back to a synthesized one). */
function loadSounds() {
  if (soundsRequested) return [];
  let decoder = audioCtx;
  if (!decoder) {
    // browsers only allow playing after a tap or a key, but an offline context can decode right away
    const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    try { decoder = new Offline(1, 1, 44100); } catch { return []; }
  }
  soundsRequested = true;
  return Object.entries(SOUND_FILES).map(async ([name, path]) => {
    let url;
    try { url = new URL(path, document.baseURI).href; } catch { return; }
    await loadBinary(url)
      .then((data) => new Promise((resolve, reject) => { decoder.decodeAudioData(data, resolve, reject)?.catch?.(() => {}); }))
      .then((buffer) => { sounds[name] = buffer; })
      .catch(() => { /* keep the built-in synthesized sound */ });
  });
}
/** Play a recorded sound (or part of it). Far sounds are quieter and muffled. Returns the source, or null. */
let voices = 0;
function playSample(name, { volume = 1, rate = 1, offset = 0, duration, when = 0, distance = 0 } = {}) {
  const buffer = sounds[name];
  if (!audioCtx || asleep || !buffer || volume <= 0.005) return null;
  // a big fight far away can fire dozens of shots a second: past a few voices, quiet ones are skipped (phones' audio crackles otherwise)
  if (voices > 24 && volume < 0.35) return null;
  voices++;
  const t = audioCtx.currentTime + when;
  const src = audioCtx.createBufferSource();
  src.buffer = buffer;
  src.playbackRate.value = rate;
  const gain = audioCtx.createGain();
  gain.gain.value = volume;
  let node = src;
  if (distance > 12) {
    // distance: the crack fades first
    const filter = audioCtx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = clamp(16000 * Math.pow(0.965, distance - 12), 900, 16000);
    node = node.connect(filter);
  }
  node.connect(gain).connect(audioOut());
  src.onended = () => { voices--; src.disconnect(); gain.disconnect(); };
  if (duration) src.start(t, offset, duration); else src.start(t, offset);
  return src;
}
// every weapon's shot (made from the recorded pistol, rifle and reload sounds); the shotgun's includes the pump
const SHOT_SOUND = { SIDEARM: 'pistol', 'RANGER AR': 'rifle', 'BURST RIFLE': 'burst', 'PUMP SHOTGUN': 'shotgun' };
const SHOT_GAIN = { pistol: 3, rifle: 3, burst: 2.8, shotgun: 3.4 };
/** A gunshot: your own at full volume, others' fading with distance (falls back to the synthesized one). */
function playGunshot(weaponName, volume, distance = 0) {
  if (volume <= 0.005) return;
  if (weaponName === 'PICKAXE') { playSwing(volume * 0.5, false, distance); return; }
  const name = SHOT_SOUND[weaponName];
  if (!name || !sounds[name]) { playShot(volume, weaponName === 'PUMP SHOTGUN'); return; }
  playSample(name, { volume: Math.min(1, volume * SHOT_GAIN[name]), rate: 0.97 + Math.random() * 0.06, distance });
}
/** Pickaxe: a whoosh, and a thud when it connects. */
function playSwing(volume, hit = false, distance = 0) {
  if (!sounds.pickaxe) { playShot(volume, true); return; }
  playSample('pickaxe', { volume: Math.min(1, volume * 5), rate: 0.92 + Math.random() * 0.16, distance });
  if (hit) playSample('pickhit', { volume: Math.min(1, volume * 6), rate: 0.95 + Math.random() * 0.1, when: PICK_PERIOD * PICK_IMPACT, distance });
}
/* reload: magazine out at the start, a few quiet handling clicks in the middle, magazine in at the end */
let reloadSources = [];
function playReloadSound(duration) {
  stopReloadSound();
  if (!sounds.reload) { playTone(240, 0.07, 0.1, 'square'); return; }
  const add = (src) => { if (src) reloadSources.push(src); };
  add(playSample('reload', { volume: 0.75, offset: 0, duration: 0.3 }));
  for (let t = 0.5; t < duration - 0.5; t += 0.45) {
    add(playSample('reload', { volume: 0.22, offset: 0.12 + Math.random() * 0.08, duration: 0.14, when: t, rate: 0.9 + Math.random() * 0.25 }));
  }
  add(playSample('reload', { volume: 0.85, offset: 0.3, duration: 0.3, when: Math.max(0.3, duration - 0.3) }));
}
function stopReloadSound() {
  for (const src of reloadSources) { try { src.stop(); } catch { /* already over */ } }
  reloadSources = [];
}
/** Stop reloading without finishing (swap, drop, new match). */
function cancelReload() {
  player.reloading = false;
  stopReloadSound();
}
/* the bus engine: loops while you ride, then fades as it flies away */

let masterGain = null;
const audioOut = () => {
  if (!masterGain) {
    masterGain = audioCtx.createGain();
    masterGain.connect(audioCtx.destination);
  }
  masterGain.gain.value = settings.volume;
  return masterGain;
};

function playShot(volume = 0.3, heavy = false) {
  if (!audioCtx || asleep || volume <= 0.01) return;
  const t = audioCtx.currentTime;
  const src = audioCtx.createBufferSource();
  src.buffer = noiseBuffer;
  const filter = audioCtx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(heavy ? 1400 : 2400, t);
  filter.frequency.exponentialRampToValueAtTime(220, t + (heavy ? 0.26 : 0.14));
  const gain = audioCtx.createGain();
  gain.gain.setValueAtTime(volume, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + (heavy ? 0.28 : 0.15));
  src.connect(filter).connect(gain).connect(audioOut());
  src.start(t);
  src.stop(t + 0.3);
}
function playTone(freq, duration = 0.08, volume = 0.12, type = 'square', delay = 0) {
  if (!audioCtx || asleep) return;
  const t = audioCtx.currentTime + delay;
  const osc = audioCtx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  const gain = audioCtx.createGain();
  gain.gain.setValueAtTime(volume, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
  osc.connect(gain).connect(audioOut());
  osc.start(t);
  osc.stop(t + duration + 0.02);
}

export { audioCtx, initAudio, loadSounds, sounds, voices, playSample, playGunshot, playSwing, reloadSources, playReloadSound, cancelReload, masterGain, audioOut, playTone };
