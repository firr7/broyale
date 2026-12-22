import test from 'node:test';
import assert from 'node:assert/strict';
import { stride, updateFlight } from '../src/character/locomotion.js';
import { remoteSwing } from '../src/network/remoteSwing.js';

test('Run and sprint wrap smoothly in both directions and sprint lifts the knees higher', () => {
  for (const sprint of [0, 0.5, 1]) {
    for (let joint = 0; joint < 3; joint++) {
      const pose = t => stride(t, sprint, joint);
      const h = 1e-5;
      for (let i = -8; i <= 8; i++) {
        const t = Math.PI * i / 4;
        assert.ok(Math.abs(pose(t) - pose(t + Math.PI * 2)) < 1e-6);
        assert.ok(Math.abs(2 * pose(t) - pose(t - h) - pose(t + h)) / h < 0.001);
      }
    }
  }
  assert.ok(stride(Math.PI / 4, 1, 0) < stride(Math.PI / 4, 0, 0) - 0.25);
});

test('Jump leads with the active leg, extends before landing and recovers at different frame rates', () => {
  for (const fps of [30, 60, 120]) {
    for (const lead of [0, 1]) {
      const a = { phase: lead * Math.PI, air: 0 };
      for (let i = 0; i <= fps; i++) {
        const t = i / fps, y = 9.5 * t - 12 * t * t;
        updateFlight(a, Math.max(0, y), y > 0, false, 1 / fps);
        if (i === fps / 5) assert.ok(a.lead === lead && a.air > 0.9 && a.descent === 0);
        if (i === fps * 0.7) assert.ok(a.descent > 0.88);
        if (i === Math.round(fps * 0.87)) assert.ok(a.land > 0.7);
      }
      for (let i = 0; i < fps / 4; i++) updateFlight(a, 0, false, false, 1 / fps);
      assert.equal(a.land, 0);
      assert.ok(a.air < 0.001);
    }
  }
});

test('Stepping off a ledge skips the upward pose and gliding skips the jump', () => {
  const a = { air: 0, phase: 0 };
  updateFlight(a, 9, false, false, 0.05);
  updateFlight(a, 8.6, true, false, 0.05);
  assert.equal(a.descent, 1);
  updateFlight(a, 8, true, true, 0.05);
  updateFlight(a, 0, false, false, 0.05);
  assert.equal(a.land, 0);
});

test('Remote pickaxes start at wind-up on independent clocks and loop on held input', () => {
  const a = {}, b = {};
  assert.equal(remoteSwing(a, true, 3.125), 0);
  assert.equal(remoteSwing(b, true, 3.375), 0);
  assert.equal(remoteSwing(a, true, 3.375), 0.5);
  assert.equal(remoteSwing(a, true, 3.75), 0.25);
  assert.equal(remoteSwing(a, false, 3.8), -1);
  assert.equal(remoteSwing(a, true, 4.1), 0);
});
