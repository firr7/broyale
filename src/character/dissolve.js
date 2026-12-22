import * as THREE from 'three';
import { clamp, smooth01 } from '../core/math.js';
import { scene } from '../engine/scene.js';

/* =====================================================================
   Eliminated: the character flashes, becomes a glowing blue figure and breaks up into little squares of light, from the
   feet to the head. One material per character that needs it (they all share the same shader program).
   ===================================================================== */
const LASTS = 1.25, HEIGHT = 3.7; // seconds; a little taller than a character
const shaderKey = 'skyfall-dissolve';
function lightMaterial() {
  const uniforms = { uFeet: { value: 0 }, uGone: { value: 0 }, uFlash: { value: 1 } };
  const material = new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false });
  material.userData.uniforms = uniforms;
  material.customProgramCacheKey = () => shaderKey;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAt;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvAt = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAt;\nuniform float uFeet, uGone, uFlash;')
      .replace('#include <opaque_fragment>', `
        vec3 cell = floor(vAt * 7.0);
        float grain = fract(sin(dot(cell, vec3(12.99, 78.23, 37.72))) * 43758.55);
        float left = (vAt.y - uFeet) + grain * 0.9 - uGone;      // below zero: already gone
        if (left < 0.0) discard;
        vec3 n = normalize(cross(dFdx(vAt), dFdy(vAt)));
        float rim = 1.0 - abs(dot(n, normalize(cameraPosition - vAt)));
        float lines = 0.86 + 0.14 * step(0.5, fract(vAt.y * 9.0));
        vec3 light = mix(vec3(0.05, 0.36, 0.86), vec3(0.45, 0.9, 1.0), rim * rim) * lines;
        light = mix(light, vec3(0.8, 0.98, 1.0), smoothstep(0.35, 0.0, left) * 0.85);
        outgoingLight = mix(light, vec3(1.0), uFlash);
        #include <opaque_fragment>`);
  };
  return material;
}

const BITS = 180;
const bits = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: '#8fe6ff', transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }), BITS);
bits.frustumCulled = false;
bits.visible = false;
scene.add(bits);
const pool = Array.from({ length: BITS }, () => ({ life: 0, x: 0, y: 0, z: 0, up: 0, size: 0 }));
let cursor = 0;
const _m = new THREE.Matrix4();

/** Turn the character into light. Undo with `solid`. */
function toLight(char) {
  const u = char.userData;
  const light = u.light ||= { material: lightMaterial(), was: new Map(), bits: 0 };
  light.bits = 0;
  if (light.was.size) return;
  const root = u.skin?.model || char;
  root.traverse((o) => {
    if (!o.isMesh || !o.visible || u.hitBoxes.includes(o)) return;
    light.was.set(o, o.material);
    o.material = Array.isArray(o.material) ? o.material.map(() => light.material) : light.material;
  });
}
function solid(char) {
  const light = char.userData.light;
  if (!light) return;
  for (const [mesh, material] of light.was) mesh.material = material;
  light.was.clear();
}
/** `t` seconds after the elimination. True when nothing is left to see. */
function dissolve(char, t, dt) {
  const light = char.userData.light;
  if (!light) return true;
  const k = clamp((t - 0.22) / (LASTS - 0.22), 0, 1), uniforms = light.material.userData.uniforms;
  uniforms.uFeet.value = char.position.y;
  uniforms.uFlash.value = 1 - smooth01(t / 0.2);
  uniforms.uGone.value = k * (HEIGHT + 0.9);
  if (k > 0) {
    light.bits += dt * 46;
    for (; light.bits >= 1; light.bits--) {
      const b = pool[cursor++ % BITS], a = Math.random() * Math.PI * 2, r = Math.random() * 0.55;
      b.life = 0.35 + Math.random() * 0.35; b.size = 0.05 + Math.random() * 0.08; b.up = 2.2 + Math.random() * 2.6;
      b.x = char.position.x + Math.cos(a) * r; b.z = char.position.z + Math.sin(a) * r;
      b.y = char.position.y + Math.max(0.05, uniforms.uGone.value - 0.6 - Math.random() * 0.5);
    }
  }
  return t >= LASTS;
}
function updateBits(dt) {
  let any = false;
  pool.forEach((b, i) => {
    if (b.life > 0) { b.life -= dt; b.y += b.up * dt; any = true; }
    const s = b.life > 0 ? b.size * Math.min(1, b.life / 0.2) : 0;
    bits.setMatrixAt(i, _m.makeScale(s, s, s).setPosition(b.x, b.y, b.z));
  });
  if (any) bits.instanceMatrix.needsUpdate = true;
  bits.visible = any;
}

export { toLight, solid, dissolve, updateBits };
