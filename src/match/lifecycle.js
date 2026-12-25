import { roundValues } from '../debug/tuning.js';
import { resetFeedback } from '../ui/damage.js';
import { SQUAD_MAX } from '../config/modes.js';
import { ISLANDS } from '../world/terrain.js';
import { resetDestruction } from '../building/destruction.js';
import { chests, updateChestInstances } from '../world/chests.js';
import { rand } from '../core/math.js';
import { CONSUMABLES } from '../config/items.js';
import { setCharacterVisible } from '../character/avatar.js';
import { BUS_SCALE } from '../graphics/vehicles.js';
import { initAudio } from '../engine/audio.js';
import { settings } from '../engine/scene.js';
import { setMatchIsland, resetStorm } from './storm.js';
import { bus, playerMesh, playerGlider, bots } from './actors.js';
import { player } from './player.js';
import { match, busRoute, isParty } from './session.js';
import { input } from '../input/state.js';
import { ui } from '../ui/dom.js';
import { tryLock, updatePhase, syncHud } from '../ui/hud.js';
import { planBusRoute } from './drop.js';
import { clearDrops, spawnFloorLoot, sendFloorLoot } from '../gameplay/loot.js';
import { setInventoryOpen } from '../gameplay/inventory.js';
import { resetPlacement } from '../building/controls.js';
import { pieceView } from '../building/actions.js';
import { setBotWeapon } from '../ai/loot.js';
import { clearMarkers, setMapOpen } from '../ui/map.js';
import { buildSquadHud } from '../ui/squad.js';
import { squad, net, r2 } from '../network/session.js';
import { broadcast } from '../network/transport.js';
import { makeRemote, clearRemotes } from '../network/sync.js';
import { closePause, setHintsOpen } from '../ui/options.js';

/* =====================================================================
   Match flow
   ===================================================================== */
function startMatch(netStart = null) {
  initAudio();
  const guest = !!(netStart && netStart.t === 'start');
  match.mode = guest ? netStart.mode || 'squad' : match.lobbyMode;
  const versus = match.mode === 'versus';
  setMatchIsland(versus ? ISLANDS.arena : ISLANDS.main);
  const friends = !guest && isParty(match.mode) && net.role === 'host'
    ? squad.members.filter((m) => m.friend && net.conns.get(m.id) && net.conns.get(m.id).open) : [];
  net.online = guest || friends.length > 0;
  net.round = guest ? netStart.round : net.round + 1;
  net.received = net.sequence = net.skipped = 0;
  resetFeedback();
  player.place = null;
  player.killer = '';
  net.fx.length = 0;
  net.sendClock = 0;
  clearRemotes();
  match.state = 'bus';
  match.time = 0;
  match.busTime = match.confirmedBusTime = 0;
  match.resultSet = false;
  input.fireHeld = false;
  input.aimHeld = false;
  clearDrops();
  resetDestruction(); // every wall and tree back up, no builds
  Object.assign(player, roundValues(net.online));
  player.build = null;
  resetPlacement();
  pieceView.piece = null;
  pieceView.aimed = null;
  pieceView.scanAt = pieceView.until = 0;
  if (!guest) spawnFloorLoot();
  setInventoryOpen(false);
  ui['use-progress'].classList.add('hidden');
  if (guest) {
    const r = netStart.route;
    busRoute.start.set(r[0], r[1], r[2]);
    busRoute.end.set(r[3], r[4], r[5]);
    busRoute.dir.set(r[6], r[7], r[8]);
    busRoute.dropIn = r[9];
    busRoute.dropOut = r[10];
    busRoute.autoDrop = r[11];
    busRoute.done = false;
    busRoute.left = false;
  } else planBusRoute();
  Object.assign(player, {
    alive: true, eliminations: 0, using: null,
    slots: [null, null, null, null, null], active: -1, pools: { light: 0, medium: 0, shells: 0 }, // like Fortnite: just the pickaxe
    recoil: { up: 0, side: 0, recovery: 0 }, bloom: 0,
    pitch: -0.35, jumpVelocity: 0, grounded: false, reloading: false, lastShot: -10, swapStart: -10, swingStart: -10,
    aiming: false, sprinting: false, crouching: false, stormTick: 0, deathCause: '',
    yaw: Math.atan2(-busRoute.dir.x, -busRoute.dir.z) + 0.55,
  });
  player.pos.copy(busRoute.start);
  player.pos.y = match.busAltitude;
  const window = Math.max(4, busRoute.autoDrop - busRoute.dropIn - 1.5);
  // squads: your AI teammates are team 0 with you; everyone else plays in squads of 4 (or alone in solo)
  // versus: only the AI opponents added in the lobby play, everyone for themselves
  const mates = match.mode === 'squad' && !guest ? squad.members.filter((member) => member.bot) : [];
  const rivals = versus && !guest ? squad.members.filter((member) => member.bot) : [];
  const humans = isParty(match.mode) && !guest ? 1 + friends.length : 1;
  bots.forEach((bot, index) => {
    if (guest) {
      const e = netStart.bots[index];
      bot.team = e[0];
      bot.mate = !!e[1];
      bot.name = e[2];
      bot.colorIndex = e[3] >= 0 ? e[3] : undefined;
      bot.mateIndex = e[4];
    } else {
      bot.mate = index < mates.length;
      bot.mateIndex = index;
      bot.name = bot.mate ? mates[index].name : versus && rivals[index] ? rivals[index].name : `PLAYER ${bot.id}`;
      bot.colorIndex = bot.mate ? squad.members.indexOf(mates[index]) : undefined;
      // humans + AI mates fill team 0; everyone else plays in squads of 4 (or alone in solo)
      bot.team = bot.mate ? 0 : match.mode === 'squad' ? 1 + Math.floor((index - mates.length) / SQUAD_MAX) : 1 + index;
    }
    bot.netTarget = null;
    bot.netFlags = 0;
    bot.frozen = false;
    bot.animDt = 0;
    bot.status = 'bus';
    bot.health = 100;
    // like you, bots land with no shield and just a pickaxe, then loot chests for weapons, heals and shields
    bot.shield = 0;
    setBotWeapon(bot, 'PICKAXE');
    for (const name of CONSUMABLES) bot.heals[name] = 0;
    bot.skill = bot.mate ? 1.05 : rand(0.85, 1.12);
    bot.mats = Math.round(rand(60, 140)); // (enough for a few panic walls; more from chests)
    bot.lastBuild = -99;
    bot.coverSeen = -99;
    bot.rush = null;
    bot.rushNext = 0;
    bot.fallPeak = null;
    Object.assign(bot, { using: null, noise: null, assist: null, buddy: null, buddyKey: '', retreat: null, revenge: null, lootChest: null, lootScan: rand(0, 2), lastSeen: -99, reloadUntil: 0, swingStart: -9, vy: 0, grounded: true, airborne: false });
    bot.banned.clear();
    bot.dropAt = bot.mate ? Infinity : busRoute.dropIn + 0.6 + (index / (bots.length - 1)) * window + (Math.random() - 0.5) * 0.8;
    bot.cooldown = 1 + Math.random() * 2;
    bot.burstLeft = 0;
    bot.enemy = null;
    bot.scan = Math.random() * 0.3;
    bot.zoneIndex = -1;
    bot.wander.set(0, 0, 0);
    setCharacterVisible(bot.mesh, false);
    bot.glider.visible = false;
  });
  // keep the match at MATCH_PLAYERS: each friend who joins takes a bot's place
  if (!guest) {
    bots.forEach((bot, index) => {
      if (versus ? index >= rivals.length : index >= bots.length + 1 - humans) { bot.status = 'dead'; bot.dropAt = Infinity; }
    });
  }
  chests.forEach((chest) => { chest.pending = chest.opened = false; updateChestInstances(chest); });
  resetStorm();
  clearMarkers();
  setMapOpen(false, false);
  bus.visible = true;
  bus.scale.setScalar(BUS_SCALE);
  bus.position.copy(busRoute.start);
  bus.position.y = match.busAltitude;
  setCharacterVisible(playerMesh, false);
  playerGlider.visible = false;
  ui.menu.classList.add('hidden');
  ui['result-screen'].classList.add('hidden');
  ui.hud.classList.remove('hidden');
  closePause();
  setHintsOpen(settings.hints);
  ui['bus-banner'].classList.remove('hidden');
  for (const id of ['landed-banner', 'crouch-tag']) ui[id].classList.add('hidden');
  ui['touch-controls'].classList.toggle('hidden', matchMedia('(pointer: fine)').matches);
  ui['storm-overlay'].classList.remove('active');
  ui['storm-warning'].classList.add('hidden');
  updatePhase(match.mode === 'versus' ? 'VAN IN FLIGHT' : 'BUS IN FLIGHT', 'Look around, then choose your drop');
  if (guest) {
    for (const human of netStart.players) if (human.id !== net.myId) makeRemote(human.id, human.name, human.color);
  } else if (net.online) {
    for (const friend of friends) makeRemote(friend.id, friend.name, squad.members.indexOf(friend));
    const players = [{ id: net.myId, name: squad.members[0].name, color: 0 },
      ...friends.map((friend) => ({ id: friend.id, name: friend.name, color: squad.members.indexOf(friend) }))];
    const v = (vec) => [r2(vec.x), r2(vec.y), r2(vec.z)];
    broadcast({
      t: 'start',
      mode: match.mode,
      route: [...v(busRoute.start), ...v(busRoute.end), ...v(busRoute.dir), busRoute.dropIn, busRoute.dropOut, busRoute.autoDrop],
      bots: bots.map((bot) => [bot.team, bot.mate ? 1 : 0, bot.name, bot.colorIndex ?? -1, bot.mateIndex]),
      players,
    });
    sendFloorLoot();
  }
  buildSquadHud();
  syncHud();
  tryLock();
}

export { startMatch };
