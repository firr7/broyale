import { bound, normalCode } from './bindings.js';

const keys = new Set(); // codes held down (keyboard, Mouse0-4, and touch:<action> for the on-screen arrows)

const input = { fireHeld: false, aimHeld: false, dragging: false, locked: false, freed: false, releasedAt: -1e9, escHeld: false, lockAfterEsc: false, mapOpen: false, pauseOpen: false, pauseOpenedAt: 0, exitArmed: 0 };

/** Is any key of this action held? */
const isDown = (action) => keys.has(`touch:${action}`) || bound(action).some((code) => code && keys.has(code));
const press = (code) => keys.add(normalCode(code));
const release = (code) => keys.delete(normalCode(code));

export { keys, input, isDown, press, release };
