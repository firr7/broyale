import { audioCtx, audioOut, playSample, playTone, sounds } from './audio.js';
import { WEAPONS } from '../config/items.js';
import { clamp } from '../core/math.js';

// Only one local action can loop. Follow the actual action, including
// cancellations, automatic deployment and a return to free fall.
let loop = null;
let thunder = null, lastPhase = -1;

function updateLoop(name, volume, action) {
  if (loop && (loop.name !== name || loop.action !== action)) {
    const t = audioCtx.currentTime;
    loop.gain.gain.setTargetAtTime(0, t, name === 'dive' ? 0.02 : 0.035);
    loop.src.stop(t + 0.18);
    loop = null;
  }
  if (!name || !audioCtx || !sounds[name]) return;
  if (!loop) {
    const src = audioCtx.createBufferSource();
    const gain = audioCtx.createGain();
    src.buffer = sounds[name];
    src.loop = true;
    gain.gain.value = 0;
    src.connect(gain).connect(audioOut());
    src.onended = () => { src.disconnect(); gain.disconnect(); };
    src.start();
    loop = { src, gain, name, action, target: 0 };
  }
  if (Math.abs(volume - loop.target) > 0.005) {
    loop.target = volume;
    loop.gain.gain.setTargetAtTime(volume, audioCtx.currentTime, name === 'dive' ? 0.18 : 0.012);
  }
}

// Read the replicated stage too. Only the host runs updateStorm().
export function updateActionAudio(state, player, storm) {
  if (thunder && (storm.stage !== "shrink" || state === "menu" || state === "result")) {
    thunder.stop();
    thunder = null;
  }
  if (!['bus', 'gliding', 'ground', 'spectate'].includes(state)) {
    lastPhase = -1;
    updateLoop(null);
    return;
  }
  const shrinking = storm.stage === 'shrink';
  if (shrinking && storm.index > lastPhase) {
    lastPhase = storm.index;
    thunder = playSample('storm', { volume: 0.42 });
    if (!thunder) playTone(170, 0.5, 0.14, 'sawtooth');
  }
  if (state === 'gliding' && player.skydive) {
    updateLoop('dive', 0.21 + 0.15 * clamp(-player.pitch / 0.9, 0, 1));
  } else if (state === 'ground' && player.using) {
    const shield = WEAPONS[player.using.name].kind === 'shield';
    updateLoop(shield ? 'drink' : 'heal', 0.55, player.using);
  } else updateLoop(null);
}

export const activeLoop = () => loop?.name ?? null;
