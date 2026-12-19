import * as THREE from 'three';
import { scene } from '../engine/scene.js';
import { WEAPONS, WEAPON_NAMES, CONSUMABLES } from '../config/items.js';
import { DEFAULT_SKINS } from '../character/body.js';
import { OUTFIT_VARIANTS } from '../character/skin.js';
import { skipWhenHidden } from '../graphics/visibility.js';
import { makeCharacter, setCharacterVisible } from '../character/avatar.js';
import { makeGlider } from '../graphics/glider.js';
import { makeBus } from '../graphics/vehicles.js';
import { botWeaponPool, botWeaponStats } from '../config/bots.js';
import { MATCH_PLAYERS } from '../config/modes.js';

const bus = skipWhenHidden(makeBus());
bus.visible = false;

const playerMesh = makeCharacter(DEFAULT_SKINS[0], Object.keys(WEAPONS));
scene.add(playerMesh);
const playerGlider = makeGlider('#4f9cc4');
playerGlider.visible = false;
scene.add(playerGlider);
setCharacterVisible(playerMesh, false);

const botOutfits = DEFAULT_SKINS.slice(1);

const bots = Array.from({ length: MATCH_PLAYERS - 1 }, (_, index) => {
  const weapon = botWeaponPool[index % botWeaponPool.length];
  const mesh = makeCharacter(botOutfits[index % botOutfits.length], WEAPON_NAMES, 1 + (index % (OUTFIT_VARIANTS.length - 1)));
  scene.add(mesh);
  const glider = makeGlider(['#c9604a', '#7a62b8', '#d9a636', '#4aa37a', '#b8b8c4'][index % 5]);
  glider.visible = false;
  scene.add(glider);
  const bot = {
    id: index + 1, mesh, glider, weapon, held: weapon, stats: botWeaponStats[weapon],
    heals: Object.fromEntries(CONSUMABLES.map((name) => [name, 0])), using: null, magLeft: 12, reloadUntil: 0,
    noise: null, retreat: null, lootChest: null, lootScan: 0, lootSince: 0, banned: new Map(), lastSeen: -99,
    strafeT: 0, strafeDir: 1, jumpT: 1, grounded: true, skill: 1, airborne: false,
    pos: new THREE.Vector3(), target: new THREE.Vector3(), wander: new THREE.Vector3(),
    dropAt: 0, status: 'bus', health: 100, cooldown: 1, burstLeft: 0, scan: 0, enemy: null,
    facing: 0, zoneIndex: -1, smart: Math.random(), engaged: 0, vy: 0, stuck: 0, detour: 0, detours: 0, detourTarget: new THREE.Vector3(), entering: null, watchX: 0, watchZ: 0, watchT: 0,
  };
  mesh.userData.hitBoxes.forEach((box) => { box.userData.bot = bot; });
  setCharacterVisible(mesh, false);
  return bot;
});

export { bus, playerMesh, playerGlider, bots };
