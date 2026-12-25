import * as THREE from 'three';
import { $ } from '../ui/query.js';
import { gpuName, startLevel, suggestedLevel } from './gpu.js';

const scene = new THREE.Scene();
scene.background = new THREE.Color('#94d3ef');
scene.fog = new THREE.FogExp2('#94d3ef', 0.00137);
const camera = new THREE.PerspectiveCamera(64, innerWidth / innerHeight, 0.1, 1900);
// graphics option: HIGH draws at up to 1.5× (sharp on phones), BALANCED at 1×, FAST at 0.75× (for weaker devices)
const GRAPHICS = { high: 1.5, balanced: 1, fast: 0.75 };
let graphicsLevel = 'high';
const renderPixelRatio = () => (graphicsLevel === 'high' ? Math.min(devicePixelRatio, 1.5) : Math.min(devicePixelRatio, 1) * (graphicsLevel === 'fast' ? 0.75 : 1));
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(renderPixelRatio());
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.needsUpdate = true;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
$('#game').append(renderer.domElement);

scene.add(new THREE.HemisphereLight('#d6eeff', '#ae7753', 1.9));
const sun = new THREE.DirectionalLight('#ffdfad', 3.95);
sun.position.set(-240, 460, 200);
sun.castShadow = true;
// the shadow map is drawn once for the whole (static) island, so it has to cover all of it
const shadowSize = Math.min(4096, renderer.capabilities?.maxTextureSize || 2048);
sun.shadow.mapSize.set(shadowSize, shadowSize);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.6;
sun.shadow.camera.left = -760;
sun.shadow.camera.right = 760;
sun.shadow.camera.top = 760;
sun.shadow.camera.bottom = -760;
sun.shadow.camera.far = 1400;
sun.shadow.autoUpdate = false;
sun.shadow.needsUpdate = true;
scene.add(sun);

const clock = new THREE.Clock();
const raycaster = new THREE.Raycaster();

/* ---- player options (saved in this browser) ---- */
const SETTINGS_KEY = 'skyfall-settings';
const DEFAULT_SETTINGS = { sens: 1, aimSens: 0.6, fov: 64, volume: 0.8, invert: false, hints: false, graphics: 'high', picked: false }; // (picked: the graphics level was chosen by hand)
DEFAULT_SETTINGS.graphics = suggestedLevel(gpuName(renderer.getContext())); // (HIGH, or less on a laptop's built-in graphics)
const settings = { ...DEFAULT_SETTINGS };
try {
  const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
  for (const key in settings) if (typeof saved?.[key] === typeof settings[key]) settings[key] = saved[key]; // (anything damaged: the default)
} catch { /* storage unavailable */ }
settings.graphics = startLevel(settings, DEFAULT_SETTINGS.graphics);
function applyGraphics() {
  if (!(settings.graphics in GRAPHICS)) settings.graphics = 'high';
  if (graphicsLevel === settings.graphics && renderer.getPixelRatio() === renderPixelRatio()) return;
  graphicsLevel = settings.graphics;
  renderer.setPixelRatio(renderPixelRatio());
  renderer.setSize(innerWidth, innerHeight);
}
applyGraphics();
function saveSettings() {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch { /* storage unavailable */ }
}

export { scene, camera, graphicsLevel, renderPixelRatio, renderer, sun, clock, raycaster, DEFAULT_SETTINGS, settings, applyGraphics, saveSettings };
