import { MAX_LEVEL, XP_PER_LEVEL, awardMatch, progress } from '../match/progression.js';

const key = 'skyfall.beta.xp';
let current = progress(0);
let sessionOnly = false;

function renderLevel() {
  const { level, xp } = current;
  const max = level === MAX_LEVEL;
  document.getElementById('beta-level').textContent = level;
  document.getElementById('beta-progress').textContent = max ? 'MAX LEVEL' : `${xp} / ${XP_PER_LEVEL} XP`;
  document.getElementById('beta-fill').style.width = max ? '100%' : `${100 * xp / XP_PER_LEVEL}%`;
  document.getElementById('beta-label').textContent = sessionOnly ? 'OPEN BETA · SESSION ONLY' : 'OPEN BETA';
}

function loadLevel() {
  if (!sessionOnly) {
    try { current = progress(Number(localStorage.getItem(key))); }
    catch { sessionOnly = true; }
  }
  renderLevel();
}

export function initLevel() {
  loadLevel();
  window.addEventListener('storage', event => {
    if (event.key === key || event.key === null) loadLevel();
  });
}

export function showMatchXP(won, eliminations, interrupted) {
  const result = document.getElementById('result-xp');
  result.hidden = interrupted;
  if (interrupted) return;
  loadLevel();
  current = awardMatch(current.total, { won, eliminations });
  try { localStorage.setItem(key, String(current.total)); }
  catch { sessionOnly = true; }
  renderLevel();
  const label = current.level === MAX_LEVEL ? 'MAX LEVEL' : current.leveled ? 'LEVEL UP' : 'LEVEL';
  result.textContent = (current.gained ? `+${current.gained} XP  ·  ` : '') + `${label} ${current.level}` + (sessionOnly ? ' · SESSION ONLY' : '');
}
