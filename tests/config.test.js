import test from 'node:test';
import assert from 'node:assert/strict';
import { WEAPONS, AMMO_NAMES } from '../src/config/items.js';
import { LOOT_ITEMS, LOOT_WEAPONS } from '../src/config/loot.js';
import { ITEM_ICONS } from '../src/icons.js';
import { botWeaponStats } from '../src/config/bots.js';
import { stormPhases, arenaPhases } from '../src/config/storm.js';
import { MATCH_PLAYERS, SQUAD_MAX, VERSUS_MAX } from '../src/config/modes.js';
import { districts } from '../src/config/districts.js';
import { locations, THEMES } from '../src/config/locations.js';
import { islandAt, ISLANDS, terrainY } from '../src/world/terrain.js';

test('Each loot table has a total probability of one and known items', () => {
  for (const table of [LOOT_ITEMS, ...Object.values(LOOT_WEAPONS)]) {
    let total = 0;
    for (const [name, probability, min, max] of table) {
      const item = WEAPONS[name];
      assert.ok(item && probability > 0, name);
      total += probability;
      if (table === LOOT_ITEMS) assert.ok(item.consumable && min > 0 && min <= max && max <= item.stack, name);
      else assert.ok(AMMO_NAMES[item.ammo] && botWeaponStats[name] && item.mag > 0, name);
    }
    assert.ok(Math.abs(total - 1) < 1e-10);
  }
});

test('All equippable items have an icon and usable stats', () => {
  for (const [name, item] of Object.entries(WEAPONS)) {
    assert.ok(ITEM_ICONS[item.model], name);
    assert.ok(item.consumable ? item.use > 0 && item.amount > 0 : item.damage > 0 && item.rate > 0, name);
  }
});

test('The lobby cannot request more actors than the pool contains', () => {
  for (const limit of [SQUAD_MAX, VERSUS_MAX]) assert.ok(limit >= 2 && limit <= MATCH_PLAYERS);
});

test('Storm phases shrink on both islands', () => {
  for (const phases of [stormPhases, arenaPhases]) {
    assert.ok(phases.length);
    let radius = Infinity;
    for (const phase of phases) {
      assert.ok(phase.wait >= 0 && phase.shrink > 0 && phase.damage >= 0);
      assert.ok(phase.radius > 0 && phase.radius < radius);
      radius = phase.radius;
    }
  }
});

test('Locations have unique names, terrain, themes and the intended island', () => {
  assert.equal(new Set(locations.map(p => p.name)).size, locations.length);
  for (const { name, x, z, island, theme } of locations) {
    assert.ok(THEMES[theme] && Number.isFinite(terrainY(x, z)), name);
    assert.equal(islandAt(x, z), ISLANDS[island], name);
  }
});

test('Every district has its own complete art palette', () => {
  const soils = new Set();
  for (const { name } of locations) {
    const { walls, roofs, leaves, soil, path, rock } = districts[name];
    assert.ok(walls.length >= 2 && roofs.length >= 2 && leaves.length === 2, name);
    for (const hex of [...walls, ...roofs, ...leaves, soil, path, ...(rock ? [rock] : [])]) {
      assert.match(hex, /^#[0-9a-f]{6}$/i, name);
    }
    assert.ok(!soils.has(soil), name);
    soils.add(soil);
  }
});
