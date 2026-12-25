import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const transport = fileURLToPath(new URL('./loopback-peer.js', import.meta.url));
const server = await createServer({
  server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
  resolve: { alias: { peerjs: transport } },
  cacheDir: 'node_modules/.vite-multiplayer',
});
await server.listen();
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    args: ['--enable-unsafe-swiftshader', '--disable-dev-shm-usage'],
  });
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 720, height: 480 }, serviceWorkers: 'block' });
  const pages = await Promise.all(['ALFA', 'BETA'].map(async name => {
    const p = await ctx.newPage();
    p.on('pageerror', e => { errors.push(e); console.error(name, e); });
    p.setDefaultTimeout(90000);
    // Exercise physics and the UI without GPU timing affecting message order.
    await p.addInitScript(() => {
      for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
        WebGL2RenderingContext.prototype[name] = () => {};
      }
    });
    await p.goto(server.resolvedUrls.local[0] + '?debug');
    await p.waitForFunction(() => window.__game);
    await p.evaluate(async name => {
      const imports = ['match/session', 'match/player', 'match/actors', 'match/menu', 'network/session',
        'network/transport', 'network/sync', 'gameplay/loot', 'gameplay/inventory', 'world/buildings',
        'world/chests', 'world/pieces', 'world/terrain', 'world/floors', 'world/layoutId', 'ai/loot', 'combat/damage',
        'physics/movement', 'building/actions', 'building/structures', 'building/destruction', 'network/motion', 'combat/items', 'engine/scene', 'match/storm'];
      window.g = Object.assign({}, ...await Promise.all(imports.map(path => import('/src/' + path + '.js'))));
      g.renderer.render = () => {};
      const { preset } = await import('/src/debug/tuning.js');
      Object.assign(preset, { health: 31, shield: 60, speedScale: 2, jumpScale: 2, mats: 800 });
      g.squad.members[0].name = name;
      g.other = () => [...g.net.remote.values()][0];
      g.items = () => g.drops.map(d => [d.id, d.item, d.x, d.y, d.z]);
      g.place = (x, y, z) => {
        g.player.pos.set(x, y, z);
        g.player.grounded = true;
        g.player.fallPeak = y;
      };
      document.querySelector('#squad-mode').click();
    }, name);
    await p.waitForFunction(() => g.net.status === 'online');
    p.setDefaultTimeout(14000);
    return p;
  }));
  const [host, guest] = pages;
  const both = fn => Promise.all(pages.map(p => p.evaluate(fn)));
  const waitBoth = fn => Promise.all(pages.map(p => p.waitForFunction(fn)));
  const sameLoot = async () => {
    const [a, b] = await both(() => g.items());
    assert.deepEqual(b, a);
    return a.length;
  };
  // A NaN in a single decoration can cull an entire merged district.
  const geometry = await host.evaluate(() => {
    const seen = new Set();
    let vertices = 0;
    g.scene.traverse(obj => {
      const geo = obj.geometry;
      if (!geo || seen.has(geo)) return;
      seen.add(geo);
      const positions = geo.attributes.position;
      if (!positions.array.every(Number.isFinite)) throw Error('Invalid 3D coordinates in ' + obj.type);
      if (geo.attributes.color && geo.attributes.color.count !== positions.count) throw Error('Invalid paint buffer');
      vertices += positions.count;
    });
    for (const p of g.locations) {
      if (!Number.isFinite(p.landmarkX + p.landmarkZ)) throw Error('Missing landmark at ' + p.name);
      if (!g.houses.some(h => h.district === p.name)) throw Error('No houses at ' + p.name);
    }
    return { vertices, districts: g.locations.length };
  });
  assert.ok(geometry.vertices > 0);
  console.log('Finite 3D geometry', geometry);
  // Painting by region must not tie neighbouring walls together.
  await host.evaluate(() => {
    const tower = g.houses.find(h => h.district === 'SKYLINE' && h.storeys.n === 7);
    const crown = tower.storeys.bulkPiece;
    const painted = p => p.ranges.filter(r => r.geometry.attributes.color);
    const vertices = r => r.geometry.attributes.position.array.subarray(r.start * 3, (r.start + r.count) * 3);
    const own = painted(crown), wall = painted(tower.storeys.wallPieces[0][0]);
    if (!own.length || !wall.some(r => own.some(t => t.geometry === r.geometry))) throw Error('Missing shared paint');
    const before = [...own, ...wall].map(r => vertices(r).slice());
    const same = (r, i) => vertices(r).every((v, j) => v === before[i][j]);
    g.breakPiece(crown);
    if (!own.every(r => vertices(r).every(v => v === 0)) || !crown.colliders.every(c => c.dead)) throw Error('Detached crown');
    if (!wall.every((r, i) => same(r, i + own.length))) throw Error('Neighbour wall changed');
    g.resetDestruction();
    if (!own.every(same) || crown.colliders.some(c => c.dead)) throw Error('Crown did not reset');
  });
  // Compare the accelerated camera query with a full scene scan. Use
  // twelve approaches per house, including doors, corners and rotated walls.
  const scans = await host.evaluate(() => {
    const ray = new g.raycaster.constructor();
    let candidates = 0, full = 0, rays = 0;
    for (const h of g.houses) {
      for (let j = 0; j < 12; j++) {
        const angle = j * Math.PI / 6;
        const center = h.group.position.clone();
        center.y += 2.9;
        ray.ray.origin.set(center.x + Math.sin(angle) * 16, center.y, center.z + Math.cos(angle) * 16);
        ray.ray.direction.copy(center).sub(ray.ray.origin).normalize();
        ray.far = 15;
        const nearby = g.cameraCandidates(ray);
        const first = ray.intersectObjects(nearby, false)[0];
        const reference = ray.intersectObjects(g.houseOccluders, false)[0];
        if (first?.object !== reference?.object || first?.distance !== reference?.distance) throw Error('Camera mismatch');
        candidates += nearby.length;
        full += g.houseOccluders.length;
        rays++;
      }
      const at = (x, dz) => {
        const p = g.houseLocal(h, x, h.d / 2 + dz);
        return h.group.position.clone().set(p.x, h.floorY, p.z);
      };
      if (g.clearPath(at(3, 1.9), at(3, -1.9), g.resolveCollisions)) throw Error('Wall allowed a shortcut');
      if (!g.clearPath(at(0, 1.9), at(0, -1.9), g.resolveCollisions)) throw Error('Door blocked');
    }
    return { candidates, full, rays, houses: g.houses.length };
  });
  assert.ok(scans.candidates < scans.full / 4 && scans.houses > 0);
  console.log('Camera, solid walls and doors', scans);
  const code = await host.evaluate(() => g.squad.code);
  await guest.evaluate(code => {
    document.querySelector('#join-code').value = code;
    document.querySelector('#join-button').click();
  }, code);
  await guest.waitForFunction(() => g.net.status === 'joined');
  // A guest types their name: every letter comes back from the leader and the list is made again, the cursor stays.
  await guest.bringToFront();
  await guest.click('#squad-slots input');
  await guest.keyboard.press('Control+A');
  await guest.keyboard.type('BETA DUE', { delay: 40 });
  await host.waitForFunction(() => g.squad.members[1].name === 'BETA DUE');
  await guest.waitForTimeout(200);
  assert.equal(await guest.evaluate(() => document.activeElement.value), 'BETA DUE');
  // Lobby stage on both screens: each player stands in the middle, the other one beside them; only the leader gets "+".
  const lineup = () => window.__game.stageInfo().map((s) => [s.name, s.you, s.shown]);
  await waitBoth(() => window.__game.stageInfo().filter((s) => s.shown).length === 2);
  const [hostStage, guestStage] = await Promise.all(pages.map((p) => p.evaluate(lineup)));
  const [hostName, guestName] = await both(() => g.squad.members[0].name);
  assert.deepEqual(hostStage.slice(0, 2), [[hostName, true, true], [guestName, false, true]]);
  assert.deepEqual(guestStage.slice(0, 2), [[guestName, true, true], [hostName, false, true]]);
  assert.deepEqual(await both(() => document.querySelectorAll('.stage-plus:not([hidden])').length), [2, 0]);
  console.log('Lobby stage', guestStage);
  const start = async () => {
    await host.evaluate(() => document.querySelector('#play-button').click());
    await waitBoth(() => g.match.state === 'bus' && g.net.online && g.drops.length > 0);
    const initial = await both(() => [g.player.health, g.player.shield, g.player.speedScale, g.player.jumpScale, g.player.mats]);
    for (const stats of initial) assert.deepEqual(stats, [100, 0, 1, 1, 0]);
    await guest.waitForFunction(() => g.net.received > 0);
    console.log('Shared map and floor', await both(() => g.layoutId()), await sameLoot());
  };
  await start();
  await both(() => {
    wire.delay = 75;
    wire.loss = 4;
    __game.god();
    // Keep the ammo test on the two empty Highcastle paths. The old
    // coordinates were inside a house that can roll its own ammo.
    __game.land(-15, -10);
  });
  await waitBoth(() => g.match.state === 'ground' && g.other().status === 'alive');
  // Check a door in local coordinates and confirm destruction on both peers.
  await both(() => { g.bots.forEach(b => { b.dropAt = Infinity; }); });
  await guest.evaluate(() => {
    const h = g.houses[0];
    const put = (x, z) => {
      const p = g.houseLocal(h, x, z);
      g.place(p.x, h.floorY, p.z);
    };
    window.put = put;
    put(0, h.d / 2 + 2);
  });
  await host.waitForFunction(() => g.other().pos.distanceTo(g.houses[0].group.position) < 12);
  await guest.evaluate(() => put(0, g.houses[0].d / 2 - 2));
  await host.waitForFunction(() => g.other().view.distanceTo(g.houses[0].group.position) < 8);
  await guest.evaluate(() => {
    const wall = g.houses[0].support.walls[0];
    for (let i = 0; i < 5; i++) g.hitPiece(wall, 50, null, true);
    if (wall.broken) throw Error('Guest removed a wall before confirmation');
  });
  await waitBoth(() => g.houses[0].support.walls[0].broken);
  assert.equal(await guest.evaluate(() => g.player.mats), 40);
  console.log('Door passage and confirmed wall break, no extra materials');
  // Freeze one live bot mid-drink. Losing a snapshot must never duplicate its loot.
  // The door test can also have walked over randomly generated floor loot.
  await waitBoth(() => g.drops.every(d => !d.pending));
  const startingAmmo = await both(() => g.player.pools.medium);
  const before = await host.evaluate(() => {
    const bot = g.bots[0];
    bot.status = 'alive';
    bot.pos.set(-15, 17, -41);
    bot.frozen = true;
    bot.cooldown = bot.lootScan = 100;
    g.setBotWeapon(bot, 'RANGER AR', 'legendary');
    bot.heals['SMALL SHIELD'] = 3;
    g.startBotUse(bot, 'SMALL SHIELD');
    return g.drops.length;
  });
  await guest.waitForFunction(() => g.bots[0].held === 'SMALL SHIELD');
  await host.evaluate(() => g.killBot(g.bots[0]));
  await guest.waitForFunction(() => g.bots[0].status === 'dead');
  await guest.waitForTimeout(700);
  assert.equal(await sameLoot(), before + 3);
  assert.deepEqual(await guest.evaluate(() => g.drops.slice(-3).map(d => d.item)), [
    { name: 'RANGER AR', ammo: 30, rarity: 'legendary' }, { ammoType: 'medium', amount: 30 },
    { name: 'SMALL SHIELD', count: 3 },
  ]);
  console.log('Bot death mid-shield, no duplicate drops or interrupted snapshots');
  await both(() => {
    const ammo = g.drops.at(-2);
    window.ammoId = ammo.id;
    g.place(ammo.x, ammo.y, ammo.z);
  });
  await waitBoth(() => !g.dropById.has(ammoId));
  await both(() => {
    const d = g.drops.at(-1);
    window.shieldId = d.id;
    g.place(d.x, d.y, d.z);
  });
  await guest.waitForTimeout(500);
  await guest.evaluate(() => { for (let i = 0; i < 10; i++) g.pickUpDrop(g.dropById.get(shieldId)); });
  await host.evaluate(() => g.pickUpDrop(g.dropById.get(shieldId)));
  await waitBoth(() => !g.dropById.has(shieldId));
  const totals = await both(() => g.player.slots.reduce((sum, s) => sum + (s?.count || 0), 0));
  assert.equal(totals[0] + totals[1], 3);
  const reserves = await both(() => g.player.pools.medium);
  assert.equal(reserves[0] + reserves[1] - startingAmmo[0] - startingAmmo[1], 30);
  console.log('Concurrent pickup', totals, reserves);
  await guest.evaluate(() => {
    g.sendHost({ t: 'discard', item: { name: 'SMALL SHIELD', count: 999 }, ...g.player.pos });
    g.sendHost({ t: 'discard', item: { name: 'SMALL SHIELD' }, ...g.player.pos });
    g.sendHost({ t: 'discard', item: { ammoType: 'bogus', amount: 1 }, ...g.player.pos });
  });
  await host.waitForTimeout(400);
  assert.equal(await sameLoot(), before + 1);
  // Guest can pass equipment to the leader.
  await guest.evaluate(() => {
    __game.item('SHIELD POTION', 2);
    g.setInventoryOpen(true);
    document.querySelector('#inv-drop-one').click();
    g.setInventoryOpen(false);
  });
  await waitBoth(() => g.drops.at(-1).item.name === 'SHIELD POTION');
  assert.equal(await guest.evaluate(() => g.player.slots[g.player.active].count), 1);
  await host.evaluate(() => g.pickUpDrop(g.drops.at(-1)));
  await waitBoth(() => g.drops.at(-1).item.name !== 'SHIELD POTION');
  assert.equal(await host.evaluate(() => g.player.slots.find(s => s?.name === 'SHIELD POTION')?.count), 1);
  console.log('Malformed stacks rejected, guest-to-host trade');
  const chest = await guest.evaluate(() => {
    const c = g.chests.find(c => !c.opened && !g.drops.some(d => Math.hypot(d.x - c.position.x, d.z - c.position.z) < 6));
    __game.chestAt(c.index);
    return c.index;
  });
  await host.waitForFunction(i => g.other().pos.distanceTo(g.chests[i].position) < 5, chest);
  await guest.evaluate(() => { g.interact(); g.interact(); });
  await Promise.all(pages.map(p => p.waitForFunction(i => g.chests[i].opened, chest)));
  // A local arc can finish before the host's landing packet arrives.
  // Wait for that packet and subsequent auto-pickup acknowledgements,
  // even when a software-rendered frame takes longer than the round trip.
  await waitBoth(() => g.drops.every(d => d.landed));
  const landingFrame = await guest.evaluate(() => g.net.received);
  await guest.waitForFunction(n => g.net.received > n + 2 && g.drops.every(d => !d.pending), landingFrame);
  console.log('Shared chest and landing positions', await sameLoot());
  // The host creates one drop after the guest is in reach. A burst of
  // duplicate requests may only award that item once.
  const testId = await host.evaluate(() => g.dropItem({ name: 'SMALL SHIELD', count: 2 }, g.other().pos, 0).id);
  await guest.waitForFunction(id => g.dropById.has(id), testId);
  const oldCount = await guest.evaluate(() => g.player.slots.find(s => s?.name === 'SMALL SHIELD')?.count || 0);
  await guest.evaluate(id => {
    g.pickUpDrop(g.dropById.get(id));
    for (let i = 0; i < 10; i++) g.sendHost({ t: 'take', id });
  }, testId);
  await guest.waitForFunction(id => !g.dropById.has(id), testId);
  assert.equal(await guest.evaluate(() => g.player.slots.find(s => s?.name === 'SMALL SHIELD')?.count), oldCount + 2);
  // What lies on a build falls when the build goes, to the same place for everyone.
  const high = await host.evaluate(() => {
    const G = 7, x = Math.floor(60 / G), z = Math.floor(160 / G), y = Math.round(g.terrainY(60, 160) * 100) / 100;
    const wall = g.createBuild({ k: 0, x, z, y, d: 0 }, g.allocateBuildId(), 'test');
    const floor = g.createBuild({ k: 1, x, z, y: y + 6, d: 0 }, g.allocateBuildId(), 'test');
    const drop = g.dropItem({ name: 'BANDAGES', count: 1 }, { x: floor.cx, y: y + 6.2, z: floor.cz }, 0);
    window.fallId = drop.id;
    window.fallWall = wall;
    return [drop.id, drop.y];
  });
  await guest.waitForFunction(([id, y]) => g.dropById.get(id)?.y === y, high);
  await host.evaluate(() => g.hitPiece(fallWall, 1000));
  await host.waitForFunction(y => { const d = g.dropById.get(fallId); return d.landed && d.y < y - 4; }, high[1]);
  await guest.waitForFunction(([id, y]) => { const d = g.dropById.get(id); return d.landed && d.y < y - 4; }, high);
  await sameLoot();
  console.log('Loot falls with the build under it');
  const seq = await guest.evaluate(() => g.net.received);
  await host.evaluate(() => { [...g.net.conns.values()][0].dataChannel.bufferedAmount = 100000; });
  await host.waitForFunction(() => g.net.skipped >= 4);
  await host.evaluate(() => { [...g.net.conns.values()][0].dataChannel.bufferedAmount = 0; });
  await guest.waitForFunction(n => g.net.received > n + 2, seq);
  console.log('Backpressure recovery', await both(() => wire));
  // Back to the lobby, switch modes and deliver a delayed action from round one.
  await host.evaluate(() => g.toMenu());
  await guest.waitForFunction(() => g.match.state === 'result');
  await guest.evaluate(() => g.toMenu());
  await host.evaluate(() => document.querySelector('#versus-mode').click());
  await guest.waitForFunction(() => g.match.lobbyMode === 'versus');
  await start();
  await both(() => { __game.god(false); __game.land(2600, 300); });
  await waitBoth(() => g.other().status === 'alive');
  await guest.evaluate(() => {
    g.net.hostConn.send({ t: 'pvp', to: g.other().id, d: 60, round: g.net.round - 1 });
    g.sendHost({ t: 'pvp', to: g.other().id, d: 23 });
  });
  await host.waitForFunction(() => g.player.health === 77);
  await guest.waitForFunction(() => g.other().health === 77);
  assert.ok((await both(() => !g.houses[0].support.walls[0].broken)).every(Boolean));
  await guest.evaluate(() => { __game.mats(30); __game.buildMode('wall'); __game.build(); });
  await waitBoth(() => __game.buildList().some(b => b.id === 1000000));
  await guest.evaluate(() => g.sendHost({ t: 'be', i: 1000000, m: 27 }));
  await waitBoth(() => __game.buildList()[0]?.mask === 27);
  const guestMats = await guest.evaluate(() => g.player.mats);
  await host.evaluate(() => {
    g.sendTo(g.other().id, { t: 'bx', q: 1 });
    g.sendTo(g.other().id, { t: 'bx', q: 1 });
  });
  await guest.waitForTimeout(300);
  assert.equal(await guest.evaluate(() => g.player.mats), guestMats);
  // Only the host runs the storm: guests are told about it too.
  await host.evaluate(() => { g.storm.stageTime = 1e4; });
  await waitBoth(() => g.storm.stage === 'shrink' && document.querySelector('#toast').textContent === 'THE STORM IS CLOSING IN');
  // A guest looking at another tab still plays: the storm hurts them like anyone (frozen, they could never be out).
  await guest.evaluate(() => {
    const draw = window.requestAnimationFrame;
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    window.requestAnimationFrame = f => {
      window.showAgain = () => { window.requestAnimationFrame = draw; draw(f); };
      return 1;
    };
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await host.evaluate(() => {
    g.player.god = true;
    Object.assign(g.storm, { stage: 'final', radius: 1 });
    g.storm.center.set(0, 0);
  });
  await guest.waitForFunction(() => g.storm.stage === 'final' && window.showAgain, null, { polling: 100 });
  const unhurt = await guest.evaluate(() => g.player.health);
  await guest.waitForFunction(health => g.player.health < health, unhurt, { polling: 100 });
  await guest.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
    window.showAgain();
    document.dispatchEvent(new Event('visibilitychange'));
  });
  console.log('A guest in another tab still feels the storm');
  await guest.evaluate(() => g.toMenu());
  await host.waitForFunction(() => g.match.state === 'result');
  assert.equal(await host.evaluate(() => __game.vsInfo().place), '#1');
  console.log('Rematch, stale message rejection, damage, edited build and guest exit');
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await server.close();
}
