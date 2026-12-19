import { camera } from './scene.js';
import { clamp } from '../core/math.js';
import { audioCtx, sounds, audioOut } from './audio.js';
import { bus } from '../match/actors.js';
import { match } from '../match/session.js';

let busSound = null;
function updateBusSound() {
  if (!audioCtx || !sounds.bus) return;
  const flying = bus.visible && (match.state === 'bus' || match.state === 'gliding' || match.state === 'ground' || match.state === 'spectate');
  const d = flying ? camera.position.distanceTo(bus.position) : Infinity;
  const volume = !flying ? 0 : match.state === 'bus' ? 0.5 : 0.5 * clamp(1 - (d - 25) / 260, 0, 1);
  if (volume > 0.004 && !busSound) {
    const src = audioCtx.createBufferSource();
    src.buffer = sounds.bus;
    src.loop = true;
    src.loopStart = 0.05;
    src.loopEnd = sounds.bus.duration - 0.05;
    const gain = audioCtx.createGain();
    gain.gain.value = 0;
    src.connect(gain).connect(audioOut());
    src.start(audioCtx.currentTime, 0.05);
    busSound = { src, gain, target: -1 };
  }
  if (!busSound) return;
  // (only when it changes: a new automation event every frame piles up in the audio thread)
  if (Math.abs(volume - busSound.target) > 0.008 || (volume === 0 && busSound.target !== 0)) {
    busSound.target = volume;
    busSound.gain.gain.setTargetAtTime(volume, audioCtx.currentTime, 0.25);
  }
  if (volume <= 0.004 && busSound.gain.gain.value < 0.006) {
    try { busSound.src.stop(); } catch { /* already stopped */ }
    busSound = null;
  }
}

export { busSound, updateBusSound };
