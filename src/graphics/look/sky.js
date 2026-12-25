import * as THREE from 'three';
import { shared, glslShared } from './shared.js';

/* The sky: a dome that follows the camera, drawn behind everything (only where nothing else was drawn). */
const sky = new THREE.Mesh(
  new THREE.SphereGeometry(1, 32, 20),
  new THREE.ShaderMaterial({
    uniforms: shared,
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = position;
        vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vDir;
      ${glslShared}
      void main() {
        vec3 d = normalize(vDir);
        vec3 c = lookSky(d);
        float s = max(dot(d, uSunDir), 0.0);
        c += uSunColor * smoothstep(0.99935, 0.9997, s) * 6.0;
        if (d.y > 0.015) {
          // high clouds on a flat layer, with a lit side towards the sun and a grey belly
          vec2 p = d.xz / (d.y + 0.16) * 0.115 + uTime * vec2(0.0011, 0.0006);
          float n = texture2D(uNoise, p).r * 0.58 + texture2D(uNoise, p * 3.1 + 0.2).g * 0.27 + texture2D(uNoise, p * 9.0).r * 0.15;
          float toSun = texture2D(uNoise, p + normalize(uSunDir.xz) * 0.022).r;
          float cover = smoothstep(0.55, 0.68, n) * smoothstep(0.015, 0.16, d.y);
          float lit = clamp(0.62 + (n - toSun) * 2.6, 0.0, 1.0);
          vec3 cloud = mix(vec3(0.62, 0.76, 0.98), vec3(1.42, 1.36, 1.26), lit) + uSunGlow * pow(s, 8.0) * 0.8;
          c = mix(c, cloud, cover * 0.86);
        }
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }),
);
sky.frustumCulled = false;
sky.renderOrder = 3; // last of the solid things (see world/islands.js): only the pixels left empty are painted
sky.visible = false;
sky.matrixAutoUpdate = false;

/** Soft white clouds instead of the flat-shaded ones: light on top, blue-grey underneath, edges that fade. */
const softCloudMaterial = new THREE.ShaderMaterial({
  uniforms: shared,
  transparent: true,
  depthWrite: false,
  vertexShader: /* glsl */`
    varying vec3 vN, vP;
    void main() {
      vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
      vec3 grow = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
      vN = mat3(modelMatrix) * mat3(instanceMatrix) * (normal / (grow * grow));
      vP = w.xyz;
      gl_Position = projectionMatrix * viewMatrix * w;
    }`,
  fragmentShader: /* glsl */`
    varying vec3 vN, vP;
    ${glslShared}
    void main() {
      vec3 n = normalize(vN), toP = vP - cameraPosition;
      float dist = length(toP);
      vec3 d = toP / dist;
      float puff = texture2D(uNoise, vP.xz * 0.02 + vP.y * 0.013 + uTime * 0.002).r;
      float body = smoothstep(0.12, 0.85, abs(dot(n, d)) + (puff - 0.5) * 0.7);
      float light = clamp(0.55 + 0.45 * dot(n, uSunDir) + 0.25 * n.y, 0.0, 1.0);
      vec3 c = mix(vec3(0.55, 0.68, 0.86), vec3(1.32, 1.26, 1.16), light);
      float fog = 1.0 - exp(-uFogK * uFogK * dist * dist);
      c = mix(c, lookSky(d), fog);
      gl_FragColor = vec4(c, body * 0.72 * smoothstep(4.0, 26.0, dist));
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});

/** The storm: rolling violet clouds with veins of light, brighter near the ground, and lightning now and then. */
const stormMaterial = new THREE.ShaderMaterial({
  uniforms: { ...shared, uRadius: { value: 1 } },
  transparent: true,
  depthWrite: false,
  side: THREE.DoubleSide,
  vertexShader: /* glsl */`
    varying vec3 vP; varying vec2 vRound;
    uniform float uRadius;
    void main() {
      vec4 w = modelMatrix * vec4(position, 1.0);
      vP = w.xyz;
      vRound = vec2(uv.x * floor(max(1.0, 6.2832 * uRadius / 110.0) + 0.5), uv.y);
      gl_Position = projectionMatrix * viewMatrix * w;
    }`,
  fragmentShader: /* glsl */`
    varying vec3 vP; varying vec2 vRound;
    ${glslShared}
    void main() {
      vec3 toP = vP - cameraPosition;
      float dist = length(toP);
      vec2 p = vec2(vRound.x, vRound.y * 1.3);
      float warp = texture2D(uNoise, p * 0.5 + uTime * vec2(0.006, -0.018)).g;
      float n1 = texture2D(uNoise, p + vec2(uTime * 0.014, -uTime * 0.03) + warp * 0.25).r;
      float n2 = texture2D(uNoise, p * vec2(2.0, 2.4) - vec2(uTime * 0.022, uTime * 0.05) + warp * 0.3).r;
      float smoke = n1 * 0.62 + n2 * 0.38;
      float vein = pow(max(1.0 - abs(n1 - n2) * 2.2, 0.0), 12.0);
      float low = 1.0 - smoothstep(0.0, 0.62, vRound.y), top = 1.0 - smoothstep(0.55, 1.0, vRound.y);
      float flash = step(0.985, texture2D(uNoise, vec2(floor(uTime * 7.0) * 0.137, floor(vRound.x) * 0.31)).r) ;
      vec3 c = mix(vec3(0.07, 0.02, 0.26), vec3(0.46, 0.20, 1.10), smoothstep(0.22, 0.78, smoke));
      c += vec3(0.55, 0.30, 1.5) * vein * (0.12 + 0.6 * low) + vec3(1.6, 1.4, 2.6) * flash * smoke;
      float a = (0.30 + 0.55 * smoothstep(0.2, 0.75, smoke) + 0.25 * low) * top;
      float fog = 1.0 - exp(-uFogK * uFogK * dist * dist * 0.5);
      c = mix(c, lookSky(toP / dist), fog * 0.75);
      gl_FragColor = vec4(c, clamp(a, 0.0, 0.9) * (1.0 - fog * 0.35));
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});

export { sky, softCloudMaterial, stormMaterial };
