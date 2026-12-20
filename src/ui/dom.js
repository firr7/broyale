import { ITEM_ICONS } from '../icons.js';

const ui = {};
for (const id of ['menu', 'hud', 'toast', 'phase-label', 'phase-subtitle', 'bus-banner', 'bus-sub', 'drop-button', 'landed-banner', 'health-bar', 'health-value',
  'shield-bar', 'shield-value', 'elimination-count', 'ammo-count', 'weapon-name', 'weapon-glyph', 'use-progress', 'use-label', 'use-bar', 'use-time', 'players-alive', 'map-storm-time', 'damage-numbers',
  'interact-prompt', 'crosshair', 'damage-flash', 'result-screen', 'result-title', 'result-copy', 'result-place', 'touch-controls', 'map-canvas', 'reload-bar',
  'map-overlay', 'map-full', 'map-clear', 'map-close', 'waypoints', 'hotbar', 'crouch-tag', 'squad-hud', 'mate-tags', 'storm-phase', 'storm-label', 'storm-time', 'storm-progress', 'storm-detail', 'storm-overlay', 'storm-warning', 'storm-panel', 'storm-countdown', 'storm-seconds',
  'edit-guide', 'edit-pattern', 'edit-tip', 'mats-count', 'build-bar', 'piece-hp', 'piece-name', 'piece-bar', 'piece-value']) {
  ui[id] = document.getElementById(id);
}
const mapCtx = ui['map-canvas'].getContext('2d');
const hotbarSlots = [...document.querySelectorAll('#hotbar .slot')];
const fullMapCtx = ui['map-full'].getContext('2d');
const FULL_MAP = 720;
const setText = (el, text) => { if (el._text !== text) { el._text = text; el.textContent = text; } };
/** The drawing of an item for the hotbar and the inventory (the old symbol if there's none). */
const itemIcon = (info) => (info ? ITEM_ICONS[info.model] || info.glyph : '');
const setHTML = (el, html) => { if (el._html !== html) { el._html = html; el.innerHTML = html; } };
/** Per-frame style writes: only touch the DOM when the value really changes. */
const setStyle = (el, prop, value) => { const k = `_s_${prop}`; if (el[k] !== value) { el[k] = value; el.style[prop] = value; } };

const squadColors = ['#d7f47d', '#7fd4e6', '#f0b27a', '#c9a2ff', '#ff8f8f', '#8fffc0', '#ffd86b', '#9fb4ff'];

export { ui, mapCtx, hotbarSlots, fullMapCtx, FULL_MAP, setText, itemIcon, setHTML, setStyle, squadColors };
