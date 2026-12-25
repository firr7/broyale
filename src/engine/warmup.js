import * as THREE from 'three';
import { scene, camera, renderer } from './scene.js';
import { ISLANDS } from '../world/terrain.js';
import { look, setOutput, drawIsland, redrawShadows } from '../graphics/look/index.js';
import { warmRays } from '../graphics/look/post.js';
import { lobbyScene } from '../graphics/lobbyStage.js';
import { playerModel } from '../character/skin.js';
import { toLight, solid } from '../character/dissolve.js';
import { BUILD_KINDS } from '../config/building.js';
import { editMasks } from '../building/patterns.js';
import { buildSet } from '../building/geometry.js';
import { lootSamples } from '../gameplay/loot.js';
import { bots } from '../match/actors.js';

/* =====================================================================
   Getting the graphics card ready before the lobby opens.
   The first time a thing is drawn, its shader is built and its shape and pictures are sent to the card: that can take
   longer than a frame, and in a match it's a stutter (the first shot, the first chest, the first player met…).
   So everything that can ever be seen, hidden things included, is drawn once here, a few objects at a time.
   ===================================================================== */
const WARM_LAYER = 30; // only what's on this layer is drawn while warming up
const PARTS = 14;
const drawable = (o) => o.isMesh || o.isLine || o.isPoints || o.isSprite;

/** What the shaders depend on: when it changes (graphics options, the character arriving late) they are made again. */
const stateKey = () => `${look.on ? look.level : 'old'}|${!!playerModel}`;
const ready = new Set();
const isReady = () => ready.has(stateKey());

/** Everything in the scene, split in parts of similar size. */
function parts(count) {
  const groups = scene.children.map((child) => { let n = 1; child.traverse((o) => { if (drawable(o)) n++; }); return { child, n }; });
  const total = groups.reduce((sum, g) => sum + g.n, 0), out = [];
  let part = [], sum = 0;
  for (const { child, n } of groups) {
    part.push(child);
    sum += n;
    if (sum >= total / count) { out.push(part); part = []; sum = 0; }
  }
  if (part.length) out.push(part);
  return out;
}

/** Draw these objects with nothing hidden or left out, then put everything back exactly as it was. */
function drawPart(objects, island) {
  const wanted = new Set(), undo = [];
  for (const object of objects) object.traverse((o) => wanted.add(o));
  scene.traverse((o) => {
    if (o.isLight) { o.layers.enable(WARM_LAYER); undo.push(() => o.layers.disable(WARM_LAYER)); return; } // (all the lights, always: shaders depend on how many)
    if (!wanted.has(o)) return;
    const { visible, frustumCulled, castShadow, count } = o;
    o.layers.enable(WARM_LAYER);
    o.frustumCulled = false;
    o.visible = true;
    if (o.isSkinnedMesh) o.castShadow = true;
    if (o.isInstancedMesh && !count) o.count = 1;
    undo.push(() => {
      o.layers.disable(WARM_LAYER);
      o.frustumCulled = frustumCulled;
      o.visible = visible;
      o.castShadow = castShadow;
      if (o.isInstancedMesh && !count) o.count = 0;
    });
  });
  const mask = camera.layers.mask, position = camera.position.clone(), turn = camera.quaternion.clone();
  camera.layers.set(WARM_LAYER);
  camera.position.set(island.x, 500, island.z + 500);
  camera.lookAt(island.x, 0, island.z);
  camera.updateMatrixWorld();
  try {
    redrawShadows();
    drawIsland(camera, new THREE.Vector3(island.x, 0, island.z), 0); // the island's shadows…
    drawIsland(camera, new THREE.Vector3(island.x, 0, island.z), 0); // …and the ones round the player, never drawn in the same frame
  } finally {
    for (const back of undo) back();
    camera.layers.mask = mask;
    camera.position.copy(position);
    camera.quaternion.copy(turn);
    camera.updateMatrixWorld();
  }
}

/** The steps, as functions to run one after the other (with a pause in between if there's a progress bar to move). */
function steps(count) {
  for (const kind of BUILD_KINDS) for (const mask of editMasks(kind)) buildSet(kind, mask); // (every shape a build can be edited into)
  const samples = lootSamples(), lit = bots[0].mesh;
  const list = parts(count).map((part) => () => drawPart(part, ISLANDS.main));
  list.push(() => { scene.add(samples); try { drawPart([samples], ISLANDS.main); } finally { scene.remove(samples); } });
  list.push(() => { toLight(lit); try { drawPart([lit], ISLANDS.main); } finally { solid(lit); } });
  list.push(() => drawPart([], ISLANDS.arena)); // (its grass is painted from a picture of the ground)
  if (look.on && look.post && look.rays) list.push(() => warmRays(renderer));
  list.push(() => { renderer.render(lobbyScene, camera); redrawShadows(); });
  return list;
}

/** Ask for all the shaders at once: many cards can build them side by side while the page stays alive. */
async function compileShaders() {
  const back = setOutput();
  let done;
  try { done = renderer.compileAsync(scene, camera); } finally { back(); }
  await Promise.race([done, new Promise((resolve) => { setTimeout(resolve, 15000); })]);
}

/** Behind the loading screen. `progress(0…1)`, `pause()` lets the page draw. */
async function warmUp(progress, pause) {
  const key = stateKey();
  try { await compileShaders(); } catch (error) { console.warn('Shaders could not be prepared together', error); }
  progress(0.4);
  const list = steps(PARTS);
  for (let i = 0; i < list.length; i++) {
    await pause();
    list[i]();
    progress(0.4 + (0.6 * (i + 1)) / list.length);
  }
  ready.add(key);
}
/** Same, all in one go: after changing the graphics options, or if the character arrived after the loading screen. */
function warmNow() {
  ready.add(stateKey());
  for (const step of steps(1)) step();
}

export { warmUp, warmNow, isReady };
