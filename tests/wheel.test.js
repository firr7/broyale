import test from 'node:test';
import assert from 'node:assert/strict';
import { wheelStepper } from '../src/input/wheel.js';

/** Plays events (px, ms since the last one, extra fields) and adds up the steps. */
const play = (events) => {
  const step = wheelStepper();
  let at = 1000;
  return events.map(([delta, wait, more = {}]) => { at += wait; return step({ deltaX: 0, deltaY: delta, shiftKey: false, timeStamp: at, ...more }); });
};
const sum = (list) => list.reduce((a, b) => a + b, 0);

test('a mouse wheel moves one slot per notch, however fast it turns', () => {
  const notch = (way) => ({ wheelDeltaY: -120 * way });
  assert.deepEqual(play([[100, 400, notch(1)], [100, 400, notch(1)], [-100, 400, notch(-1)]]), [1, 1, -1]);
  assert.equal(sum(play(Array.from({ length: 6 }, () => [120, 12, notch(1)]))), 6);
  // browsers that don't say how many notches: by the size of the step
  assert.deepEqual(play([[100, 20], [100, 20], [-100, 20]]), [1, 1, -1]);
  // a mouse on a Mac: a few pixels per notch
  assert.deepEqual(play([[4, 300, { wheelDeltaY: -12 }], [4, 300, { wheelDeltaY: -12 }]]), [1, 1]);
});

test('a swipe on a trackpad moves a slot or two, not the whole bar', () => {
  const swipe = [2, 6, 14, 22, 26, 24, 20, 17, 14, 11, 9, 7, 5, 4, 3, 2, 1].map((px) => [px, 16, { wheelDeltaY: -3 * px }]);
  const steps = play(swipe);
  assert.ok(sum(steps) >= 1 && sum(steps) <= 2, `${steps}`);
  assert.equal(sum(play(swipe.map(([px, wait]) => [-px, wait, { wheelDeltaY: 3 * px }]))), -sum(steps));
  // resting fingers send a pixel now and then: nothing
  assert.equal(sum(play(Array.from({ length: 10 }, () => [1, 200, { wheelDeltaY: -3 }]))), 0);
});

test('with Shift held the wheel still works where the system turns it sideways', () => {
  assert.deepEqual(play([[0, 300, { deltaX: 100, wheelDeltaX: -120, shiftKey: true }], [0, 300, { deltaX: 100, wheelDeltaX: -120 }]]), [1, 0]);
});
