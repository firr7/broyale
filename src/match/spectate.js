import { setCharacterVisible, isFalling } from '../character/avatar.js';
import { playerMesh, playerGlider, bots } from './actors.js';
import { match } from './session.js';
import { input } from '../input/state.js';
import { ui } from '../ui/dom.js';
import { showToast, updatePhase } from '../ui/hud.js';
import { setInventoryOpen } from '../gameplay/inventory.js';
import { setMapOpen } from '../ui/map.js';
import { net } from '../network/session.js';
import { STATE_CODES } from '../network/protocol.js';

const spectateBot = { view: null, yaw: 0, name: '' };
function spectateTarget() {
  for (const rec of net.remote.values()) if (rec.alive && !rec.left && rec.seen && (rec.s === STATE_CODES.gliding || rec.s === STATE_CODES.ground)) return rec;
  // no friend left: watch your AI teammates
  for (const bot of bots) {
    if (!bot.mate || (bot.status !== 'alive' && bot.status !== 'gliding')) continue;
    spectateBot.view = bot.mesh.position;
    spectateBot.yaw = bot.facing + Math.PI;
    spectateBot.name = bot.name;
    return spectateBot;
  }
  return null;
}

function enterSpectate() {
  setInventoryOpen(false);
  if (input.mapOpen) setMapOpen(false);
  match.state = 'spectate';
  if (!isFalling(playerMesh)) setCharacterVisible(playerMesh, false);
  playerGlider.visible = false;
  input.fireHeld = false;
  input.aimHeld = false;
  const target = spectateTarget();
  if (match.mode === 'versus') updatePhase('ELIMINATED', target ? `Spectating ${target.name}` : 'Waiting for the match to end');
  else updatePhase('ELIMINATED', target ? `Spectating ${target.name} — your squad fights on` : 'Your squad fights on');
  for (const id of ['interact-prompt', 'crouch-tag']) ui[id].classList.add('hidden');
  showToast('YOU WERE ELIMINATED · SPECTATING');
}

export { spectateTarget, enterSpectate };
