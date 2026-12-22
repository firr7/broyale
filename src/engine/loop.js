import * as THREE from 'three';
import { scene, camera, graphicsLevel, renderer, sun, clock } from './scene.js';
import { keys, input } from '../input/state.js';
import { updateCollapses } from '../building/destruction.js';
import { shadowsWanted } from '../building/shadows.js';
import { animatedProps } from '../world/landmarks.js';
import { clamp } from '../core/math.js';
import { updateEffects } from '../graphics/effects.js';
import { updateBusSound } from './busAudio.js';
import { clouds } from '../graphics/clouds.js';
import { bots, bus, playerMesh } from '../match/actors.js';
import { setCharacterVisible, updateFalling } from '../character/avatar.js';
import { player } from '../match/player.js';
import { match, busRoute, pitchMin, pitchMax } from '../match/session.js';
import { ui, fullMapCtx, FULL_MAP, setText } from '../ui/dom.js';
import { updatePhase, countAlive, syncTouchToggles, syncHud } from '../ui/hud.js';
import { updateBus, busDoorsOpen } from '../match/drop.js';
import { finishMatch } from '../match/result.js';
import { updateDrops } from '../gameplay/loot.js';
import { updateCrosshair } from '../combat/items.js';
import { updatePieceHud } from '../building/actions.js';
import { updateBuildGhost } from '../building/controls.js';
import { updateBots } from '../ai/update.js';
import { updateActionAudio } from './actionAudio.js';
import { storm, updateStorm, updateStormHud } from '../match/storm.js';
import { updateStormEffects } from '../match/stormEffects.js';
import { updatePlayer } from '../gameplay/movement.js';
import { updateCamera, updateHouseInterior } from '../graphics/camera.js';
import { lobbyScene } from '../graphics/lobbyStage.js';
import { look, drawIsland } from '../graphics/look/index.js';
import { playerModel } from '../character/skin.js';
import { renderMap, drawMap, updateWaypoints } from '../ui/map.js';
import { updateSquadHud } from '../ui/squad.js';
import { updateDamageNumbers } from '../ui/damage.js';
import { net, isClient } from '../network/session.js';
import { updateBotPuppets, updateNetwork } from '../network/sync.js';
import { matesAlive } from '../network/results.js';

/* =====================================================================
   Main loop
   ===================================================================== */
look.set({ on: true, level: graphicsLevel });
function animate() {
  requestAnimationFrame(animate);
  frame(true);
}
/** One step of the game; `render` is false for the background ticks below. */
let lastFrameAt = 0;
const perfStats = { on: false, frames: 0, logic: 0, render: 0, worst: 0 };
let lastShadowAt = -1e9, nextMapAt = 0;
function frame(render) {
  lastFrameAt = performance.now();
  const dt = Math.min(clock.getDelta(), 0.1);
  const playing = match.state === 'bus' || match.state === 'gliding' || match.state === 'ground' || match.state === 'spectate';
  clouds.rotation.y += dt * 0.004;
  for (const tick of animatedProps) tick(dt);
  updateBusSound();
  if (playing) {
    match.time += dt;
    updateBus(dt);
    if (match.state !== 'spectate') updatePlayer(dt);
    if (isClient()) updateBotPuppets(dt);
    else {
      updateBots(dt);
      updateStorm(dt);
    }
    updateStormEffects(dt);
    updateHouseInterior(dt);
    updateDrops(dt);
    if (!input.mapOpen) {
      const lookX = (keys.has('ArrowLeft') ? 1 : 0) - (keys.has('ArrowRight') ? 1 : 0);
      const lookY = (keys.has('ArrowUp') ? 1 : 0) - (keys.has('ArrowDown') ? 1 : 0);
      if (lookX || lookY) {
        player.yaw += lookX * 2 * dt;
        player.pitch = clamp(player.pitch + lookY * 1.3 * dt, pitchMin(), pitchMax());
      }
    }
    if (match.state === 'bus' && busRoute.done === false) {
      updatePhase(match.mode === 'versus' ? 'VAN IN FLIGHT' : 'BUS IN FLIGHT', 'Look around, then choose your drop');
      const open = busDoorsOpen();
      setText(ui['bus-sub'], open
        ? `Doors open: jump now — auto-drop in ${Math.max(0, Math.ceil(busRoute.autoDrop - match.busTime))}s`
        : `Doors open over the island in ${Math.max(1, Math.ceil(busRoute.dropIn - match.busTime))}s`);
      if (ui['drop-button'].disabled === open) ui['drop-button'].disabled = !open;
    }
    match.aliveCount = countAlive();
    setText(ui['players-alive'], String(match.aliveCount));
    if (!net.online && (player.alive || match.state === 'spectate') && bots.every((bot) => bot.status === 'dead' || bot.mate)) finishMatch(true);
    else if (!net.online && match.state === 'spectate' && matesAlive() === 0) finishMatch(false, player.deathCause);
    if (match.toastTimer > 0) {
      match.toastTimer -= dt;
      if (match.toastTimer <= 0) ui.toast.classList.remove('visible');
    }
    if (match.hitMarkerTimer > 0) match.hitMarkerTimer -= dt;
    updateCrosshair(dt);
    syncTouchToggles();
    updateBuildGhost();
    updatePieceHud();
    if (player.reloading) setText(ui['ammo-count'], 'RELOADING…');
    else if (ui['ammo-count']._text === 'RELOADING…') syncHud();
    updateStormHud();
    // HUD maps are independent of input and physics. Skip hidden frames and
    // avoid repainting both canvases when only one can be seen.
    if (render && (lastFrameAt >= nextMapAt || match.time <= dt)) {
      if (input.mapOpen) renderMap(fullMapCtx, FULL_MAP, true);
      else drawMap();
      nextMapAt = lastFrameAt + 1000 / 30;
    }
  }
  updateFalling(dt);
  updateNetwork(dt);
  updateActionAudio(match.state, player, storm);
  updateEffects(dt);
  updateCamera(dt);
  updateWaypoints();
  updateSquadHud();
  updateDamageNumbers(dt);
  updateCollapses();
  // the island's shadows are drawn once; redrawn (not too often) after something was built or broken
  if (render && lastFrameAt - lastShadowAt > (graphicsLevel === 'fast' ? 1500 : 600) && shadowsWanted(camera.position)) {
    renderer.shadowMap.needsUpdate = true;
    sun.shadow.needsUpdate = true;
    lastShadowAt = lastFrameAt;
  }
  if (look.level !== graphicsLevel) look.set({ level: graphicsLevel });
  const view = render ? viewScene() : null;
  if (perfStats.on) {
    const t1 = performance.now();
    if (render) draw(view);
    const t2 = performance.now();
    perfStats.frames++;
    perfStats.logic += t1 - lastFrameAt;
    perfStats.render += t2 - t1;
    perfStats.worst = Math.max(perfStats.worst, t2 - lastFrameAt);
  } else if (render) draw(view);
}
function draw(view) {
  if (view === scene) drawIsland(camera, match.state === 'bus' ? bus.position : match.state === 'spectate' ? camera.position : player.pos, lastFrameAt / 1000);
  else renderer.render(view, camera);
}

/**
 * The menu draws the lobby stage instead of the island. The island is still drawn once at start-up
 * (and once more when the character model arrives) so its shaders and shadows are ready before the
 * first match, as when the menu showed it; the stage then paints over that frame.
 */
let shownScene = null, warmedFor;
const warmPos = new THREE.Vector3(), warmQuat = new THREE.Quaternion();
function viewScene() {
  const view = match.state === 'menu' ? lobbyScene : scene;
  if (view === lobbyScene && warmedFor !== playerModel) {
    warmedFor = playerModel;
    // the whole island from high up (and your character in view), so nearly every material gets compiled
    warmPos.copy(camera.position);
    warmQuat.copy(camera.quaternion);
    camera.position.set(0, 700, 700);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    playerMesh.position.set(0, 0, 0);
    setCharacterVisible(playerMesh, true);
    renderer.shadowMap.needsUpdate = true;
    sun.shadow.needsUpdate = true;
    drawIsland(camera, playerMesh.position, 0);
    setCharacterVisible(playerMesh, false);
    camera.position.copy(warmPos);
    camera.quaternion.copy(warmQuat);
    camera.updateMatrixWorld();
  }
  if (view === scene && shownScene !== scene) {
    // back on the island: redraw its shadows right away
    renderer.shadowMap.needsUpdate = true;
    sun.shadow.needsUpdate = true;
  }
  shownScene = view;
  return view;
}

/*
 * Browsers stop requestAnimationFrame in hidden tabs. If the host of an online match switches tab (to send the code
 * on a chat app, say) the match would freeze for everybody, so while hidden a worker's timer (which browsers don't
 * pause) keeps the simulation and the network going, without drawing.
 */
let backgroundTicker = null;
function setBackgroundTicking(on) {
  if (on && !backgroundTicker) {
    // only when the browser really stopped drawing (some keep animation frames going in hidden tabs)
    const tick = () => { if (document.hidden && performance.now() - lastFrameAt > 45) frame(false); };
    try {
      const url = URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 50);'], { type: 'text/javascript' }));
      const worker = new Worker(url);
      let ticked = false;
      worker.onmessage = () => { ticked = true; tick(); };
      const ticker = { stop: () => { worker.terminate(); URL.revokeObjectURL(url); } };
      const fallback = () => { // workers not allowed here: a (throttled) timer is better than a frozen match
        worker.terminate();
        if (backgroundTicker !== ticker) return;
        const timer = setInterval(tick, 50);
        backgroundTicker = { stop: () => clearInterval(timer) };
      };
      worker.onerror = fallback;
      setTimeout(() => { if (!ticked) fallback(); }, 1500);
      backgroundTicker = ticker;
    } catch {
      const timer = setInterval(tick, 50); // throttled, but better than a frozen match
      backgroundTicker = { stop: () => clearInterval(timer) };
    }
  } else if (!on && backgroundTicker) {
    backgroundTicker.stop();
    backgroundTicker = null;
  }
}
document.addEventListener('visibilitychange', () => {
  setBackgroundTicking(document.hidden && net.online && net.role === 'host' && (match.state === 'bus' || match.state === 'gliding' || match.state === 'ground' || match.state === 'spectate'));
});

export { animate, perfStats };
