import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { AMMO_AMOUNT, CONSUMABLES, WEAPONS, WEAPON_NAMES } from '../src/config/items.js';
import { cleanItem, validStack, inReach } from '../src/gameplay/lootRules.js';
import { newer, canStream, validPlayer, followBus } from '../src/network/protocol.js';
import { packBots, unpackBots } from '../src/network/botStream.js';
import { newTrack, advance, clearPath, sample } from '../src/network/motion.js';

test('Every consumable respects its stack limit, including swaps and malformed bot drops', () => {
  for (const name of CONSUMABLES) {
    const cap = WEAPONS[name].stack;
    for (let count = 1; count <= cap; count++) assert.deepEqual(cleanItem({ name, count }), { name, count });
    for (const count of [undefined, NaN, -1, 0, cap + 1, 999, 1.5, '2', null, Infinity]) {
      assert.equal(validStack(name, count), false);
      assert.equal(cleanItem({ name, count }), null);
    }
    assert.equal(cleanItem({ name, ammo: 0 }), null);
  }
});

test('Ground items are copied and validated by kind before creating a model', () => {
  for (const name of WEAPON_NAMES.filter(name => WEAPONS[name].ammo)) {
    const gun = { name, rarity: 'legendary', ammo: 0 };
    assert.deepEqual(cleanItem(gun), gun);
    assert.equal(cleanItem({ ...gun, ammo: WEAPONS[name].mag + 1 }), null);
    assert.equal(cleanItem({ ...gun, rarity: 'invalid' }), null);
  }
  for (const [ammoType, amount] of Object.entries(AMMO_AMOUNT)) {
    assert.deepEqual(cleanItem({ ammoType, amount }), { ammoType, amount });
    assert.equal(cleanItem({ ammoType, amount: 999 }), null);
  }
  for (const item of [null, {}, { name: 'constructor' }, { name: 'PICKAXE' }, { ammoType: 'bogus' }]) {
    assert.equal(cleanItem(item), null);
  }
  const pos = new Vector3(1, 3, 5);
  assert.equal(inReach(pos, pos, 4), true);
  assert.equal(inReach(pos, { ...pos, y: 9 }, 4), false);
  assert.equal(inReach(pos, { ...pos, x: Infinity }, 4), false);
});

test('A stalled peer does not build up obsolete position traffic', () => {
  assert.ok(canStream({ open: true, dataChannel: { bufferedAmount: 0 } }));
  for (const c of [null, { open: false }, { open: true, bufferSize: 1 }, { open: true, dataChannel: { bufferedAmount: 9000 } }]) {
    assert.equal(canStream(c), false);
  }
  for (const seq of [1, 3, null, NaN, 4.5, Infinity]) assert.equal(newer(seq, 3), false);
  assert.ok(newer(5, 3));
  const packet = ['guest', 5, 7, 9, 0, 0, 2, 0, 2, 100, 25, 1];
  assert.ok(validPlayer(packet));
  for (const [i, v] of [[1, Infinity], [2, NaN], [6, 8], [9, 101], [10, 999], [11, null]]) {
    assert.equal(validPlayer(packet.with(i, v)), false);
  }
});

test('Bot stream preserves IDs, held consumables, gliding flags and centimetres on both islands', () => {
  const pos = { x: 2610.423, y: 320.1451, z: -410.375 };
  const bot = { status: 'alive', pos, facing: -2.153, health: 81, shield: 45, using: true, held: 'SMALL SHIELD' };
  const bots = [{ status: 'bus' }, bot, { status: 'dead' }, { ...bot, status: 'gliding', skydive: true }];
  const payload = packBots(bots, 8);
  const state = [2, 2610.42, 320.15, -410.37, -2.15, 8, 81, 45, WEAPON_NAMES.indexOf(bot.held)];
  assert.deepEqual(unpackBots(payload, 4), [[0], state, [3], state.with(0, 1).with(5, 72)]);
  for (const broken of ['!', payload.slice(0, 12), btoa('invalid'), null]) assert.equal(unpackBots(broken, 4), null);
  assert.equal(unpackBots(payload, 3), null);
  assert.equal(unpackBots(payload, 5), null);
});

test('A full 29-bot update remains smaller than JSON with the same precision', () => {
  const bots = Array.from({ length: 29 }, (_, i) => ({
    status: 'alive', pos: { x: -420.15 + i, y: 14.35, z: 312.94 - i },
    facing: -1.32, health: 100, shield: 50, held: 'RANGER AR',
  }));
  const payload = packBots(bots, 0);
  const plain = JSON.stringify(unpackBots(payload, bots.length));
  assert.ok(payload.length < plain.length * 0.75);
});

const actor = () => ({ track: newTrack(), pos: new Vector3(), view: new Vector3() });
test('Movement follows known bends, respects wall gaps and snaps across missing samples', () => {
  const rec = actor();
  const wall = (p, r) => {
    if (Math.abs(p.z) > r || Math.abs(p.x) < 1) return false;
    p.z = p.z < 0 ? -r : r;
    return true;
  };
  sample(rec, 2, 0, -2, true);
  assert.equal(clearPath(rec.view, new Vector3(2, 0, 2), wall), false);
  sample(rec, 2, 0, 2, false);
  advance(rec, 1 / 120, wall);
  assert.deepEqual(rec.view, rec.pos);
  sample(rec, 0, 0, 2, false);
  sample(rec, 0, 0, -2, false);
  advance(rec, 0.025, wall);
  assert.deepEqual(rec.view, new Vector3(0, 0, 2));
  advance(rec, 0.025, wall);
  assert.deepEqual(rec.view, new Vector3(0, 0, 0));
  advance(rec, 0.025, wall);
  assert.deepEqual(rec.view, rec.pos);
});

test('Under sustained jitter, the displayed position catches up without extrapolating', () => {
  for (const fps of [10, 30, 60, 120]) {
    const rec = actor();
    for (let i = 0; i < 5000; i++) {
      if (i % 7) sample(rec, i / 20, 1, 0, false);
      advance(rec, 1 / fps, null);
      assert.ok(rec.view.x <= rec.pos.x && rec.pos.x - rec.view.x < 1);
    }
    advance(rec, 0.1, null);
    assert.deepEqual(rec.view, rec.pos);
  }
});

test('A delayed bus sample never rewinds the route or causes a premature jump', () => {
  let t = 0;
  for (let i = 0; i < 200; i++) {
    const next = followBus(t, 0.05, i < 30 ? 1 : 1.94, 2);
    assert.ok(next >= t && next < 2);
    t = next;
  }
  assert.ok(followBus(t, 0.05, 2.01, 2) >= 2);
  assert.ok(followBus(1, 0.1, 4.5, 6) >= 4.5);
});
