// fonts are bundled with the game (work offline and in the PWA)
import '@fontsource/anton/latin-400.css';
import '@fontsource/barlow-condensed/latin-500.css';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import '@fontsource/barlow-condensed/latin-800.css';
import './style.css';
import { makeWorld } from './world/generate.js';
import { loadPlayerModel } from './character/skin.js';
import { animate } from './engine/loop.js';
import './input/controls.js';
import './input/exit.js';

import { initLevel } from './ui/progression.js';
import { initDebugConsole } from './ui/debugConsole.js';

initDebugConsole();
initLevel();
makeWorld();
loadPlayerModel();

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch((error) => console.error('Service worker registration failed:', error)));
}

if (new URLSearchParams(location.search).has('debug')) {
  import('./debug/hooks.js').then(({ installDebugHooks }) => installDebugHooks());
}

animate();
