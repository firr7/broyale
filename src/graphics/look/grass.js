import * as THREE from 'three';
import { lookKind } from './materials.js';
import { ISLANDS, pads } from '../../world/terrain.js';
import { landMeshes } from '../../world/islands.js';

/* =====================================================================
   Grass around the player. One patch of tufts repeats endlessly in the shader and follows the player, so nothing is
   moved from JavaScript. Height and colour of the ground come from a picture of the island taken once from above.
   ===================================================================== */
const PATCH = 96; // metres: tufts up to ~46 m away, shrinking before the edge
const MAX_TUFTS = 17000;

const uniforms = { uLand: { value: null }, uLandArea: { value: new THREE.Vector4(0, 0, 1, PATCH) }, uGrassAt: { value: new THREE.Vector2() } };

function tuftGeometry() {
  const pos = [], uv = [];
  for (let b = 0; b < 4; b++) {
    const a = b * 1.7 + 0.4, c = Math.cos(a), s = Math.sin(a), out = 0.05 + b * 0.05, w = 0.055, tall = 0.62 + ((b * 37) % 10) * 0.045;
    const at = (side, y, lean) => pos.push(c * (out + lean) - s * side, y, s * (out + lean) + c * side);
    // a blade: a tapering strip and a tip (3 triangles)
    at(-w, 0, 0); at(w, 0, 0); at(w * 0.7, tall * 0.55, 0.06);
    at(-w, 0, 0); at(w * 0.7, tall * 0.55, 0.06); at(-w * 0.7, tall * 0.55, 0.06);
    at(-w * 0.7, tall * 0.55, 0.06); at(w * 0.7, tall * 0.55, 0.06); at(0, tall, 0.2);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  let seed = 77;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const spots = new Float32Array(MAX_TUFTS * 4);
  for (let i = 0; i < MAX_TUFTS; i++) spots.set([rnd(), rnd(), rnd(), 0.62 + rnd() * 0.5], i * 4);
  g.setAttribute('aSpot', new THREE.InstancedBufferAttribute(spots, 4));
  g.instanceCount = MAX_TUFTS;
  return g;
}

const material = lookKind(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 1 }), 'grass', uniforms);
const grass = new THREE.Mesh(tuftGeometry(), material);
grass.frustumCulled = false;
grass.receiveShadow = true;
grass.visible = false;

/** Picture of an island from above: colour of the ground and, in the alpha, its height (deep down where no grass may grow). */
const pictures = new Map();
function takePicture(renderer, isl) {
  const land = landMeshes.get(isl.id);
  if (!land || !renderer.extensions.has('EXT_color_buffer_float') && !renderer.extensions.has('EXT_color_buffer_half_float')) return null;
  const half = isl.max + 6, size = isl.id === 'main' ? 1024 : 512;
  const target = new THREE.WebGLRenderTarget(size, size, { type: THREE.HalfFloatType, depthBuffer: true });
  const cam = new THREE.OrthographicCamera(-half, half, -half, half, 1, 400); // (upside down on purpose: the picture's rows follow +z)
  cam.position.set(isl.x, 200, isl.z);
  cam.up.set(0, 0, -1);
  cam.lookAt(isl.x, 0, isl.z);
  cam.updateMatrixWorld();
  const plain = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    vertexShader: 'attribute vec3 color; varying vec4 vC; void main() { vC = vec4(color, (modelMatrix * vec4(position, 1.0)).y); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec4 vC; void main() { gl_FragColor = vC; }',
  });
  const none = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, depthTest: false,
    vertexShader: 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'void main() { gl_FragColor = vec4(0.5, 0.0, 0.0, -60.0); }',
  });
  const s = new THREE.Scene();
  s.add(new THREE.Mesh(land.geometry, plain));
  const disc = new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2), tile = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
  for (const pad of pads) {
    if (Math.abs(pad.x - isl.x) > half || Math.abs(pad.z - isl.z) > half) continue;
    const m = new THREE.Mesh(pad.square ? tile : disc, none);
    m.position.set(pad.x, 100, pad.z);
    m.scale.set(pad.inner + 1, 1, pad.inner + 1);
    m.renderOrder = 1;
    s.add(m);
  }
  const before = renderer.getRenderTarget(), color = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha();
  renderer.setRenderTarget(target);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  renderer.render(s, cam);
  renderer.setRenderTarget(before);
  renderer.setClearColor(color, alpha);
  disc.dispose(); tile.dispose(); plain.dispose(); none.dispose();
  return { texture: target.texture, half };
}

function updateGrass(renderer, isl, at, density) {
  if (!pictures.has(isl.id)) pictures.set(isl.id, takePicture(renderer, isl));
  const picture = pictures.get(isl.id);
  grass.visible = !!picture && density > 0;
  if (!grass.visible) return;
  uniforms.uLand.value = picture.texture;
  uniforms.uLandArea.value.set(isl.x, isl.z, picture.half, PATCH);
  uniforms.uGrassAt.value.set(at.x, at.z);
  grass.geometry.instanceCount = Math.round(MAX_TUFTS * density);
}

export { grass, updateGrass, ISLANDS };
