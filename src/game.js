import { makeIsland } from './world/islands.js';
import { makeVillages } from './world/generate.js';
import { addLoot } from './world/chests.js';
import { scatterNature } from './world/nature.js';
import { prepareSight } from './physics/sight.js';
import { prepareMaps } from './ui/map.js';
import { loadPlayerModel } from './character/skin.js';
import { loadSounds } from './engine/audio.js';
import { warmUp } from './engine/warmup.js';
import { animate } from './engine/loop.js';
import './input/controls.js';
import './input/exit.js';
import { initLevel } from './ui/progression.js';
import { initDebugConsole } from './ui/debugConsole.js';

const FONTS = ['400 20px Anton', '500 16px "Barlow Condensed"', '600 16px "Barlow Condensed"', '700 16px "Barlow Condensed"', '800 16px "Barlow Condensed"'];
const PATIENCE = 20000; // on a very slow connection the lobby opens anyway, and the rest keeps arriving

/**
 * Get everything ready, then open the lobby: the world, the character, the sounds, the fonts and all the shaders, so that
 * nothing has to be prepared in the middle of a match. `show(part, text)`: how far we are, 0 to 1; `pause()` lets the page draw.
 */
async function load(show, pause) {
  initDebugConsole();
  initLevel();
  // files, all together, while the world is made
  let left = 0, total = 0;
  const file = (promise) => { total++; left++; return Promise.resolve(promise).catch(() => {}).then(() => { left--; }); };
  const files = Promise.all([
    file(loadPlayerModel()),
    ...loadSounds().map(file),
    ...(document.fonts?.load ? FONTS.map((font) => file(document.fonts.load(font))) : []),
  ]);
  const world = [makeIsland, makeVillages, addLoot, scatterNature, prepareSight, prepareMaps];
  for (let i = 0; i < world.length; i++) {
    show(0.15 + (0.25 * i) / world.length, 'BUILDING THE ISLAND');
    await pause();
    world[i]();
  }
  let waiting = true;
  const late = new Promise((resolve) => { setTimeout(resolve, PATIENCE); });
  Promise.race([files, late]).then(() => { waiting = false; });
  while (waiting) {
    show(0.4 + 0.15 * (1 - left / total), 'LOADING PLAYERS AND SOUNDS');
    await pause(50);
  }
  show(0.55, 'PREPARING THE GRAPHICS');
  await pause();
  try {
    await warmUp((part) => show(0.55 + 0.45 * part, 'PREPARING THE GRAPHICS'), pause);
  } catch (error) { console.error('Warm-up failed, playing anyway', error); }
  show(1, 'READY');
  if (new URLSearchParams(location.search).has('debug')) {
    import('./debug/hooks.js').then(({ installDebugHooks }) => installDebugHooks());
  }
  animate();
}

export { load };
