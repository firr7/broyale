import test from 'node:test';
import assert from 'node:assert/strict';
import { progress, awardMatch } from '../src/match/progression.js';

test('beta starts at 1 and ignores corrupt saves', () => {
  for (const n of [NaN, -100, Infinity, 4.2, 0]) assert.deepEqual(progress(n), { total: 0, level: 1, xp: 0 });
});
test('completed matches count personal eliminations and win bonus', () => {
  assert.equal(awardMatch(0, { eliminations: 0, won: false }).gained, 100);
  assert.deepEqual(awardMatch(900, { eliminations: 7, won: true }),
    { total: 2200, level: 3, xp: 200, gained: 1300, leveled: true });
});
test('level 100 caps gains, including on later matches', () => {
  const match = { eliminations: 2, won: true };
  assert.deepEqual(awardMatch(98900, match), { total: 99000, level: 100, xp: 0, gained: 100, leveled: true });
  assert.equal(awardMatch(99000, match).gained, 0);
  assert.equal(progress(150000).level, 100);
});
