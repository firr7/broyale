import * as THREE from 'three';
import { SUN_DIR } from './shared.js';

/* =====================================================================
   After the scene is drawn (in full brightness range, with smoothed edges):
   soft shade in the corners, glow round bright things, rays of the sun, then colours and tone.
   ===================================================================== */
const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const triangle = new THREE.BufferGeometry();
triangle.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
const quad = new THREE.Mesh(triangle);
quad.frustumCulled = false;
const quadScene = new THREE.Scene();
quadScene.add(quad);
const VERT = 'varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const pass = (uniforms, fragmentShader, extra = {}) => new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: `varying vec2 vUv;\n${fragmentShader}`, depthTest: false, depthWrite: false, toneMapped: false, ...extra });
const u = (value) => ({ value });

const DEPTH = /* glsl */`
  uniform sampler2D tDepth; uniform vec4 uProj; uniform float uNear, uFar;
  float depthAt(vec2 uv) { float z = texture2D(tDepth, uv).x; return uNear * uFar / (uFar - z * (uFar - uNear)); }
  vec3 viewAt(vec2 uv, float d) { return vec3((uv * 2.0 - 1.0) * uProj.xy * d, -d); }
`;
const depthUniforms = { tDepth: u(null), uProj: u(new THREE.Vector4()), uNear: u(0.1), uFar: u(1900) };

const ao = pass({ ...depthUniforms, uTexel: u(new THREE.Vector2()) }, /* glsl */`
  ${DEPTH}
  uniform vec2 uTexel;
  void main() {
    float d = depthAt(vUv);
    if (d > 140.0) { gl_FragColor = vec4(1.0); return; }
    vec3 p = viewAt(vUv, d);
    // the surface's direction from the neighbours, on the side without a jump in depth
    float l = depthAt(vUv - vec2(uTexel.x, 0.0)), r = depthAt(vUv + vec2(uTexel.x, 0.0)), b = depthAt(vUv - vec2(0.0, uTexel.y)), t = depthAt(vUv + vec2(0.0, uTexel.y));
    vec3 dx = abs(l - d) < abs(r - d) ? p - viewAt(vUv - vec2(uTexel.x, 0.0), l) : viewAt(vUv + vec2(uTexel.x, 0.0), r) - p;
    vec3 dy = abs(b - d) < abs(t - d) ? p - viewAt(vUv - vec2(0.0, uTexel.y), b) : viewAt(vUv + vec2(0.0, uTexel.y), t) - p;
    vec3 n = normalize(cross(dx, dy));
    float turn = 6.2832 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float radius = 1.7, sum = 0.0;
    vec2 reach = min(radius / (uProj.xy * d) * 0.5, vec2(0.16));
    for (int i = 0; i < 12; i++) {
      float k = (float(i) + 0.5) / 12.0, a = turn + float(i) * 2.39996;
      vec2 uv = vUv + vec2(cos(a), sin(a)) * reach * k;
      vec3 v = viewAt(uv, depthAt(uv)) - p;
      float vv = dot(v, v), vn = dot(v, n) - 0.012 * d * 0.12 - 0.02;
      sum += max(vn, 0.0) / (sqrt(vv) + 0.05) * (1.0 - smoothstep(radius * radius * 0.35, radius * radius * 1.6, vv));
    }
    float shade = clamp(1.0 - sum / 12.0 * 2.5, 0.0, 1.0);
    gl_FragColor = vec4(mix(shade, 1.0, smoothstep(70.0, 140.0, d)), d / 200.0, 0.0, 1.0);
  }`);
const aoBlur = pass({ tAo: u(null), uStep: u(new THREE.Vector2()) }, /* glsl */`
  uniform sampler2D tAo; uniform vec2 uStep;
  void main() {
    vec2 c = texture2D(tAo, vUv).xy;
    float sum = c.x, w = 1.0;
    for (int i = -3; i <= 3; i++) {
      if (i == 0) continue;
      vec2 s = texture2D(tAo, vUv + uStep * float(i)).xy;
      float k = exp(-abs(s.y - c.y) * 200.0 / (0.12 + c.y * 5.0)) * (1.0 - abs(float(i)) * 0.18);
      sum += s.x * k; w += k;
    }
    gl_FragColor = vec4(sum / w, c.y, 0.0, 1.0);
  }`);

const bright = pass({ tScene: u(null), uTexel: u(new THREE.Vector2()) }, /* glsl */`
  uniform sampler2D tScene; uniform vec2 uTexel;
  vec3 at(vec2 o) { vec3 c = min(texture2D(tScene, vUv + o * uTexel).rgb, vec3(24.0)); return c / (1.0 + max(c.r, max(c.g, c.b)) * 0.12); }
  void main() {
    vec3 c = (at(vec2(-1.0, -1.0)) + at(vec2(1.0, -1.0)) + at(vec2(-1.0, 1.0)) + at(vec2(1.0, 1.0))) * 0.25;
    float l = max(c.r, max(c.g, c.b));
    gl_FragColor = vec4(c * smoothstep(1.15, 2.6, l), 1.0);
  }`);
const down = pass({ tIn: u(null), uTexel: u(new THREE.Vector2()) }, /* glsl */`
  uniform sampler2D tIn; uniform vec2 uTexel;
  void main() {
    vec3 c = texture2D(tIn, vUv).rgb * 4.0;
    c += texture2D(tIn, vUv + uTexel * vec2(-1.0, -1.0)).rgb + texture2D(tIn, vUv + uTexel * vec2(1.0, -1.0)).rgb + texture2D(tIn, vUv + uTexel * vec2(-1.0, 1.0)).rgb + texture2D(tIn, vUv + uTexel * vec2(1.0, 1.0)).rgb;
    gl_FragColor = vec4(c / 8.0, 1.0);
  }`);
const up = pass({ tIn: u(null), uTexel: u(new THREE.Vector2()) }, /* glsl */`
  uniform sampler2D tIn; uniform vec2 uTexel;
  void main() {
    vec3 c = vec3(0.0);
    c += texture2D(tIn, vUv + uTexel * vec2(-1.0, 0.0)).rgb + texture2D(tIn, vUv + uTexel * vec2(1.0, 0.0)).rgb + texture2D(tIn, vUv + uTexel * vec2(0.0, 1.0)).rgb + texture2D(tIn, vUv + uTexel * vec2(0.0, -1.0)).rgb;
    c += (texture2D(tIn, vUv + uTexel * vec2(-0.5, 0.5)).rgb + texture2D(tIn, vUv + uTexel * vec2(0.5, 0.5)).rgb + texture2D(tIn, vUv + uTexel * vec2(-0.5, -0.5)).rgb + texture2D(tIn, vUv + uTexel * vec2(0.5, -0.5)).rgb) * 2.0;
    gl_FragColor = vec4(c / 12.0 * 0.85, 1.0);
  }`, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true });

const rays = pass({ tDepth: u(null), uSun: u(new THREE.Vector2()), uAspect: u(1) }, /* glsl */`
  uniform sampler2D tDepth; uniform vec2 uSun; uniform float uAspect;
  void main() {
    vec2 step1 = (uSun - vUv) / 28.0 * 0.9;
    float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float sum = 0.0, k = 1.0;
    for (int i = 0; i < 28; i++) {
      vec2 uv = vUv + step1 * (float(i) + turn);
      float open = step(0.99999, texture2D(tDepth, uv).x);
      vec2 o = (uv - uSun) * vec2(uAspect, 1.0);
      sum += open * exp(-dot(o, o) * 9.0) * k;
      k *= 0.965;
    }
    gl_FragColor = vec4(vec3(sum / 28.0), 1.0);
  }`);

/* Tone and colours of the finished picture: for the last pass below, and as a tone mapping for the levels that draw
   straight to the screen (see drawIsland). */
const GRADE = /* glsl */`
  vec3 lookFit(vec3 v) { return (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.4329510) + 0.238081); }
  vec3 lookGrade(vec3 c) {
    const mat3 a = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
    const mat3 b = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
    c = clamp(b * lookFit(a * (c / 0.6)), 0.0, 1.0);
    // a little more saturation and contrast, cool shadows and warm lights
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = mix(vec3(l), c, 1.1);
    c = mix(c, c * c * (3.0 - 2.0 * c), 0.16);
    return c * mix(vec3(0.95, 0.99, 1.07), vec3(1.035, 1.005, 0.955), smoothstep(0.05, 0.65, l));
  }`;
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace('vec3 CustomToneMapping( vec3 color ) { return color; }',
  `${GRADE}\nvec3 CustomToneMapping( vec3 color ) { return clamp(lookGrade(color * toneMappingExposure), 0.0, 1.0); }`);

const final = pass({
  tScene: u(null), tAo: u(null), tBloom: u(null), tRays: u(null),
  uAo: u(1), uBloom: u(1), uRays: u(0), uExposure: u(1),
}, /* glsl */`
  uniform sampler2D tScene, tAo, tBloom, tRays;
  uniform float uAo, uBloom, uRays, uExposure;
  ${GRADE}
  void main() {
    vec3 c = texture2D(tScene, vUv).rgb;
    float shade = mix(1.0, texture2D(tAo, vUv).x, uAo);
    c *= mix(vec3(0.20, 0.26, 0.36), vec3(1.0), shade); // (shade is never black: it keeps some of the sky's blue)
    c += texture2D(tBloom, vUv).rgb * uBloom;
    c += vec3(1.0, 0.80, 0.52) * texture2D(tRays, vUv).x * uRays;
    c = lookGrade(c * uExposure);
    vec2 q = vUv - 0.5;
    c *= 1.0 - dot(q, q) * 0.34;
    c = clamp(c, 0.0, 1.0);
    c = mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
    c += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0; // no bands in the sky
    gl_FragColor = vec4(c, 1.0);
  }`);

const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
white.needsUpdate = true;
const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
black.needsUpdate = true;

const LEVELS = 5;
let targets = null;
const size = new THREE.Vector2(), sunAt = new THREE.Vector3();
function makeTargets(w, h, samples, wantsDepth) {
  if (targets) for (const t of targets.all) { t.depthTexture?.dispose(); t.dispose(); }
  const all = [];
  const make = (tw, th, extra = {}) => { const t = new THREE.WebGLRenderTarget(Math.max(1, tw), Math.max(1, th), { type: THREE.HalfFloatType, depthBuffer: false, ...extra }); all.push(t); return t; };
  // the depth of every pixel is only read by the corner shade and the sun's rays: without them it isn't copied out each frame
  const depth = wantsDepth ? new THREE.DepthTexture(w, h, THREE.UnsignedIntType) : null;
  const sceneT = make(w, h, { depthBuffer: true, samples, ...(depth ? { depthTexture: depth } : { resolveDepthBuffer: false }) });
  const hw = w >> 1, hh = h >> 1;
  const bloom = Array.from({ length: LEVELS }, (_, i) => make(w >> (i + 1), h >> (i + 1)));
  targets = { w, h, samples, wantsDepth, all, scene: sceneT, depth, aoA: make(hw, hh), aoB: make(hw, hh), bloom, rays: make(w >> 2, h >> 2) };
}

/** The picture the scene is drawn into (made here if needed). */
function sceneTarget(renderer, { samples, ao: shade, rays: beams }) {
  renderer.getDrawingBufferSize(size);
  const wantsDepth = !!(shade || beams);
  if (!targets || targets.w !== size.x || targets.h !== size.y || targets.samples !== samples || targets.wantsDepth !== wantsDepth) makeTargets(size.x, size.y, samples, wantsDepth);
  return targets.scene;
}
function run(renderer, material, target) {
  quad.material = material;
  renderer.setRenderTarget(target);
  renderer.render(quadScene, quadCam);
}

/** Draw the scene with everything on top. `options`: { ao, bloom, rays, samples, exposure }. */
function renderWithPost(renderer, scene, camera, options) {
  sceneTarget(renderer, options);
  const t = targets;
  renderer.info.autoReset = false; // (count the whole frame, not just the last pass)
  renderer.info.reset();
  renderer.setRenderTarget(t.scene);
  renderer.render(scene, camera);
  const clear = renderer.autoClear;
  renderer.autoClear = false;
  const top = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  depthUniforms.tDepth.value = t.depth;
  depthUniforms.uProj.value.set(top * camera.aspect, top, 0, 0);
  depthUniforms.uNear.value = camera.near;
  depthUniforms.uFar.value = camera.far;
  if (options.ao) {
    ao.uniforms.uTexel.value.set(1 / t.w, 1 / t.h);
    run(renderer, ao, t.aoA);
    aoBlur.uniforms.tAo.value = t.aoA.texture;
    aoBlur.uniforms.uStep.value.set(1 / t.aoA.width, 0);
    run(renderer, aoBlur, t.aoB);
    aoBlur.uniforms.tAo.value = t.aoB.texture;
    aoBlur.uniforms.uStep.value.set(0, 1 / t.aoA.height);
    run(renderer, aoBlur, t.aoA);
  }
  if (options.bloom) {
    bright.uniforms.tScene.value = t.scene.texture;
    bright.uniforms.uTexel.value.set(1 / t.w, 1 / t.h);
    run(renderer, bright, t.bloom[0]);
    for (let i = 1; i < LEVELS; i++) {
      down.uniforms.tIn.value = t.bloom[i - 1].texture;
      down.uniforms.uTexel.value.set(1 / t.bloom[i - 1].width, 1 / t.bloom[i - 1].height);
      run(renderer, down, t.bloom[i]);
    }
    for (let i = LEVELS - 1; i > 0; i--) {
      up.uniforms.tIn.value = t.bloom[i].texture;
      up.uniforms.uTexel.value.set(1 / t.bloom[i].width, 1 / t.bloom[i].height);
      run(renderer, up, t.bloom[i - 1]);
    }
  }
  // the sun on screen (or off it, fading out)
  let strength = 0;
  if (options.rays) {
    sunAt.copy(SUN_DIR).transformDirection(camera.matrixWorldInverse);
    if (sunAt.z < -0.05) {
      const x = sunAt.x / -sunAt.z / (top * camera.aspect), y = sunAt.y / -sunAt.z / top;
      strength = 1 - THREE.MathUtils.smoothstep(Math.max(Math.abs(x), Math.abs(y)), 0.9, 1.9);
      if (strength > 0) {
        rays.uniforms.tDepth.value = t.depth;
        rays.uniforms.uSun.value.set(x * 0.5 + 0.5, y * 0.5 + 0.5);
        rays.uniforms.uAspect.value = camera.aspect;
        run(renderer, rays, t.rays);
      }
    }
  }
  final.uniforms.tScene.value = t.scene.texture;
  final.uniforms.tAo.value = options.ao ? t.aoA.texture : white;
  final.uniforms.tBloom.value = options.bloom ? t.bloom[0].texture : black;
  final.uniforms.tRays.value = strength > 0 ? t.rays.texture : black;
  final.uniforms.uAo.value = options.ao ? 0.9 : 0;
  final.uniforms.uBloom.value = options.bloom ? 0.2 : 0;
  final.uniforms.uRays.value = strength * 0.4;
  final.uniforms.uExposure.value = options.exposure;
  run(renderer, final, null);
  renderer.autoClear = clear;
  renderer.info.autoReset = true;
}

/** Build the shader of the sun's rays too: it's only used when the sun is in sight. */
function warmRays(renderer) {
  if (!targets) return;
  rays.uniforms.tDepth.value = targets.depth;
  run(renderer, rays, targets.rays);
  renderer.setRenderTarget(null);
}

export { renderWithPost, sceneTarget, warmRays };
