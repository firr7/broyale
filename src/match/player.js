import { slotStats } from '../config/arsenal.js';
import * as THREE from 'three';
import { WEAPONS } from '../config/items.js';

const player = {
  pos: new THREE.Vector3(0, 60, 0), yaw: 0, pitch: -0.3, jumpVelocity: 0, grounded: false,
  speedScale: 1, jumpScale: 1, health: 100, shield: 0, alive: true, eliminations: 0,
  slots: [null, null, null, null, null], active: -1, pools: { light: 0, medium: 0, shells: 0 },
  recoil: { up: 0, side: 0, recovery: 0 },
  lastShot: -10, dry: false, using: null, reloading: false, bloom: 0, reloadStart: 0, reloadEnd: 0, swapStart: -10, swingStart: -10,
  aiming: false, sprinting: false, crouching: false, stormTick: 0, deathCause: '',
  mats: 0, build: null, // materials, and the piece in your hands in build mode ('wall' | 'floor' | 'ramp')
};
// the held item: the pickaxe (active = -1) or one of the five weapon slots
const activeSlot = () => (player.active >= 0 ? player.slots[player.active] : null);
Object.defineProperties(player, {
  stats: { get: () => activeSlot() ? slotStats(activeSlot()) : WEAPONS.PICKAXE },
  weapon: { get: () => (activeSlot() ? activeSlot().name : 'PICKAXE') },
  ammo: {
    get: () => (activeSlot() ? activeSlot().ammo : 0),
    set: (value) => { if (activeSlot()) activeSlot().ammo = value; },
  },
  reserve: {
    get: () => player.pools[WEAPONS[player.weapon].ammo] ?? 0,
    set: (value) => { const type = WEAPONS[player.weapon].ammo; if (type) player.pools[type] = value; },
  },
});

export { player, activeSlot };
