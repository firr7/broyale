import { showMatchXP } from '../ui/progression.js';
import { ordinal } from '../core/math.js';
import { bots } from './actors.js';
import { player } from './player.js';
import { match } from './session.js';
import { ui } from '../ui/dom.js';
import { freeMouse } from '../ui/hud.js';
import { setInventoryOpen } from '../gameplay/inventory.js';
import { setMapOpen } from '../ui/map.js';
import { net } from '../network/session.js';
import { closePause } from '../ui/options.js';

function finishMatch(won, cause = '', place = null) {
  if (match.resultSet) return;
  match.resultSet = true;
  match.state = 'result'; // (first: the panels that close below don't take the mouse again)
  closePause();
  setInventoryOpen(false);
  setMapOpen(false, false);
  freeMouse();
  const rivals = new Set(bots.filter((bot) => bot.status !== 'dead' && !bot.mate).map((bot) => bot.team));
  const squadGame = match.mode !== 'versus' && (bots.some((bot) => bot.mate) || net.remote.size > 0);
  const placed = place || rivals.size + 1;
  ui['result-place'].textContent = cause === 'leader-left' ? '' : `#${won ? 1 : placed}`;
  ui['result-screen'].classList.toggle('won', !!won && cause !== 'leader-left');
  ui['result-title'].textContent = cause === 'leader-left' ? 'MATCH ENDED' : won ? (squadGame ? 'SQUAD VICTORY' : match.mode === 'versus' ? 'LAST ONE STANDING' : 'ISLAND CHAMPION') : cause === 'the storm' ? 'LOST TO THE STORM' : cause === 'fall' ? 'FELL TO YOUR DEATH' : 'ELIMINATED';
  const elims = `${player.eliminations} elimination${player.eliminations === 1 ? '' : 's'}`;
  const by = !won && player.killer ? `Eliminated by ${player.killer}. ` : '';
  ui['result-copy'].textContent = cause === 'leader-left' ? 'The squad leader left the match.'
    : won ? `${squadGame ? 'Your squad' : 'You'} outlasted ${match.mode === 'versus' ? 'everyone' : 'the island'}. ${elims}.`
      : `${by}${squadGame ? 'Your squad' : 'You'} placed ${ordinal(placed)}. ${elims}.`;
  showMatchXP(won, player.eliminations, cause === 'leader-left');
  ui['result-screen'].classList.remove('hidden');
  ui['storm-overlay'].classList.remove('active');
}

export { finishMatch };
