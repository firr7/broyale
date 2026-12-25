import * as THREE from 'three';

/* =====================================================================
   Look: what every shader of the new graphics shares — the sun, the sky's colours, the time and one small
   noise texture (made here, so nothing to download).
   ===================================================================== */
const SUN_DIR = new THREE.Vector3(-330, 360, 262).normalize();

/** 256×256 noise that repeats without seams: r, g two different noises, b, a the slope of r (for bumps and waves). */
function makeNoise() {
  const N = 256;
  let seed = 4242;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const layer = (cells) => {
    const grid = Float32Array.from({ length: cells * cells }, rnd);
    const out = new Float32Array(N * N);
    for (let y = 0; y < N; y++) {
      const gy = (y / N) * cells, y0 = Math.floor(gy), fy = gy - y0, sy = fy * fy * (3 - 2 * fy);
      for (let x = 0; x < N; x++) {
        const gx = (x / N) * cells, x0 = Math.floor(gx), fx = gx - x0, sx = fx * fx * (3 - 2 * fx);
        const at = (i, j) => grid[((y0 + j) % cells) * cells + ((x0 + i) % cells)];
        out[y * N + x] = (at(0, 0) * (1 - sx) + at(1, 0) * sx) * (1 - sy) + (at(0, 1) * (1 - sx) + at(1, 1) * sx) * sy;
      }
    }
    return out;
  };
  const fbm = () => {
    const sum = new Float32Array(N * N);
    let k = 0.5, total = 0;
    for (const cells of [4, 8, 16, 32, 64]) {
      const l = layer(cells);
      for (let i = 0; i < sum.length; i++) sum[i] += l[i] * k;
      total += k;
      k *= 0.55;
    }
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < sum.length; i++) { sum[i] /= total; lo = Math.min(lo, sum[i]); hi = Math.max(hi, sum[i]); }
    for (let i = 0; i < sum.length; i++) sum[i] = (sum[i] - lo) / (hi - lo);
    return sum;
  };
  const r = fbm(), g = fbm();
  const px = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      const dx = r[y * N + ((x + 1) % N)] - r[y * N + ((x + N - 1) % N)];
      const dy = r[((y + 1) % N) * N + x] - r[((y + N - 1) % N) * N + x];
      px[i * 4] = r[i] * 255;
      px[i * 4 + 1] = g[i] * 255;
      px[i * 4 + 2] = Math.max(0, Math.min(255, 127.5 + dx * 900));
      px[i * 4 + 3] = Math.max(0, Math.min(255, 127.5 + dy * 900));
    }
  }
  const t = new THREE.DataTexture(px, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

const c = (hex, k = 1) => new THREE.Color(hex).multiplyScalar(k);
/** Shared by reference: one change here reaches every material. */
const shared = {
  uTime: { value: 0 },
  uSunDir: { value: SUN_DIR },
  uNoise: { value: makeNoise() },
  uZenith: { value: c('#1c6ad6', 1.0) },
  uMid: { value: c('#4fb0f4', 1.12) },
  uHorizon: { value: c('#9bd6f3', 1.0) },
  uSunGlow: { value: c('#ffcf8c', 1.1) },
  uSunColor: { value: c('#ffdca4', 4.7) },
  uFogK: { value: 0.00108 },
  uNearFade: { value: 0 }, // half size of the sharp shadow area (0: off)
};

const glslShared = /* glsl */`
uniform float uTime, uFogK, uNearFade;
uniform vec3 uSunDir, uZenith, uMid, uHorizon, uSunGlow, uSunColor;
uniform sampler2D uNoise;
/** The clear sky in a direction. The haze far away is this same colour, so the island melts into it. */
#ifdef LOOK_LITE
/** FAST: the haze's colour (things are seen near or below the horizon), without the costly powers. */
vec3 lookHaze(vec3 d) {
  float t = clamp(-d.y * 2.4, 0.0, 1.0), up = clamp(d.y * 3.2, 0.0, 1.0), s = max(dot(d, uSunDir), 0.0);
  s *= s; s *= s;
  return mix(mix(uHorizon, uMid, up * (2.0 - up) * 0.9), uMid * 0.78, t * t * (3.0 - 2.0 * t)) + uSunGlow * s * s * 0.12;
}
#endif
vec3 lookSky(vec3 d) {
  float h = max(d.y, 0.0);
  vec3 c = mix(uHorizon, uMid, 1.0 - exp(-h * 5.5));
  c = mix(c, uZenith, smoothstep(0.08, 0.85, h));
  c = mix(c, uMid * 0.78, smoothstep(0.0, 0.42, -d.y)); // haze over land and sea seen from above: bluer, less white
  float s = max(dot(d, uSunDir), 0.0);
  #ifdef LOOK_LITE
    float s2 = s * s, s4 = s2 * s2;
    return c + uSunGlow * s4 * s2 * s * 0.15;
  #else
    float low = max(dot(normalize(d.xz + 1e-5), normalize(uSunDir.xz)), 0.0) * exp(-h * 3.0);
    return c + uSunGlow * (low * low * low * 0.10 + pow(s, 7.0) * 0.12 + pow(s, 60.0) * 0.3);
  #endif
}
/** Drifting shadows of the clouds, very soft: 1 in the sun, 0.8 under a cloud. */
float lookCloudShade(vec2 p) {
  #ifdef LOOK_LITE
    return 0.95;
  #endif
  float n = texture2D(uNoise, p * 0.00115 + uTime * vec2(0.0011, 0.0006)).r;
  return 1.0 - 0.2 * smoothstep(0.52, 0.72, n);
}
`;

export { SUN_DIR, shared, glslShared };
