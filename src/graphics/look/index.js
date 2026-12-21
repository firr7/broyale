import * as THREE from 'three';
import { scene, sun, renderer } from '../../engine/scene.js';
import { ISLANDS, islandAt } from '../../world/terrain.js';
import { broadTrunks, broadCrowns, pineTrunks, pineCones, rocks } from '../../world/nature.js';
import { allCharacters } from '../../character/skin.js';
import { stormWall } from '../../match/storm.js';
import { clouds } from '../clouds.js';
import { shared, SUN_DIR } from './shared.js';
import { setLookShaders, lookState } from './materials.js';
import { sky, softCloudMaterial, stormMaterial } from './sky.js';
import { grass, updateGrass } from './grass.js';
import { renderWithPost } from './post.js';

/* =====================================================================
   Look: puts the pieces together and draws a frame of the island.
   Everything can be switched while playing (`look.set`), which the test page uses to compare with the old graphics.
   ===================================================================== */
const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches; // phones and tablets
/** What each graphics level (OPTIONS → GRAPHICS) turns on. */
const LEVELS = {
  high: { nearShadows: true, grass: coarse ? 0.5 : 1, ao: !coarse, bloom: true, rays: !coarse, samples: 4, env: !coarse },
  balanced: { nearShadows: !coarse, grass: coarse ? 0.25 : 0.5, ao: false, bloom: true, rays: false, samples: coarse ? 2 : 4, env: false },
  fast: { nearShadows: false, grass: 0, ao: false, bloom: false, rays: false, samples: 0, env: false },
};
const look = { on: false, level: 'high', off: {}, ...LEVELS.high };

/* ---------- the sharp shadows around the player ---------- */
const NEAR_HALF = 58;
const nearSun = new THREE.DirectionalLight('#ffffff', 0); // (no light of its own: see SUN in materials.js)
nearSun.castShadow = true;
nearSun.visible = false;
nearSun.shadow.mapSize.setScalar(coarse ? 1024 : 2048);
nearSun.shadow.bias = -0.0006;
nearSun.shadow.normalBias = 0.05;
nearSun.shadow.radius = 1.4;
nearSun.shadow.autoUpdate = false;
Object.assign(nearSun.shadow.camera, { left: -NEAR_HALF, right: NEAR_HALF, top: NEAR_HALF, bottom: -NEAR_HALF, near: 1, far: 360 });
scene.add(nearSun, nearSun.target);

/* The trees of the whole island are single objects: drawing all of them into the small map every frame would be a
   waste. For it, small copies with only the plants close by; the big ones are skipped, and the copies are never seen. */
const plants = [broadTrunks, broadCrowns, pineTrunks, pineCones, rocks];
const NEAR_CAP = 420;
const nearPlants = plants.map((big) => {
  const mesh = new THREE.InstancedMesh(big.geometry, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), NEAR_CAP);
  let count = 0;
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  mesh.visible = false;
  mesh.userData.fill = (x, z) => {
    count = 0;
    const from = big.instanceMatrix.array, to = mesh.instanceMatrix.array;
    for (let i = 0; i < big.count && count < NEAR_CAP; i++) {
      const dx = from[i * 16 + 12] - x, dz = from[i * 16 + 14] - z;
      if (dx * dx + dz * dz > 92 * 92) continue;
      for (let k = 0; k < 16; k++) to[count * 16 + k] = from[i * 16 + k];
      count++;
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  mesh.onBeforeRender = () => { mesh.count = 0; };
  mesh.onBeforeShadow = (r, o, c, shadowCamera) => { mesh.count = shadowCamera === nearSun.shadow.camera ? count : 0; };
  scene.add(mesh);
  let all = 0;
  big.onBeforeShadow = (r, o, c, shadowCamera) => { all = big.count; if (shadowCamera === nearSun.shadow.camera) big.count = 0; };
  big.onAfterShadow = () => { big.count = all; };
  return mesh;
});

const right = new THREE.Vector3(), upward = new THREE.Vector3(), centre = new THREE.Vector3(), ahead = new THREE.Vector3();
right.crossVectors(new THREE.Vector3(0, 1, 0), SUN_DIR).normalize();
upward.crossVectors(SUN_DIR, right).normalize();
const filledAt = new THREE.Vector2(1e9, 1e9);
let frameNo = 0;
function aimNearShadows(camera, focus) {
  camera.getWorldDirection(ahead).setY(0);
  centre.copy(focus).addScaledVector(ahead, 24);
  // whole steps of the map's pixels, so still shadows don't shimmer while you move
  const texel = (NEAR_HALF * 2) / nearSun.shadow.mapSize.x;
  const a = centre.dot(right), b = centre.dot(upward);
  centre.addScaledVector(right, Math.round(a / texel) * texel - a).addScaledVector(upward, Math.round(b / texel) * texel - b);
  nearSun.target.position.copy(centre);
  nearSun.position.copy(centre).addScaledVector(SUN_DIR, 180);
  nearSun.target.updateMatrixWorld();
  nearSun.updateMatrixWorld();
  if (Math.hypot(focus.x - filledAt.x, focus.z - filledAt.y) > 12) refillPlants(focus);
}
function refillPlants(focus) {
  filledAt.set(focus.x, focus.z);
  for (const mesh of nearPlants) mesh.userData.fill(focus.x, focus.z);
}

/* ---------- the shadows of the whole island ---------- */
const oldSun = { position: sun.position.clone(), color: sun.color.clone(), intensity: sun.intensity, normalBias: sun.shadow.normalBias };
scene.add(sun.target);
let sunIsland = null;
function aimSun(isl) {
  if (sunIsland === isl) return;
  sunIsland = isl;
  const half = isl === ISLANDS.main ? 760 : isl.max + 60; // (the Versus island is small: its map is four times sharper)
  sun.target.position.set(isl.x, 0, isl.z);
  sun.position.copy(sun.target.position).addScaledVector(SUN_DIR, isl === ISLANDS.main ? 800 : 400);
  Object.assign(sun.shadow.camera, { left: -half, right: half, top: half, bottom: -half, far: isl === ISLANDS.main ? 1600 : 800 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias = isl === ISLANDS.main ? 0.5 : 0.2;
  redrawShadows();
}
function restoreSun() {
  sunIsland = null;
  sun.target.position.set(0, 0, 0);
  sun.position.copy(oldSun.position);
  sun.shadow.normalBias = oldSun.normalBias;
  Object.assign(sun.shadow.camera, { left: -760, right: 760, top: 760, bottom: -760, far: 1400 });
  sun.shadow.camera.updateProjectionMatrix();
  redrawShadows();
}
function redrawShadows() {
  sun.shadow.needsUpdate = true;
  renderer.shadowMap.needsUpdate = true;
}

/* ---------- light of the sky on shiny things (a tiny picture of the sky, made once) ---------- */
let environment = null;
function skyLight() {
  if (environment) return environment;
  const s = new THREE.Scene(), dome = sky.clone();
  dome.material = sky.material.clone();
  Object.assign(dome.material.uniforms, shared);
  dome.visible = true;
  dome.renderOrder = 0;
  s.add(dome);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(40, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#5c6b45' }));
  floor.position.y = -8;
  s.add(floor);
  const generator = new THREE.PMREMGenerator(renderer);
  environment = generator.fromScene(s, 0, 0.1, 100).texture;
  generator.dispose();
  return environment;
}

const hemi = scene.children.find((o) => o.isHemisphereLight);
const oldHemi = { color: hemi.color.clone(), ground: hemi.groundColor.clone(), intensity: hemi.intensity };
const oldBackground = scene.background, oldClouds = clouds.material, oldStorm = stormWall.material, oldFog = scene.fog.color.clone();
const newFog = new THREE.Color().copy(shared.uHorizon.value).multiplyScalar(1);

function apply() {
  const f = { ...LEVELS[look.level], ...look.off };
  Object.assign(look, f);
  setLookShaders(look.on);
  sky.visible = look.on;
  scene.background = look.on ? null : oldBackground;
  scene.fog.color.copy(look.on ? newFog : oldFog);
  clouds.material = look.on ? softCloudMaterial : oldClouds;
  stormWall.material = look.on ? stormMaterial : oldStorm;
  nearSun.visible = look.on && look.nearShadows;
  for (const mesh of nearPlants) mesh.visible = nearSun.visible;
  sun.color.copy(look.on ? shared.uSunColor.value : oldSun.color);
  sun.intensity = look.on ? 1 : oldSun.intensity;
  const lit = look.on && look.env;
  scene.environment = lit ? skyLight() : null;
  scene.environmentIntensity = 0.32;
  hemi.color.set(look.on ? '#d8ecff' : oldHemi.color);
  hemi.groundColor.set(look.on ? '#c08a5a' : oldHemi.ground);
  hemi.intensity = look.on ? (lit ? 1.75 : 2.1) : oldHemi.intensity;
  if (!look.on) { restoreSun(); grass.visible = false; }
  filledAt.set(1e9, 1e9);
  redrawShadows();
}
/** look.set({ on, level, off: { ao: false, … } }) */
look.set = (change) => { Object.assign(look, change); apply(); };

scene.add(sky, grass);

/** One frame of the island. `focus`: the feet of whoever we are watching. */
function drawIsland(camera, focus, time) {
  if (!look.on) { renderer.render(scene, camera); return; }
  frameNo++;
  shared.uTime.value = time;
  const isl = islandAt(focus.x, focus.z);
  aimSun(isl);
  updateGrass(renderer, isl, focus, look.grass);
  stormMaterial.uniforms.uRadius.value = stormWall.scale.x;
  let hidden = null;
  if (nearSun.visible) {
    aimNearShadows(camera, focus);
    if (sun.shadow.needsUpdate) {
      // the island's map is drawn once and kept: nobody who moves may leave a shadow in it
      refillPlants(focus);
      hidden = [];
      for (const char of allCharacters) if (char.visible) char.traverse((o) => { if (o.isMesh && o.castShadow) { o.castShadow = false; hidden.push(o); } });
      nearSun.shadow.needsUpdate = !nearSun.shadow.map;
    } else nearSun.shadow.needsUpdate = !coarse || frameNo % 2 === 0;
    if (nearSun.shadow.needsUpdate) renderer.shadowMap.needsUpdate = true;
  }
  if (look.level === 'fast') renderer.render(scene, camera);
  else renderWithPost(renderer, scene, camera, { ao: look.ao, bloom: look.bloom, rays: look.rays, samples: look.samples, exposure: 1.04 });
  if (hidden) for (const o of hidden) o.castShadow = true;
}

export { look, lookState, drawIsland };
