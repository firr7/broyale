import test from 'node:test';
import assert from 'node:assert/strict';
import { WEAPONS } from '../src/config/items.js';
import { TIERS, itemStats, rollTier } from '../src/config/arsenal.js';
import { bearing, splitHit, kickAim, settleAim } from '../src/combat/feedback.js';
import { ridgeHeight } from '../src/world/architecture.js';

const guns = Object.keys(WEAPONS).filter(name => WEAPONS[name].ammo);
test('Every gun improves in damage, reload and accuracy without mutating its base stats', () => {
  for (const name of guns) {
    const base = WEAPONS[name];
    const variants = TIERS.map(rarity => itemStats(name, rarity));
    assert.equal(variants[2].damage, base.damage);
    for (let i = 1; i < variants.length; i++) {
      const a = variants[i - 1], b = variants[i];
      assert.ok(b.damage > a.damage && b.reload < a.reload && b.spread < a.spread);
      assert.equal(b.ammo, base.ammo);
      assert.equal(b.mag, base.mag);
      assert.ok(b.damage * b.pellets * 1.5 < 200);
    }
  }
  assert.equal(itemStats('BANDAGES'), WEAPONS.BANDAGES);
  assert.equal(itemStats('PICKAXE'), WEAPONS.PICKAXE);
});

test('Chests offer more rare and higher tiers than floor drops', () => {
  for (const floor of [true, false]) {
    const tiers = Array.from({ length: 100 }, (_, i) => rollTier(floor, (i + 0.5) / 100));
    assert.deepEqual(TIERS.map(t => tiers.filter(v => t === v).length), floor ? [50, 30, 14, 5, 1] : [12, 35, 32, 16, 5]);
  }
});

test('Recoil is distinct, reduced by aiming and settles independently of frame rate', () => {
  const impulses = new Set();
  for (const name of guns) {
    const a = { up: 0, side: 0 }, b = { ...a }, kick = itemStats(name).kick;
    kickAim(a, kick, false, false, 1);
    impulses.add(a.up);
    kickAim(b, kick, true, true, 1);
    assert.ok(a.up > b.up && a.side > b.side);
    Object.assign(b, a);
    for (let i = 0; i < 60; i++) settleAim(a, 1 / 60);
    settleAim(b, 1);
    assert.ok(a.up < 0.001 && Math.abs(a.up - b.up) < 1e-10);
  }
  assert.equal(impulses.size, guns.length);
});

test('Shield breaks once and floating damage excludes overkill', () => {
  assert.deepEqual(splitHit(30, 12, 100), { absorbed: 12, lost: 18, broken: true });
  assert.deepEqual(splitHit(12, 12, 100), { absorbed: 12, lost: 0, broken: true });
  assert.deepEqual(splitHit(12, 14, 100), { absorbed: 12, lost: 0, broken: false });
  assert.deepEqual(splitHit(15, 0, 3), { absorbed: 0, lost: 3, broken: false });
});

test('Incoming hits rotate with the camera, with forward at twelve o’clock', () => {
  const origin = { x: 10, z: 20 };
  assert.equal(bearing(origin, { x: 10, z: 10 }), 0);
  assert.equal(bearing(origin, { x: 20, z: 20 }), Math.PI / 2);
  assert.equal(bearing(origin, { x: 10, z: 21 }), Math.PI);
  assert.equal(bearing(origin, { x: 5, z: 20 }) + Math.PI / 2, 0);
});

test('Pine lodges have steeper roofs than cottages and workshops', () => {
  assert.ok(ridgeHeight('pines', 14) > ridgeHeight('farm', 14));
  assert.ok(ridgeHeight('farm', 14) > ridgeHeight('industrial', 14));
  assert.equal(ridgeHeight(undefined, 15), 4.5);
});
