/* =====================================================================
   Key bindings: which keys and mouse buttons do what (saved in this browser).
   No DOM and no game imports here: the rules can be tested on their own.
   A binding is a KeyboardEvent.code, or Mouse0…Mouse4 for the mouse buttons.
   ===================================================================== */
const STORE = 'skyfall-keys';
const SLOTS = 2; // a main key and an alternative
const ACTIONS = [
  { group: 'MOVEMENT', id: 'forward', label: 'MOVE FORWARD', keys: ['KeyW'] },
  { group: 'MOVEMENT', id: 'back', label: 'MOVE BACK', keys: ['KeyS'] },
  { group: 'MOVEMENT', id: 'left', label: 'MOVE LEFT', keys: ['KeyA'] },
  { group: 'MOVEMENT', id: 'right', label: 'MOVE RIGHT', keys: ['KeyD'] },
  { group: 'MOVEMENT', id: 'jump', label: 'JUMP · GLIDER', keys: ['Space'] },
  { group: 'MOVEMENT', id: 'sprint', label: 'SPRINT', keys: ['ShiftLeft'] },
  { group: 'MOVEMENT', id: 'crouch', label: 'CROUCH', keys: ['ControlLeft', 'KeyC'] },
  { group: 'BUILDING', id: 'wall', label: 'WALL', keys: ['KeyQ'] },
  { group: 'BUILDING', id: 'floor', label: 'FLOOR', keys: ['KeyZ'] },
  { group: 'BUILDING', id: 'ramp', label: 'RAMP', keys: ['KeyX'] },
  { group: 'BUILDING', id: 'edit', label: 'EDIT A BUILD', keys: ['KeyG'] },
  { group: 'COMBAT', id: 'fire', label: 'FIRE · USE ITEM', keys: ['Mouse0'] },
  { group: 'COMBAT', id: 'aim', label: 'AIM', keys: ['Mouse2'] },
  { group: 'COMBAT', id: 'reload', label: 'RELOAD', keys: ['KeyR'] },
  { group: 'COMBAT', id: 'interact', label: 'PICK UP · OPEN', keys: ['KeyE'] },
  { group: 'COMBAT', id: 'pickaxe', label: 'PICKAXE', keys: ['KeyF'] },
  { group: 'COMBAT', id: 'slot1', label: 'SLOT 1', keys: ['Digit1'] },
  { group: 'COMBAT', id: 'slot2', label: 'SLOT 2', keys: ['Digit2'] },
  { group: 'COMBAT', id: 'slot3', label: 'SLOT 3', keys: ['Digit3'] },
  { group: 'COMBAT', id: 'slot4', label: 'SLOT 4', keys: ['Digit4'] },
  { group: 'COMBAT', id: 'slot5', label: 'SLOT 5', keys: ['Digit5'] },
  { group: 'INTERFACE', id: 'inventory', label: 'INVENTORY', keys: ['Tab'] },
  { group: 'INTERFACE', id: 'map', label: 'MAP', keys: ['KeyM'] },
  { group: 'INTERFACE', id: 'hints', label: 'CONTROLS LIST', keys: ['KeyT'] },
];

/** Left and right Shift / Ctrl / Alt count as the same key. */
const normalCode = (code) => String(code || '').replace(/^(Shift|Control|Alt)Right$/, '$1Left');
// Esc is the game menu, Delete clears a binding, the others belong to the browser or the system
const RESERVED = new Set(['Escape', 'Delete', 'F5', 'F11', 'F12', 'PrintScreen', 'ContextMenu', 'CapsLock', 'NumLock', 'ScrollLock', 'Unidentified']);
const bindable = (code) => (/^Mouse[0-4]$/.test(code)
  || (/^[A-Z][A-Za-z0-9]{1,24}$/.test(code) && !/^(Mouse|Meta|OS)/.test(code))) && !RESERVED.has(code);

const defaultBindings = () => Object.fromEntries(ACTIONS.map(({ id, keys }) => [id, Array.from({ length: SLOTS }, (_, i) => keys[i] ?? null)]));

/** Saved bindings made safe: unknown actions and keys are ignored, and a key never does two things. */
function cleanBindings(saved) {
  const out = defaultBindings();
  const used = new Set();
  const take = (code) => {
    const c = typeof code === 'string' ? normalCode(code) : '';
    if (!bindable(c) || used.has(c)) return null;
    used.add(c);
    return c;
  };
  const known = ({ id }) => !!saved && typeof saved === 'object' && Array.isArray(saved[id]);
  // the player's choices first; actions missing from the save (added by an update) get what is left
  for (const mine of [true, false]) {
    for (const action of ACTIONS) if (known(action) === mine) out[action.id] = out[action.id].map((code, i) => take(mine ? saved[action.id][i] : code));
  }
  return out;
}

/**
 * Give `code` (null: nothing) to a slot of an action. If another slot has it, the two swap.
 * Returns the id of the other action that changed, or ''.
 */
function assign(map, id, slot, code) {
  const old = map[id][slot];
  if (code === old) return '';
  let other = '';
  if (code) {
    for (const action of ACTIONS) {
      const at = map[action.id].indexOf(code);
      if (at < 0) continue;
      map[action.id][at] = old;
      if (action.id !== id) other = action.id;
    }
  }
  map[id][slot] = code;
  return other;
}

/* ---- the bindings in use ---- */
let bindings = cleanBindings(null);
let byCode = new Map();
const listeners = [];
function changed() {
  byCode = new Map();
  for (const { id } of ACTIONS) for (const code of bindings[id]) if (code) byCode.set(code, id);
  for (const fn of listeners) fn();
}
try { bindings = cleanBindings(JSON.parse(localStorage.getItem(STORE) || 'null')); } catch { /* storage unavailable */ }
changed();
function save() {
  try { localStorage.setItem(STORE, JSON.stringify(bindings)); } catch { /* storage unavailable */ }
}
/** Bind a key; returns { ok, other } (`other`: the action that swapped keys with this one). */
function bind(id, slot, code) {
  const c = code && normalCode(code);
  if (c && !bindable(c)) return { ok: false, other: '' };
  const other = assign(bindings, id, slot, c || null);
  save();
  changed();
  return { ok: true, other };
}
function resetBindings() {
  bindings = defaultBindings();
  save();
  changed();
}
const bound = (id) => bindings[id];
const actionFor = (code) => byCode.get(normalCode(code)) || '';
const onBindingsChange = (fn) => { listeners.push(fn); };

/* ---- names on screen ---- */
let layout = null; // what each key prints on this keyboard, where the browser tells (Chrome, Edge)
if (typeof navigator !== 'undefined') {
  try { navigator.keyboard?.getLayoutMap?.().then((map) => { layout = map; changed(); }).catch(() => {}); } catch { /* not allowed here */ }
}
const NAMES = {
  Mouse0: ['CLICK', 'LMB'], Mouse1: ['MIDDLE CLICK', 'MMB'], Mouse2: ['RIGHT CLICK', 'RMB'], Mouse3: ['MOUSE 4', 'M4'], Mouse4: ['MOUSE 5', 'M5'],
  Space: ['SPACE', 'SPC'], ShiftLeft: ['SHIFT', 'SHF'], ControlLeft: ['CTRL', 'CTL'], AltLeft: ['ALT', 'ALT'], Tab: ['TAB', 'TAB'], Enter: ['ENTER', 'ENT'],
  Backspace: ['BACKSPACE', 'BSP'], ArrowUp: ['↑', '↑'], ArrowDown: ['↓', '↓'], ArrowLeft: ['←', '←'], ArrowRight: ['→', '→'],
  PageUp: ['PAGE UP', 'PGU'], PageDown: ['PAGE DOWN', 'PGD'], Insert: ['INSERT', 'INS'],
  Minus: ['-', '-'], Equal: ['=', '='], BracketLeft: ['[', '['], BracketRight: [']', ']'], Backslash: ['\\', '\\'], IntlBackslash: ['<', '<'],
  Semicolon: [';', ';'], Quote: ["'", "'"], Backquote: ['`', '`'], Comma: [',', ','], Period: ['.', '.'], Slash: ['/', '/'],
};
function codeName(code, short = false) {
  if (!code) return '—';
  if (/^Digit\d$/.test(code)) return code.slice(5);
  const printed = layout?.get(code);
  if (printed && printed.trim()) return printed.toUpperCase();
  if (NAMES[code]) return NAMES[code][short ? 1 : 0];
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (code.startsWith('Numpad')) return `${short ? 'N' : 'NUM '}${({ Add: '+', Subtract: '-', Multiply: '*', Divide: '/', Decimal: '.', Enter: 'ENTER' })[code.slice(6)] ?? code.slice(6)}`;
  return code.toUpperCase();
}
/** The nth key of an action, as shown to the player. 'move' and 'slots' name a whole set of keys. */
function keyName(id, { short = false, nth = 0 } = {}) {
  if (id === 'move') {
    const names = ['forward', 'left', 'back', 'right'].map((a) => keyName(a, { short }));
    return names.join(short && names.every((n) => n.length === 1) ? '' : ' ');
  }
  if (id === 'slots') {
    const names = [1, 2, 3, 4, 5].map((n) => keyName(`slot${n}`, { short }));
    return names.join('') === '12345' ? '1-5' : names.join(' ');
  }
  const codes = bindings[id].filter(Boolean);
  if (nth && !codes[nth]) return '';
  return codeName(codes[nth], short);
}

export { ACTIONS, normalCode, bindable, defaultBindings, cleanBindings, assign, bind, bound, resetBindings, actionFor, onBindingsChange, codeName, keyName };
