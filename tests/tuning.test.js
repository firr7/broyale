import test from 'node:test';
import assert from 'node:assert/strict';
import { defaults, preset, roundValues, applyValues } from '../src/debug/tuning.js';

test('Local presets survive rematches without carrying into multiplayer', () => {
  applyValues(preset, { speedScale: 2, jumpScale: 1.5, health: 55, shield: 90, mats: 800 }, false);
  const local = roundValues(false);
  assert.equal(local.health, 55);
  applyValues(local, { speedScale: 1.25 }, false);
  assert.equal(local.speedScale, 1.25);
  assert.equal(roundValues(false).speedScale, 2);
  const online = roundValues(true);
  applyValues(online, preset, true);
  assert.deepEqual(online, defaults);
  applyValues(preset, defaults, false);
  assert.deepEqual(roundValues(false), defaults);
});

test('Console edits only selected, finite values within playable limits', () => {
  const local = { ...defaults, shield: 37.4 };
  applyValues(local, { health: -1, mats: 2000, jumpScale: Infinity, speedScale: 1.249, alive: false }, false);
  assert.deepEqual(local, { health: 1, shield: 37.4, mats: 999, speedScale: 1.25, jumpScale: 1 });
});
