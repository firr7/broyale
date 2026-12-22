import { sendHost } from '../network/transport.js';
import { indicateHit, shieldBreak } from '../ui/damage.js';
import { setCharacterVisible, collapse, flinch } from '../character/avatar.js';
import { playerMesh } from '../match/actors.js';
import { groundAt } from '../world/ground.js';
import { playTone } from '../engine/audio.js';
import { player } from '../match/player.js';
import { match } from '../match/session.js';
import { ui } from '../ui/dom.js';
import { showToast, syncHud } from '../ui/hud.js';
import { finishMatch } from '../match/result.js';
import { cancelUse } from '../gameplay/cancelUse.js';
import { botPanicBuild } from '../ai/building.js';
import { dropBotLoot } from '../ai/loot.js';
import { net, isClient, isOnlineHost } from '../network/session.js';
import { matesAlive, humansAlive, hostEnd, creditElimination } from '../network/results.js';
import { enterSpectate } from '../match/spectate.js';

/* =====================================================================
   Damage
   ===================================================================== */
// falls: up to 13 m (two storeys of builds and a bit) are free, then 5 health a metre (about 33 m kills from full)
const FALL_SAFE = 13, FALL_RATE = 5;
function fallDamage(drop) {
  return drop > FALL_SAFE ? Math.round((drop - FALL_SAFE) * FALL_RATE) : 0;
}
/** Which way a blow from `from` pushes. */
const away = (pos, from) => ({ x: pos.x - from.x, z: pos.z - from.z });
function damagePlayer(amount, source = 'bot', by = '', byName = '', from = null) {
  if (!player.alive || player.god) return;
  if (source === 'player' && match.mode !== 'versus') return;
  // the storm and falls ignore shields and go straight for health (like Fortnite)
  const shieldDamage = source === 'the storm' || source === 'fall' ? 0 : Math.min(player.shield, amount);
  const attacker = from || (by && net.remote.get(by)?.pos);
  if (attacker) indicateHit(player.pos, attacker, shieldDamage > 0);
  if (attacker) flinch(playerMesh, away(player.pos, attacker), 0.35 + amount / 60);
  player.shield -= shieldDamage;
  player.health = Math.max(0, player.health - (amount - shieldDamage));
  ui['damage-flash'].classList.remove('flash', 'shattered');
  void ui['damage-flash'].offsetWidth;
  if (shieldDamage > 0 && player.shield === 0) shieldBreak();
  else ui['damage-flash'].classList.add('flash');
  playTone(140, 0.12, 0.14, 'sawtooth');
  syncHud();
  if (player.health <= 0) {
    player.alive = false;
    collapse(playerMesh, attacker && away(player.pos, attacker), groundAt);
    player.deathCause = source;
    player.killer = source === 'bot' && byName && !byName.startsWith('PLAYER ') ? byName : '';
    if (by) {
      const killer = net.remote.get(by);
      player.killer = killer ? killer.name : '';
      if (isClient()) sendHost({ t: 'died', by });
      else creditElimination(by, net.myId);
    }
    cancelUse();
    // your squad fights on (friends or AI teammates still alive): spectate them
    if ((net.online && (isClient() || humansAlive() > 0 || match.mode === 'versus')) || matesAlive() > 0) enterSpectate();
    else if (isOnlineHost()) hostEnd(false, source);
    else finishMatch(false, source);
  }
}

function killBot(bot, byPlayer = false, from = null) {
  if (bot.status === 'dead') return;
  bot.status = 'dead';
  dropBotLoot(bot);
  if (bot.mate && match.state !== 'menu') showToast(`${bot.name} WAS ELIMINATED`);
  if (!collapse(bot.mesh, from && away(bot.pos, from), groundAt)) setCharacterVisible(bot.mesh, false);
  bot.glider.visible = false;
  if (byPlayer) player.eliminations++;
  syncHud();
}

function damageBot(bot, amount, byPlayer = false, from = null, healthOnly = false) {
  // getting shot makes a bot look for (and go after) whoever did it
  if (from) {
    bot.scan = Math.min(bot.scan, 0.05);
    if (!bot.enemy) bot.noise = { x: from.x, z: from.z, until: match.time + 9 };
  }
  const absorbed = healthOnly ? 0 : Math.min(bot.shield || 0, amount);
  bot.shield = (bot.shield || 0) - absorbed;
  bot.health -= amount - absorbed;
  if (bot.health <= 0) { killBot(bot, byPlayer, from); return true; }
  if (from) flinch(bot.mesh, away(bot.pos, from), 0.35 + amount / 60);
  if (from) botPanicBuild(bot, from);
  return false;
}

export { fallDamage, damagePlayer, killBot, damageBot };
