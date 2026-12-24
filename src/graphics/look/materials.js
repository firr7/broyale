import * as THREE from 'three';
import { shared, glslShared } from './shared.js';

/* =====================================================================
   Look: the shader of every solid thing in the game.
   MeshStandardMaterial gets the shared part (haze in the sky's colour, cloud shadows, sharp shadows near the
   player); a material marked with userData.look adds its own: ground, water, leaves, walls, characters…
   With the look off the original three.js shader is compiled, exactly as before.
   ===================================================================== */
const lookState = { on: false, lite: false }; // lite (FAST): the same colours with far fewer texture reads per pixel
const seen = new Set(); // materials compiled so far: they need a new program when the look is switched

const LIGHTS = THREE.ShaderChunk.lights_fragment_begin;
const LOOP_START = LIGHTS.lastIndexOf('#pragma unroll_loop_start', LIGHTS.indexOf('i < NUM_DIR_LIGHTS'));
const LOOP_END = LIGHTS.indexOf('#pragma unroll_loop_end', LOOP_START) + '#pragma unroll_loop_end'.length;
/* The island has two shadow maps for the same sun: the whole island (drawn once) and a sharp one around the player.
   Light 0 is the sun; light 1 gives no light of its own, it only carries the sharp map. */
const SUN = /* glsl */`
#if NUM_DIR_LIGHT_SHADOWS > 0
  directionalLight = directionalLights[0];
  getDirectionalLightInfo(directionalLight, directLight);
  if (receiveShadow) {
    #if NUM_DIR_LIGHT_SHADOWS > 1
      vec2 nearEdge = abs(vDirectionalShadowCoord[1].xy * 2.0 - 1.0);
      float isNear = 1.0 - smoothstep(0.82, 0.98, max(nearEdge.x, nearEdge.y));
      if (isNear > 0.0) {
        directionalLightShadow = directionalLightShadows[1];
        lookShadow = getShadow(directionalShadowMap[1], directionalLightShadow.shadowMapSize, 1.0, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[1]);
      }
      if (isNear < 1.0) {
        directionalLightShadow = directionalLightShadows[0];
        lookShadow = mix(getShadow(directionalShadowMap[0], directionalLightShadow.shadowMapSize, 1.0, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[0]), lookShadow, isNear);
      }
    #else
      directionalLightShadow = directionalLightShadows[0];
      lookShadow = getShadow(directionalShadowMap[0], directionalLightShadow.shadowMapSize, 1.0, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[0]);
    #endif
  }
  lookShadow *= lookCloudShade(lookPos.xz - uSunDir.xz * (lookPos.y / uSunDir.y));
  directLight.color *= lookShadow;
  RE_Direct(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
#else
`;
const LIGHTS_NEW = `${LIGHTS.slice(0, LOOP_START)}${SUN}${LIGHTS.slice(LOOP_START, LOOP_END)}\n#endif${LIGHTS.slice(LOOP_END)}`;

const FRAGMENT_TOP = /* glsl */`
${glslShared}
float lookShadow = 1.0;
vec3 lookDir, lookPos;
/** Bend the surface a little by a slope given in world space. */
vec3 lookBump(vec3 n, vec3 slope) { return normalize(n - (viewMatrix * vec4(slope, 0.0)).xyz); }
`;
/* Before the light: where this pixel is in the world. (The view matrix only turns and moves, so its transpose turns back.) */
const WHERE = /* glsl */`
lookDir = (vec4(-vViewPosition, 0.0) * viewMatrix).xyz;
lookPos = cameraPosition + lookDir;
float lookDist = length(lookDir);
`;
const HAZE = /* glsl */`
#ifdef USE_FOG
  float lookFog = 1.0 - exp(-uFogK * uFogK * lookDist * lookDist);
  #ifdef LOOK_LITE
    outgoingLight = mix(outgoingLight, lookHaze(lookDir / max(lookDist, 0.001)), lookFog);
  #else
    if (lookFog > 0.002) outgoingLight = mix(outgoingLight, lookSky(lookDir / lookDist), lookFog); // (closer than 40 m there's none to see)
  #endif
#endif
#include <opaque_fragment>
`;

const WIND = /* glsl */`
/** Sideways push of the wind at a point: slow gusts crossing the island plus a quick flutter. */
vec2 lookWind(vec3 p) {
  float gust = sin(p.x * 0.045 + uTime * 0.9) * 0.5 + sin(p.z * 0.06 - p.x * 0.02 + uTime * 1.35) * 0.5;
  float flutter = sin(uTime * 3.1 + p.x * 0.7 + p.y * 0.9) * 0.35;
  return vec2(0.8, 0.45) * (0.45 + gust * 0.55 + flutter * 0.4);
}
`;

/* Each kind: extra GLSL at the marked points. `color` runs before the light, `after` on the lit colour. */
const KINDS = {
  /* ---------- ground: patches of drier and greener grass, grains of sand and earth, wet sand at the waterline ---------- */
  terrain: {
    color: /* glsl */`
      vec2 gp = lookPos.xz;
      float nBig = texture2D(uNoise, gp * 0.0062).r, nMid = texture2D(uNoise, gp * 0.031 + 0.37).g;
      // (turned differently and never tiled finely, or the pattern's repeats would show as a grid)
      #ifdef LOOK_LITE
        vec4 nFine = vec4(0.5), nTiny = vec4(0.5);
      #else
        vec4 nFine = texture2D(uNoise, mat2(0.8, 0.6, -0.6, 0.8) * gp * 0.087), nTiny = texture2D(uNoise, mat2(0.28, 0.96, -0.96, 0.28) * gp * 0.293);
      #endif
      vec3 ground = diffuseColor.rgb;
      float grassy = smoothstep(0.02, 0.09, ground.g - ground.r);
      float sandy = smoothstep(0.16, 0.34, ground.r) * (1.0 - grassy);
      float closeUp = 1.0 - smoothstep(25.0, 110.0, lookDist);
      vec3 lush = ground * vec3(0.86, 0.98, 0.78), dry = ground * vec3(1.45, 1.10, 0.86);
      vec3 meadow = mix(lush, dry, smoothstep(0.32, 0.72, nBig * 0.65 + nMid * 0.35));
      meadow *= mix(0.86, 1.14, nFine.r) * mix(1.0, mix(0.82, 1.18, nTiny.g), closeUp * 0.8);
      vec3 bare = ground * mix(0.86, 1.14, nMid) * mix(1.0, mix(0.86, 1.14, nTiny.r), closeUp);
      ground = mix(bare, meadow, grassy);
      // wet, darker sand where the waves reach
      float reach = -9.55 + 0.35 * sin(uTime * 0.6 + gp.x * 0.05 + gp.y * 0.04) + (nMid - 0.5) * 0.7;
      float wet = 1.0 - smoothstep(reach - 0.35, reach + 0.5, lookPos.y);
      ground *= mix(1.0, 0.58, wet);
      roughnessFactor = mix(1.0, 0.28, wet);
      diffuseColor.rgb = ground;`,
    normal: /* glsl */`
      #ifndef LOOK_LITE
      vec2 grain = (nFine.ba - 0.5) * 0.32 + (nTiny.ba - 0.5) * 0.3 * closeUp;
      grain += vec2(0.8, 0.6) * cos(dot(gp, vec2(0.8, 0.6)) * 2.6 + nMid * 9.0) * 0.1 * sandy * closeUp * (1.0 - wet) * (1.0 - smoothstep(-7.0, -3.0, lookPos.y)); // (ripples on the beach only)
      normal = lookBump(normal, vec3(grain.x, 0.0, grain.y) * (1.0 - smoothstep(90.0, 260.0, lookDist)));
      #endif`,
  },

  /* ---------- sea and lagoon: moving waves, sky reflections, sparkle of the sun, foam rolling onto the beach ---------- */
  sea: {
    vertexTop: 'attribute float aShore;\nvarying float vShore;',
    vertex: 'vShore = aShore;',
    top: 'varying float vShore;',
    color: 'roughnessFactor = 1.0;',
    after: /* glsl */`
      vec2 wp = lookPos.xz;
      vec3 V = -lookDir / max(lookDist, 0.001);
      vec4 w1 = texture2D(uNoise, wp * 0.0105 + uTime * vec2(0.0062, 0.0035));
      vec4 w2 = texture2D(uNoise, wp * 0.027 + uTime * vec2(-0.0085, 0.0098));
      #ifdef LOOK_LITE
        vec4 w3 = w2;
      #else
        vec4 w3 = texture2D(uNoise, wp * 0.094 + uTime * vec2(0.021, -0.017));
      #endif
      vec2 slope = (w1.ba - 0.5) * 0.34 + (w2.ba - 0.5) * 0.3 + (w3.ba - 0.5) * 0.3 * (1.0 - smoothstep(60.0, 420.0, lookDist));
      vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));
      float facing = max(dot(N, V), 0.0);
      float fresnel = 0.02 + 0.85 * pow(1.0 - facing, 5.0);
      vec3 body = diffuseColor.rgb;
      // sea bed showing through in the shallows, darker blue in the deep
      float deep = smoothstep(6.0, 60.0, vShore);
      body = mix(body * 1.06, vec3(0.006, 0.105, 0.20), deep * 0.72);
      body *= mix(0.78, 1.3, w1.r * 0.6 + w2.r * 0.4);
      #ifndef LOOK_LITE
        float caustic = pow(1.0 - abs(texture2D(uNoise, wp * 0.052 + uTime * 0.011).r - texture2D(uNoise, wp * 0.052 - uTime * 0.012 + 0.31).r), 14.0);
        body += vec3(0.16, 0.26, 0.22) * caustic * (1.0 - smoothstep(4.0, 26.0, vShore)) * lookShadow;
      #endif
      vec3 lit = body * (0.62 + 0.85 * lookShadow);
      lit += vec3(0.0, 0.10, 0.09) * smoothstep(0.55, 0.9, w2.r) * (1.0 - fresnel) * lookShadow;
      vec3 R = reflect(-V, N);
      R.y = abs(R.y);
      outgoingLight = mix(lit, lookSky(normalize(R)), fresnel);
      float sparkle = max(dot(normalize(R), uSunDir), 0.0);
      outgoingLight += uSunColor * (pow(sparkle, 700.0) * 5.0 + pow(sparkle, 60.0) * 0.12) * lookShadow;
      // foam: a lacy edge on the sand and rows of waves coming in
      #ifdef LOOK_LITE
        float lace = w2.r * 0.55 + w1.g * 0.45;
      #else
        float lace = w3.r * 0.55 + texture2D(uNoise, wp * 0.19 - uTime * 0.013).g * 0.45;
      #endif
      float roll = sin(vShore * 0.42 + uTime * 0.85 + w1.r * 7.0);
      float rows = smoothstep(0.72, 1.0, roll) * (1.0 - smoothstep(7.0, 30.0, vShore)) * smoothstep(0.38, 0.62, lace);
      float edge = 1.0 - smoothstep(0.4 + 1.1 * sin(uTime * 0.85 + w1.r * 7.0), 2.6, vShore + lace * 2.2 - 0.8);
      float crest = smoothstep(0.8, 0.93, w2.r * 0.55 + w1.r * 0.45) * smoothstep(0.45, 0.7, lace) * 0.5 * deep;
      float foam = clamp(rows * 0.85 + edge + crest, 0.0, 1.0) * (1.0 - smoothstep(260.0, 700.0, lookDist));
      outgoingLight = mix(outgoingLight, vec3(0.86, 0.95, 0.96) * (0.5 + 0.75 * lookShadow), foam * 0.88);`,
  },
  /* ponds and fountains */
  pond: {
    color: 'roughnessFactor = 1.0;',
    after: /* glsl */`
      vec3 V = -lookDir / max(lookDist, 0.001);
      vec4 w1 = texture2D(uNoise, lookPos.xz * 0.09 + uTime * vec2(0.012, 0.008)), w2 = texture2D(uNoise, lookPos.xz * 0.2 - uTime * vec2(0.015, 0.02));
      vec2 slope = (w1.ba - 0.5) * 0.35 + (w2.ba - 0.5) * 0.3;
      vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));
      float fresnel = 0.04 + 0.8 * pow(1.0 - max(dot(N, V), 0.0), 4.0);
      vec3 R = reflect(-V, N);
      R.y = abs(R.y);
      R = normalize(R);
      float caustic = pow(1.0 - abs(w1.r - w2.g), 9.0);
      outgoingLight = mix(outgoingLight * 0.9 + vec3(0.10, 0.22, 0.22) * caustic, lookSky(R), fresnel);
      outgoingLight += uSunColor * pow(max(dot(R, uSunDir), 0.0), 500.0) * 4.0 * lookShadow;`,
  },

  /* ---------- plants ---------- */
  leaf: {
    top: 'varying vec3 vLeaf;',
    vertexTop: `varying vec3 vLeaf;\n${WIND}`,
    vertex: /* glsl */`
      vLeaf = position;
      #ifdef USE_INSTANCING
        vec3 treeAt = instanceMatrix[3].xyz;
        float grown = length(instanceMatrix[0].xyz);
        // move in the world, whatever way this crown is turned and stretched
        vec3 push = vec3(lookWind(treeAt), 0.0).xzy * vec3(0.16, 0.0, 0.16) * (0.6 + 0.4 * position.y);
        push.y = sin(uTime * 1.7 + treeAt.x + position.x * 3.0) * 0.045;
        transformed += (vec4(push, 0.0) * instanceMatrix).xyz / max(grown * grown, 0.01);
      #endif`,
    color: /* glsl */`
      vec3 leafN = abs(normalize((vec4(normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))), 0.0) * viewMatrix).xyz));
      vec2 lp = leafN.y > max(leafN.x, leafN.z) ? lookPos.xz : (leafN.x > leafN.z ? lookPos.zy : lookPos.xy);
      float nLeaf = texture2D(uNoise, lp * 0.09).r;
      #ifdef LOOK_LITE
        float nLeaf2 = 0.49;
      #else
        float nLeaf2 = texture2D(uNoise, lp * 0.62).g;
      #endif
      float closeLeaf = 1.0 - smoothstep(20.0, 90.0, lookDist);
      float up = smoothstep(-0.9, 0.95, vLeaf.y);
      diffuseColor.rgb *= mix(vec3(0.62, 0.72, 0.74), vec3(1.34, 1.2, 0.98), up) * mix(0.88, 1.14, nLeaf) * mix(1.0, mix(0.8, 1.2, smoothstep(0.36, 0.62, nLeaf2)), closeLeaf);`,
    normal: 'normal = lookBump(normal, vec3(nLeaf2 - 0.5, 0.0, nLeaf2 - 0.5) * 0.5 * closeLeaf);',
    after: /* glsl */`
      // the sun shining through the leaves when you look towards it, and a bright outline
      float through = pow(max(dot(lookDir / max(lookDist, 0.001), uSunDir), 0.0), 3.0);
      float outline = pow(1.0 - max(dot(normal, normalize(vViewPosition)), 0.0), 3.0);
      outgoingLight += diffuseColor.rgb * vec3(1.0, 0.95, 0.35) * uSunColor * (0.10 * through + 0.16 * through * outline) * (0.35 + 0.65 * lookShadow);
      outgoingLight += diffuseColor.rgb * uMid * outline * 0.35;`,
  },
  tuft: {
    top: 'varying float vTuft;',
    vertexTop: `varying float vTuft;\n${WIND}`,
    vertex: /* glsl */`
      vTuft = smoothstep(-0.2, 1.0, position.y);
      #ifdef USE_INSTANCING
        transformed.xz += lookWind(instanceMatrix[3].xyz) * 0.28 * vTuft * vTuft;
      #endif`,
    color: 'diffuseColor.rgb *= mix(vec3(0.7, 0.78, 0.7), vec3(1.7, 1.55, 1.05), vTuft);',
    normal: 'normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);',
  },
  /* the grass around the player: see grass.js */
  grass: {
    top: 'varying vec3 vBlade;',
    vertexTop: /* glsl */`
      attribute vec4 aSpot; // where in the repeating patch (0–1), turn, size
      uniform sampler2D uLand;
      uniform vec4 uLandArea; // centre x, z, half size, patch size
      uniform vec2 uGrassAt;
      varying vec3 vBlade;
      ${WIND}`,
    vertexNormal: 'objectNormal = vec3(0.0, 1.0, 0.0);',
    vertex: /* glsl */`
      float patchSize = uLandArea.w;
      vec2 spot = uGrassAt + (fract(aSpot.xy - uGrassAt / patchSize + 0.5) - 0.5) * patchSize;
      vec4 land = texture2D(uLand, (spot - uLandArea.xy) / (2.0 * uLandArea.z) + 0.5);
      float edge = 1.0 - smoothstep(0.34, 0.49, length(spot - uGrassAt) / patchSize);
      float green = smoothstep(0.035, 0.10, land.g - land.r);
      float clump = texture2D(uNoise, spot * 0.021).g;
      float size = aSpot.w * edge * green * mix(0.45, 1.25, smoothstep(0.3, 0.7, clump));
      float turn = aSpot.z * 6.2832, ct = cos(turn), st = sin(turn);
      vec3 blade = vec3(position.x * ct - position.z * st, position.y, position.x * st + position.z * ct) * size;
      vec3 root = vec3(spot.x, land.a - 0.06, spot.y);
      blade.xz += lookWind(root) * 0.24 * position.y * position.y * size;
      transformed = size < 0.12 ? vec3(0.0, -200.0, 0.0) : root + blade;
      float flower = step(0.965, fract(aSpot.z * 91.7)) * step(0.7, position.y);
      vec3 petal = fract(aSpot.z * 37.1) > 0.5 ? vec3(0.95, 0.85, 0.30) : vec3(0.92, 0.88, 0.95);
      float nb = texture2D(uNoise, spot * 0.0062).r;
      vec3 soil = land.rgb * mix(vec3(0.86, 0.98, 0.78), vec3(1.45, 1.10, 0.86), smoothstep(0.32, 0.72, nb));
      vBlade = mix(soil * mix(0.66, 1.45, position.y) * (0.85 + 0.3 * fract(aSpot.z * 13.0)), petal, flower);`,
    color: 'diffuseColor.rgb = vBlade;',
    normal: 'normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);',
    after: 'outgoingLight += vBlade * uSunColor * vec3(1.0, 0.95, 0.4) * 0.06 * pow(max(dot(lookDir / max(lookDist, 0.001), uSunDir), 0.0), 2.0) * lookShadow;',
  },

  /* ---------- walls, wood, rock: stains, grain and tiny bumps, so big flat faces are not one plain colour ---------- */
  surface: {
    color: /* glsl */`
      vec3 faceN = abs(normalize((vec4(normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))), 0.0) * viewMatrix).xyz));
      vec2 sp = faceN.y > 0.6 ? lookPos.xz : vec2(faceN.x > faceN.z ? lookPos.z : lookPos.x, lookPos.y);
      vec4 stain = texture2D(uNoise, sp * 0.043);
      #ifdef LOOK_LITE
        diffuseColor.rgb *= mix(0.9, 1.1, stain.r);
        roughnessFactor = clamp(roughnessFactor * mix(0.86, 1.1, stain.g), 0.05, 1.0);
      #else
      vec4 grainy = texture2D(uNoise, mat2(0.8, 0.6, -0.6, 0.8) * sp * 0.19);
      float closeWall = 1.0 - smoothstep(18.0, 90.0, lookDist);
      float streak = texture2D(uNoise, vec2(sp.x * 0.35, sp.y * 0.03)).g;
      diffuseColor.rgb *= mix(0.93, 1.07, stain.r) * mix(1.0, mix(0.93, 1.07, grainy.g), closeWall) * mix(1.0, mix(0.96, 1.03, streak), step(faceN.y, 0.6));
      roughnessFactor = clamp(roughnessFactor * mix(0.86, 1.1, stain.g), 0.05, 1.0);
      #endif`,
    normal: /* glsl */`
      #ifndef LOOK_LITE
      vec2 gr = (grainy.ba - 0.5) * 0.16 * closeWall;
      normal = lookBump(normal, faceN.y > 0.6 ? vec3(gr.x, 0.0, gr.y) : (faceN.x > faceN.z ? vec3(0.0, gr.y, gr.x) : vec3(gr.x, gr.y, 0.0)));
      #endif`,
  },

  /* ---------- characters: a cool outline from the sky and a warm one from the sun, to stand out from the island ---------- */
  character: {
    color: 'diffuseColor.rgb *= 1.12;',
    after: /* glsl */`
      vec3 vd = normalize(vViewPosition);
      float rimC = pow(1.0 - max(dot(normal, vd), 0.0), 3.2);
      vec3 upV = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz, sunV = (viewMatrix * vec4(uSunDir, 0.0)).xyz;
      outgoingLight += rimC * (uMid * 0.42 * (0.5 + 0.5 * dot(normal, upV)) + uSunColor * 0.16 * max(dot(normal, sunV) + 0.25, 0.0) * lookShadow) * (0.35 + diffuseColor.rgb);`,
  },
};

function patch(shader, material) {
  Object.assign(shader.uniforms, shared, material.userData.uniforms);
  if (!lookState.on) return;
  const k = KINDS[material.userData.look] || {};
  let v = shader.vertexShader, f = shader.fragmentShader;
  if (k.vertexTop || k.vertex) {
    v = `uniform float uTime;\nuniform sampler2D uNoise;\n${k.vertexTop || ''}\n${v}`;
    if (k.vertexNormal) v = v.replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${k.vertexNormal}`);
    v = v.replace('#include <begin_vertex>', `#include <begin_vertex>\n${k.vertex || ''}`);
  }
  f = f.replace('#include <common>', `#include <common>\n${FRAGMENT_TOP}\n${k.top || ''}`)
    .replace('#include <normal_fragment_begin>', `${WHERE}\n${k.color || ''}\n#include <normal_fragment_begin>\n${k.normal || ''}`)
    .replace('#include <lights_fragment_begin>', LIGHTS_NEW)
    .replace('#include <opaque_fragment>', `${k.after || ''}\n${HAZE}`)
    .replace('#include <fog_fragment>', '');
  shader.vertexShader = v;
  shader.fragmentShader = lookState.lite ? `#define LOOK_LITE\n${f}` : f;
}

THREE.MeshStandardMaterial.prototype.onBeforeCompile = function onBeforeCompile(shader) { seen.add(this); patch(shader, this); };
THREE.MeshStandardMaterial.prototype.customProgramCacheKey = function customProgramCacheKey() { return lookState.on ? `look:${this.userData.look || ''}${lookState.lite ? ':lite' : ''}` : 'plain'; };

/** Compile everything again with the other set of shaders (both stay ready, so the second switch is instant). */
function setLookShaders(on, lite = false) {
  if (lookState.on === on && lookState.lite === lite) return;
  lookState.on = on;
  lookState.lite = lite;
  for (const m of seen) m.needsUpdate = true;
}
const lookKind = (material, kind, uniforms) => {
  material.userData.look = kind;
  if (uniforms) material.userData.uniforms = uniforms;
  return material;
};

export { lookState, setLookShaders, lookKind };
