import { player } from '../match/player.js';
import { ui } from '../ui/dom.js';
import { syncHud } from '../ui/hud.js';

function cancelUse() {
  if (!player.using) return;
  player.using = null;
  ui['use-progress'].classList.add('hidden');
  syncHud();
}

export { cancelUse };
