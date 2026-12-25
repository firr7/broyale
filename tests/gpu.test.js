import test from 'node:test';
import assert from 'node:assert/strict';
import { gpuName, startLevel, suggestedLevel } from '../src/engine/gpu.js';

const is = (level, names) => { for (const name of names) assert.equal(suggestedLevel(name), level, name); };

test('real graphics cards, Apple chips and unknown ones start on HIGH', () => is('high', [
  'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x00002504) Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'ANGLE (NVIDIA, NVIDIA GeForce GTX 1650 Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'ANGLE (AMD, AMD Radeon RX 6600 (0x000073FF) Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'ANGLE (AMD, Radeon RX 580 Series Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'ANGLE (AMD, Radeon RX Vega 56 Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'ANGLE (Intel, Intel(R) Arc(TM) A770 Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)', 'Apple GPU', 'NVIDIA GeForce GTX 980, or similar', '',
]));

test('graphics inside the processor and small laptop cards start on BALANCED', () => is('balanced', [
  'ANGLE (NVIDIA, NVIDIA GeForce MX250 Direct3D11 vs_5_0 ps_5_0, D3D11)', 'ANGLE (NVIDIA, NVIDIA GeForce 940MX Direct3D11 vs_5_0 ps_5_0, D3D11)', 'ANGLE (NVIDIA, NVIDIA GeForce GT 1030 Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'ANGLE (Intel, Intel(R) UHD Graphics 770 (0x00004680) Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'ANGLE (Intel, Intel(R) UHD Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x00009A49) Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'ANGLE (Intel, Intel(R) Arc(TM) Graphics (0x00007D55) Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'ANGLE (AMD, AMD Radeon(TM) Graphics (0x00001638) Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'ANGLE (AMD, AMD Radeon(TM) Vega 8 Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'ANGLE (AMD, AMD Radeon 780M Graphics (radeonsi, phoenix), OpenGL 4.6)',
  'ANGLE (Qualcomm, Qualcomm(R) Adreno(TM) X1-85 GPU Direct3D11 vs_5_0 ps_5_0, D3D11)',
]));

test('older laptops and missing cards start on FAST', () => is('fast', [
  'ANGLE (Intel, Intel(R) UHD Graphics 620 (0x00003EA0) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'ANGLE (Intel, Intel(R) HD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)',
  'ANGLE (Intel, Intel(R) HD Graphics 4000 Direct3D11 vs_5_0 ps_5_0, D3D11)', 'ANGLE (Intel, Intel(R) HD Graphics Direct3D11 vs_4_1 ps_4_1, D3D11)',
  'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)', 'ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0, D3D11)', 'llvmpipe (LLVM 17.0.6, 256 bits)',
]));

test('the name is read wherever the browser puts it', () => {
  const gl = (plain, hidden) => ({ RENDERER: 1, getParameter: (p) => (p === 1 ? plain : hidden), getExtension: () => (hidden ? { UNMASKED_RENDERER_WEBGL: 2 } : null) });
  assert.equal(gpuName(gl('WebKit WebGL', 'Apple GPU')), 'Apple GPU');
  assert.equal(gpuName(gl('Intel(R) HD Graphics, or similar', null)), 'Intel(R) HD Graphics, or similar');
  assert.equal(gpuName(gl('WebKit WebGL', null)), '');
  assert.equal(gpuName({ getParameter() { throw Error('lost'); } }), '');
});

test('a saved level is kept, except the old HIGH that was saved without being chosen', () => {
  assert.equal(startLevel({ graphics: 'high', picked: false }, 'balanced'), 'balanced');
  assert.equal(startLevel({ graphics: 'high', picked: true }, 'balanced'), 'high');
  assert.equal(startLevel({ graphics: 'fast', picked: false }, 'high'), 'fast');
  assert.equal(startLevel({ graphics: 'ultra', picked: true }, 'balanced'), 'balanced');
});
