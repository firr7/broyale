import { bots } from '../match/actors.js';
import { player } from '../match/player.js';
import { match } from '../match/session.js';
import { showToast, countAlive, syncHud } from '../ui/hud.js';
import { finishMatch } from '../match/result.js';
import { squad, net } from './session.js';
import { broadcast, sendTo } from './transport.js';

const matesAlive = () => (match.mode === 'squad' ? bots.filter((bot) => bot.mate && bot.status !== 'dead').length : 0);
const humansAlive = () => (player.alive ? 1 : 0) + [...net.remote.values()].filter((rec) => rec.alive && !rec.left).length;

/** Host, versus: note everyone's placing as they fall; the match ends when one player (human or AI) is left. */
function versusCheck() {
  const left = countAlive();
  if (!player.alive && player.place == null) player.place = left + 1;
  for (const rec of net.remote.values()) if ((!rec.alive || rec.left) && rec.place == null) rec.place = left + 1;
  if (left > 1 && humansAlive() > 0) return;
  for (const rec of net.remote.values()) {
    if (rec.left) continue;
    sendTo(rec.id, { t: 'end', won: rec.alive && left <= 1, place: rec.alive ? 1 : rec.place ?? 2 });
  }
  finishMatch(player.alive && left <= 1, player.deathCause, player.alive ? 1 : player.place ?? 2);
}

function hostEnd(won, cause = '') {
  const rivals = new Set(bots.filter((bot) => bot.status !== 'dead' && !bot.mate).map((bot) => bot.team));
  const place = won ? 1 : rivals.size + 1;
  broadcast({ t: 'end', won, place, cause });
  finishMatch(won, cause, place);
}

const humanName = (id) => (id === net.myId ? squad.members[0].name : net.remote.get(id)?.name || 'PLAYER');
/** Host: a human was eliminated by another human. Credit the killer and tell everyone. */
function creditElimination(killerId, victimId) {
  if (!net.online || net.role !== 'host' || !killerId || killerId === victimId) return;
  if (killerId === net.myId) {
    player.eliminations++;
    showToast('ELIMINATION CONFIRMED');
    syncHud();
  } else sendTo(killerId, { t: 'elim' });
  const text = `${humanName(killerId)} ELIMINATED ${humanName(victimId)}`;
  broadcast({ t: 'feed', text });
  if (killerId !== net.myId && victimId !== net.myId) showToast(text);
}

export { matesAlive, humansAlive, versusCheck, hostEnd, creditElimination };
