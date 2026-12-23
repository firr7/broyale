import test from 'node:test';
import assert from 'node:assert/strict';
import { ACTIONS, assign, bind, bindable, bound, actionFor, cleanBindings, defaultBindings, keyName, codeName, resetBindings } from '../src/input/bindings.js';

const codes = (map) => Object.values(map).flat().filter(Boolean);
const unique = (map) => assert.equal(new Set(codes(map)).size, codes(map).length, 'A key does one thing only');

test('Default keys are valid, unique and cover every action', () => {
  const map = defaultBindings();
  unique(map);
  assert.ok(codes(map).every(bindable));
  assert.ok(ACTIONS.every(({ id }) => map[id][0]));
});

test('A key taken from another action swaps with the old one', () => {
  const map = defaultBindings();
  assert.equal(assign(map, 'jump', 0, 'KeyE'), 'interact');
  assert.deepEqual([map.jump[0], map.interact[0]], ['KeyE', 'Space']);
  assert.equal(assign(map, 'crouch', 0, 'KeyC'), '', 'Swapping the two keys of one action');
  assert.deepEqual(map.crouch, ['KeyC', 'ControlLeft']);
  assert.equal(assign(map, 'reload', 1, 'KeyG'), 'edit');
  assert.deepEqual(map.edit, [null, null], 'An added alternative leaves the other action without its key');
  unique(map);
});

test('Damaged or old saves never produce duplicates or reserved keys', () => {
  for (const bad of [null, 5, 'x', [], { jump: 'Space' }, { jump: [{}, 7] }]) unique(cleanBindings(bad));
  const map = cleanBindings({ jump: ['KeyW', 'Escape'], fire: ['Mouse9', 'Mouse3'], sprint: ['ShiftRight'], nonsense: ['KeyP'] });
  assert.deepEqual(map.jump, ['KeyW', null]);
  assert.deepEqual(map.forward, [null, null], 'A default gives way to the player\'s choice');
  assert.deepEqual(map.fire, [null, 'Mouse3']);
  assert.deepEqual(map.sprint, ['ShiftLeft', null]);
  assert.equal(map.nonsense, undefined);
  unique(map);
});

test('Bindings drive lookups and the names on screen', () => {
  assert.equal(keyName('slots'), '1-5');
  assert.equal(keyName('move', { short: true }), 'WASD');
  assert.equal(actionFor('ShiftRight'), 'sprint');
  assert.deepEqual(bind('wall', 0, 'Mouse4'), { ok: true, other: '' });
  assert.equal(actionFor('Mouse4'), 'wall');
  assert.equal(actionFor('KeyQ'), '');
  assert.equal(keyName('wall'), 'MOUSE 5');
  assert.equal(bind('wall', 0, 'F5').ok, false);
  assert.equal(bound('wall')[0], 'Mouse4');
  bind('wall', 0, null);
  assert.equal(keyName('wall'), codeName(null));
  resetBindings();
  assert.equal(actionFor('KeyQ'), 'wall');
});
