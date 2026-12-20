import * as THREE from 'three';
import { MAX_COAST, ISLANDS, landEdge, PLAY_EDGE } from '../world/terrain.js';
import { TAU, clamp, lerp } from '../core/math.js';
import { setCharacterVisible, resetRig } from '../character/avatar.js';
import { playSample } from '../engine/audio.js';
import { BUS_SCALE } from '../graphics/vehicles.js';
import { matchIsland } from './storm.js';
import { bus, playerMesh, playerGlider, bots } from './actors.js';
import { player } from './player.js';
import { match, busRoute } from './session.js';
import { ui, setText } from '../ui/dom.js';
import { showToast, updatePhase } from '../ui/hud.js';
import { dropBot } from '../ai/squad.js';
import { followBus } from '../network/protocol.js';
import { isClient } from '../network/session.js';

/* =====================================================================
   Bus
   ===================================================================== */
function planBusRoute() {
  const angle = Math.random() * TAU;
  const dir = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
  const perp = new THREE.Vector3(-dir.z, 0, dir.x);
  const offset = (Math.random() - 0.5) * 140;
  const isl = matchIsland, edge = isl.max + 40;
  busRoute.dir.copy(dir);
  busRoute.start.copy(dir).multiplyScalar(-edge).addScaledVector(perp, offset * (isl.max / MAX_COAST));
  busRoute.end.copy(dir).multiplyScalar(edge).addScaledVector(perp, offset * (isl.max / MAX_COAST));
  busRoute.start.x += isl.x; busRoute.start.z += isl.z;
  busRoute.end.x += isl.x; busRoute.end.z += isl.z;
  // the doors are open only over the island itself: inside the edge of the play area (jumping before it used to
  // throw you onto the edge, in front of the bus)
  let first = -1, last = -1;
  for (let i = 0; i <= 400; i++) {
    const t = i / 400;
    const x = lerp(busRoute.start.x, busRoute.end.x, t), z = lerp(busRoute.start.z, busRoute.end.z, t);
    if (landEdge(x, z) < PLAY_EDGE - 0.05) { if (first < 0) first = t; last = t; }
  }
  if (first < 0) { first = 0.3; last = 0.7; }
  busRoute.dropIn = first * match.busLength;
  busRoute.dropOut = last * match.busLength;
  busRoute.autoDrop = Math.max(busRoute.dropIn + 4, busRoute.dropOut - 0.8);
  busRoute.done = false;
  busRoute.left = false;
}

function updateBus(dt) {
  if (!bus.visible) return;
  match.busTime = isClient()
    ? followBus(match.busTime, dt, match.confirmedBusTime, busRoute.autoDrop)
    : match.busTime + dt;
  const t = Math.min(match.busTime / match.busLength, 1);
  bus.position.lerpVectors(busRoute.start, busRoute.end, t);
  bus.position.y = match.busAltitude + Math.sin(match.busTime * 0.7) * 0.5;
  bus.rotation.set(0, -Math.atan2(busRoute.dir.z, busRoute.dir.x), Math.sin(match.busTime * 0.9) * 0.02);
  bus.userData.flame.scale.x = 1 + Math.sin(match.busTime * 31) * 0.18;
  bus.userData.balloon.rotation.z = Math.sin(match.busTime * 0.8) * 0.035;
  bus.userData.balloon.rotation.x = Math.sin(match.busTime * 0.55 + 1) * 0.03;
  bus.userData.flag.rotation.y = Math.sin(match.busTime * 9) * 0.35;
  for (const rotor of bus.userData.rotors) rotor.rotation.y += dt * 38;
  bus.userData.vanFlame.scale.x = 1 + Math.sin(match.busTime * 27) * 0.2;
  if (!busRoute.done && match.busTime >= busRoute.autoDrop) {
    busRoute.done = true;
    if (!isClient()) bots.forEach(dropBot);
    if (match.state === 'bus') beginDrop(true);
    showToast(matchIsland === ISLANDS.arena ? 'THE VAN HAS LEFT THE ISLAND' : 'THE BUS HAS LEFT THE ISLAND');
  }
  if (match.busTime >= match.busLength) {
    // The bus keeps flying off the map, climbs and vanishes.
    const over = match.busTime - match.busLength;
    bus.position.addScaledVector(busRoute.dir, over * 26);
    bus.position.y += over * over * 4;
    const k = clamp(over / 3, 0, 1);
    bus.scale.setScalar(BUS_SCALE * Math.max(0.001, 1 - k * k));
    if (k >= 1) { bus.visible = false; bus.scale.setScalar(BUS_SCALE); }
  }
}

const busDoorsOpen = () => match.busTime >= busRoute.dropIn;
function beginDrop(auto = false) {
  if (match.state !== 'bus') return;
  if (!auto && !busDoorsOpen()) {
    showToast(`DOORS OPEN IN ${Math.max(1, Math.ceil(busRoute.dropIn - match.busTime))}S · WAIT TO BE OVER THE ISLAND`);
    return;
  }
  match.state = 'gliding';
  playSample('exit', { volume: 0.62 });
  player.pos.copy(bus.position);
  player.pos.y -= 3.5 * BUS_SCALE;
  if (auto) {
    player.yaw = Math.atan2(player.pos.x - matchIsland.x, player.pos.z - matchIsland.z);
    player.pitch = -0.3;
  }
  player.pitch = clamp(player.pitch, -1.2, 0.9);
  player.grounded = false;
  // skydiving first: the glider opens on Space, or by itself near the ground (gameplay/movement.js)
  player.skydive = true;
  player.skydiveTime = 0;
  setCharacterVisible(playerMesh, true);
  playerGlider.visible = false;
  playerMesh.position.copy(player.pos);
  resetRig(playerMesh, player.pos.x, player.pos.z, player.yaw + Math.PI);
  ui['bus-banner'].classList.add('hidden');
  ui['landed-banner'].classList.remove('hidden');
  setText(ui['landed-banner'], 'SKYDIVING · STEER WITH W A S D · LOOK DOWN TO DIVE · SPACE OPENS THE GLIDER');
  updatePhase('SKYDIVE TO THE ISLAND', 'The glider opens by itself near the ground');
  showToast('SKYDIVING');
  if (!isClient()) bots.forEach((bot) => { if (bot.mate) dropBot(bot); });
}

export { planBusRoute, updateBus, busDoorsOpen, beginDrop };
