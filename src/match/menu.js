import { setCharacterVisible } from '../character/avatar.js';
import { tracerPool } from '../graphics/effects.js';
import { stormWall, nextZoneRing } from './storm.js';
import { bus, playerMesh, playerGlider, bots } from './actors.js';
import { player } from './player.js';
import { match } from './session.js';
import { input } from '../input/state.js';
import { ui } from '../ui/dom.js';
import { freeMouse } from '../ui/hud.js';
import { clearDrops } from '../gameplay/loot.js';
import { setInventoryOpen } from '../gameplay/inventory.js';
import { clearMarkers, setMapOpen } from '../ui/map.js';
import { mateTagEls } from '../ui/squad.js';
import { net } from '../network/session.js';
import { broadcast, sendHost } from '../network/transport.js';
import { renderLobby } from '../network/lobby.js';
import { clearRemotes } from '../network/sync.js';
import { closePause } from '../ui/options.js';

function toMenu() {
  closePause();
  if (net.online) {
    const inMatch = match.state === 'bus' || match.state === 'gliding' || match.state === 'ground' || match.state === 'spectate';
    if (inMatch && net.role === 'host') broadcast({ t: 'end', won: false, place: 0, cause: 'leader-left' });
    if (inMatch && net.role === 'client') sendHost({ t: 'quit' });
  }
  net.online = false;
  match.state = 'menu'; // (first: the panels that close below don't take the mouse again)
  clearRemotes();
  setInventoryOpen(false);
  clearDrops();
  player.using = null;
  setMapOpen(false, false);
  clearMarkers();
  freeMouse();
  input.fireHeld = false;
  input.aimHeld = false;
  ui.hud.classList.add('hidden');
  ui['result-screen'].classList.add('hidden');
  ui.menu.classList.remove('hidden');
  ui['interact-prompt'].classList.add('hidden');
  ui['storm-overlay'].classList.remove('active');
  ui['mate-tags'].textContent = '';
  mateTagEls.clear();
  bus.visible = false;
  playerGlider.visible = false;
  setCharacterVisible(playerMesh, false);
  bots.forEach((bot) => { setCharacterVisible(bot.mesh, false); bot.glider.visible = false; });
  stormWall.visible = false;
  nextZoneRing.visible = false;
  tracerPool.forEach((mesh) => { mesh.visible = false; });
  renderLobby();
}

export { toMenu };
