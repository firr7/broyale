// fonts are bundled with the game (work offline and in the PWA)
import '@fontsource/anton/latin-400.css';
import '@fontsource/barlow-condensed/latin-500.css';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import '@fontsource/barlow-condensed/latin-800.css';
import './style.css';

/* The loading screen is in index.html, so it's there from the first moment; the game itself is fetched behind it. */
const loading = document.querySelector('#loading'), bar = loading.querySelector('.load-fill'), label = loading.querySelector('.load-text');
function show(part, text) {
  bar.style.transform = `scaleX(${part})`;
  label.textContent = text;
}
/** Let the page draw (hidden tabs get no animation frames: a timer moves them on). */
const pause = (ms = 0) => new Promise((resolve) => {
  let done = false;
  const go = () => { if (!done) { done = true; setTimeout(resolve, ms); } };
  requestAnimationFrame(go);
  setTimeout(go, 120);
});

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  const register = () => navigator.serviceWorker.register('./sw.js').catch((error) => console.error('Service worker registration failed:', error));
  if (document.readyState === 'complete') register(); else window.addEventListener('load', register);
}

async function start() {
  show(0.04, 'LOADING THE GAME');
  await pause();
  const { load } = await import('./game.js');
  await load(show, pause);
  await pause(); // (the lobby has been drawn behind)
  await pause();
  loading.classList.add('done');
  setTimeout(() => loading.remove(), 450);
}
start().catch((error) => {
  console.error('The game could not be loaded', error);
  loading.classList.add('failed');
  const canDraw = document.createElement('canvas').getContext('webgl2');
  label.textContent = canDraw ? 'COULD NOT LOAD THE GAME' : '3D GRAPHICS ARE OFF IN THIS BROWSER · TURN ON HARDWARE ACCELERATION';
  loading.querySelector('button').addEventListener('click', () => location.reload());
});
