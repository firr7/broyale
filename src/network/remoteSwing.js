import { PICK_PERIOD } from '../config/pickaxe.js';

// The network carries a held flag. Start each avatar at its own wind-up,
// even when the first snapshot happens to arrive halfway through a second.
export function remoteSwing(anim, active, now) {
  if (!active) {
    anim.remoteStart = null;
    return -1;
  }
  if (anim.remoteStart == null || now < anim.remoteStart) anim.remoteStart = now;
  return ((now - anim.remoteStart) / PICK_PERIOD) % 1;
}
