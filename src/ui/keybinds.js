import { $ } from './query.js';
import { ACTIONS, bind, bound, resetBindings, onBindingsChange, codeName, keyName } from '../input/bindings.js';

/* =====================================================================
   The key bindings page (in the options), and the key names all over the HUD
   ===================================================================== */
const list = $('#keys-list');
const note = $('#keys-note');
const resetButton = $('#keys-reset');
const HELP = 'CLICK A KEY TO CHANGE IT · THE SECOND COLUMN IS AN ALTERNATIVE';
const rows = [];
let listening = null; // { action, slot, button } while waiting for a key
let swallow = false;  // the rest of the click that was just bound
let resetArmed = 0;

function say(text = HELP, kind = '') {
  note.textContent = text;
  note.className = `keys-note ${kind}`;
}

// two columns: moving and building, fighting and the rest
const columns = [0, 1].map(() => list.appendChild(document.createElement('div')));
for (const name of new Set(ACTIONS.map((a) => a.group))) {
  const section = document.createElement('section');
  const title = document.createElement('h3');
  title.textContent = name;
  section.append(title);
  for (const action of ACTIONS.filter((a) => a.group === name)) {
    const row = document.createElement('div');
    row.className = 'key-row';
    row.dataset.action = action.id;
    const label = document.createElement('span');
    label.textContent = action.label;
    row.append(label);
    const buttons = [0, 1].map((slot) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'key-bind';
      button.addEventListener('click', () => listen(action, slot, button));
      row.append(button);
      return button;
    });
    rows.push({ action, row, buttons });
    section.append(row);
  }
  columns[name === 'MOVEMENT' || name === 'BUILDING' ? 0 : 1].append(section);
}

function renderKeys() {
  for (const { action, row, buttons } of rows) {
    const codes = bound(action.id);
    row.classList.toggle('unbound', !codes.some(Boolean));
    buttons.forEach((button, slot) => {
      const active = listening?.button === button;
      button.classList.toggle('listening', active);
      button.classList.toggle('empty', !codes[slot]);
      button.textContent = active ? 'PRESS…' : codeName(codes[slot]);
      button.setAttribute('aria-label', `${action.label}, ${slot ? 'alternative' : 'main'} key: ${codes[slot] ? codeName(codes[slot]) : 'none'}`);
    });
  }
}

/** Every key shown in the page: <kbd data-bind="jump">, and titles with data-bind-title="Wall". */
function renderLabels() {
  for (const el of document.querySelectorAll('[data-bind]')) {
    const text = keyName(el.dataset.bind, { short: 'short' in el.dataset, nth: Number(el.dataset.nth || 0) });
    el.textContent = text;
    el.hidden = !text;
  }
  for (const el of document.querySelectorAll('[data-bind-title]')) el.title = `${el.dataset.bindTitle} (${keyName(el.dataset.key)})`;
}

function listen(action, slot, button) {
  disarmReset();
  listening = { action, slot, button };
  say(`PRESS A KEY OR MOUSE BUTTON FOR ${action.label} · ESC CANCELS · DEL CLEARS`, 'active');
  renderKeys();
}
/** Stop waiting for a key (leaving the page, the match ending…). */
function stopListening() {
  if (!listening) return;
  listening = null;
  say();
  renderKeys();
}
function capture(code) {
  const { action, slot } = listening;
  if (code === 'Escape') { stopListening(); return; }
  const result = bind(action.id, slot, code === 'Delete' ? null : code);
  if (!result.ok) { say("THAT KEY CAN'T BE USED · PRESS ANOTHER ONE", 'warn'); return; }
  listening = null;
  const other = ACTIONS.find((a) => a.id === result.other);
  const empty = [action, other].find((a) => a && !bound(a.id).some(Boolean));
  if (empty) say(`${empty.label} HAS NO KEY NOW`, 'warn');
  else if (other) say(`${codeName(bound(action.id)[slot])} WAS ${other.label}: THE TWO KEYS SWAPPED`, 'active');
  else say(code === 'Delete' ? `${action.label}: KEY CLEARED` : `${action.label}: ${codeName(bound(action.id)[slot])}`, 'active');
  renderKeys();
}

// While waiting, the next key or button belongs to the binding: nothing else on the page sees it.
const eat = (event) => { event.preventDefault(); event.stopImmediatePropagation(); };
let eatenKey = '';
window.addEventListener('keydown', (event) => {
  if (!listening) return;
  eat(event);
  if (event.repeat) return;
  eatenKey = event.code;
  capture(event.code || 'Unidentified');
}, true);
window.addEventListener('keyup', (event) => {
  if (event.code !== eatenKey) return;
  eatenKey = '';
  eat(event);
}, true);
window.addEventListener('pointerdown', (event) => {
  swallow = false;
  if (!listening) return;
  if (event.pointerType === 'touch') { stopListening(); return; }
  eat(event);
  swallow = true;
  capture(`Mouse${event.button}`);
}, true);
for (const type of ['mousedown', 'mouseup', 'click', 'auxclick', 'contextmenu', 'dblclick']) {
  window.addEventListener(type, (event) => { if (swallow) eat(event); }, true);
}
window.addEventListener('blur', stopListening);

function disarmReset() {
  resetArmed = 0;
  resetButton.textContent = 'DEFAULT KEYS';
}
resetButton.addEventListener('click', () => {
  if (performance.now() - resetArmed > 4000 || !resetArmed) {
    resetArmed = performance.now();
    resetButton.textContent = 'CLICK AGAIN';
    return;
  }
  disarmReset();
  resetBindings();
  say('DEFAULT KEYS RESTORED', 'active');
});

/** Called when the page opens. */
function openKeys() {
  stopListening();
  disarmReset();
  say();
  list.scrollTop = 0;
}

onBindingsChange(() => { renderKeys(); renderLabels(); });
renderKeys();
renderLabels();
say();

export { openKeys, stopListening };
