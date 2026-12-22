import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { MATCH_PLAYERS } from '../src/config/modes.js';
import { PICK_GRIP_Y } from '../src/config/pickaxe.js';
import { BUILD_COST, BUILD_G, BUILD_H } from '../src/config/building.js';
import { GLIDER_Y, GLIDER_AUTO_HEIGHT, GLIDER_CLOSE_HEIGHT, GLIDER_FALL_SPEED } from '../src/character/body.js';

// Exercise the production build on an isolated local server, with no external peers.
const server = await preview({ preview: { host: '127.0.0.1', port: 0, open: false } });
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    args: ['--enable-unsafe-swiftshader'],
  });
  const page = await browser.newPage({ viewport: { width: 800, height: 480 }, serviceWorkers: 'block' });
  page.setDefaultTimeout(120000);
  const errors = [];
  page.on('console', message => {
    if (/Player model (could not be loaded|unusable)/.test(message.text())) errors.push(new Error(message.text()));
  });
  page.on('pageerror', (err) => { errors.push(err.message); console.error(err); });
  await page.addInitScript(() => localStorage.setItem('skyfall-settings', JSON.stringify({ graphics: 'fast' })));
  await page.goto(server.resolvedUrls.local[0] + '?debug&offline');
  await page.waitForFunction(() => window.__game?.state() === 'menu');
  // Check the production GLB, both hands, a full pair of swings and switching away.
  await page.evaluate(() => window.__game.animPreview({ speed: 0, frames: 0 }));
  await page.waitForFunction(() => !!window.__game._previewChar.userData.skin);
  const poses = await page.evaluate((base) => {
    const g = window.__game, ch = g._previewChar;
    const { rig, anim, skin } = ch.userData;
    const sample = (swing, pitch, weapon = 'PICKAXE') => {
      g.animPreview({ speed: 0, weapon, swing, pitch });
      ch.updateMatrixWorld(true);
      if (!skin.bones.every(b => b.matrixWorld.elements.every(Number.isFinite))) throw Error('Invalid pose');
      return [rig.handR, rig.handL, anim.swingSide];
    };
    // Measure the actual curled fingers on the GLB, independently of the IK targets.
    const bones = new Map(skin.bones.map(b => [b.name, b]));
    function palm(side) {
      const wrist = bones.get('Wrist' + side);
      const origin = wrist.getWorldPosition(ch.position.clone());
      const center = origin.clone().setScalar(0);
      let count = 0;
      for (const finger of ['Index', 'Middle', 'Ring', 'Pinky']) {
        for (let i = 2; i <= 4; i++) {
          const bone = bones.get(finger + i + side);
          if (!bone) break;
          const point = bone.getWorldPosition(origin.clone());
          center.add(point);
          count++;
          if (i === 2) { center.add(point.lerp(origin, 0.3)); count++; }
        }
      }
      if (!count) throw Error('Missing finger joints');
      return rig.mount.worldToLocal(center.divideScalar(count));
    }
    const swings = [];
    for (const pitch of [1.15, -1.3]) {
      for (let frame = 0; frame <= 30; frame++) {
        const pose = sample(frame / 30, pitch);
        if (!frame) swings.push(pose);
        const left = palm('L'), right = palm('R');
        const offset = Math.max(Math.hypot(left.x, left.y - base, left.z), Math.hypot(right.x, right.z));
        if (!(offset < 0.005 && right.y > left.y + 0.2)) throw Error('Lost pickaxe grip at frame ' + frame);
      }
    }
    const [right, left] = swings;
    const rifle = sample(-1, 0, 'RANGER AR');
    // Feet belong to the skeleton root, so a stale shin transform stretches
    // a boot during fast movement. Test the actual GLB through several strides.
    const shinLength = side => bones.get('LowerLeg' + side).getWorldPosition(ch.position.clone())
      .distanceTo(bones.get('Foot' + side).getWorldPosition(ch.position.clone()));
    const lengths = ['R', 'L'].map(shinLength);
    for (let i = 0; i < 96; i++) {
      const sprint = i >= 32;
      g.animPreview({ speed: sprint ? 15.95 : 11, sprint, airborne: i >= 48 && i < 72, dt: 1 / 30 });
      ch.updateMatrixWorld(true);
      for (const [j, side] of ['R', 'L'].entries()) {
        if (Math.abs(shinLength(side) - lengths[j]) > 1e-4) throw Error('Detached ankle ' + side + ' at frame ' + i);
      }
    }
    ch.visible = false;
    ch.userData.blob.visible = false;
    return { right, left, rifle };
  }, PICK_GRIP_Y);
  assert.deepEqual(poses.right, ['pick', 'pick', 1]);
  assert.deepEqual(poses.left, ['pick', 'pick', -1]);
  assert.deepEqual(poses.rifle.slice(0, 2), ['grip', 'fore']);
  console.log('Pickaxe', poses);

  // Lobby stage: you on the middle pad in Solo; in Squads the teammates stand beside you, each with a name over
  // the head, and the open pads show "+" (which adds an AI teammate). Names stay clear of the panels and of each other.
  const stage = () => page.evaluate(() => window.__game.stageInfo());
  const settled = (n) => page.waitForFunction((k) => { const s = window.__game.stageInfo(); return s.length === k && s[0].shown && s[0].settled; }, n);
  await settled(1);
  const soloStage = await stage();
  assert.ok(soloStage[0].you && soloStage[0].tag, 'You stand on the stage with your name');
  await page.evaluate(() => document.querySelector('#squad-mode').click());
  await settled(4);
  for (let k = 0; k < 2; k++) await page.evaluate(() => document.querySelector('.stage-plus:not([hidden])').click());
  await page.waitForFunction(() => window.__game.stageInfo().filter((s) => s.shown).length === 3);
  await settled(4);
  const lineup = await stage();
  const layout = await page.evaluate(() => {
    const r = document.querySelector('.lobby-right').getBoundingClientRect();
    return { w: innerWidth, h: innerHeight, panel: [r.left, r.top, r.right, r.bottom], aiRows: document.querySelectorAll('.squad-slot.mate').length };
  });
  const apart = (a, b) => a[2] <= b[0] || a[0] >= b[2] || a[3] <= b[1] || a[1] >= b[3];
  assert.equal(layout.aiRows, 2, 'The "+" on the stage adds AI teammates to the squad list');
  assert.deepEqual(lineup.map((s) => s.shown), [true, true, true, false]);
  assert.ok(lineup[0].you && !lineup[1].you && lineup[1].bot, 'You in the middle, teammates beside you');
  for (const s of lineup) {
    assert.ok(s.tag && s.tag[0] >= 0 && s.tag[1] >= 0 && s.tag[2] <= layout.w && s.tag[3] <= layout.h, `Name or "+" on screen ${JSON.stringify(s)}`);
    assert.ok(apart(s.tag, layout.panel), `Name or "+" clear of the squad panel ${JSON.stringify(s)}`);
  }
  for (let i = 0; i < lineup.length; i++) for (let j = i + 1; j < lineup.length; j++) assert.ok(apart(lineup[i].tag, lineup[j].tag), 'Names do not overlap');
  console.log('Stage', lineup.map((s) => [s.name, s.head.map(Math.round)]));
  // back to Solo with just you, as the rest of the test expects
  await page.evaluate(() => {
    while (document.querySelector('.squad-slot .remove')) document.querySelector('.squad-slot .remove').click();
    document.querySelector('#solo-mode').click();
  });
  await settled(1);
  const solo = await page.evaluate(() => {
    document.querySelector('#play-button').click();
    const g = window.__game;
    return { state: g.state(), bots: g.netInfo().bots, houses: g.houses(), pieces: g.pieceCount().pieces };
  });
  assert.equal(solo.bots, MATCH_PLAYERS - 1);
  assert.equal(solo.state, 'bus');
  assert.ok(solo.houses > 0 && solo.pieces > 0);

  const counters = await page.evaluate(() => Array.from(document.querySelectorAll('.hud-stats b'), el => el.id));
  assert.deepEqual(counters, ['storm-time', 'players-alive', 'elimination-count']);
  await page.evaluate(() => document.querySelector('.mini-map').click());
  assert.ok(await page.locator('#map-full').isVisible());
  assert.ok(await page.evaluate(() => document.querySelector('#map-storm-time').textContent === document.querySelector('#storm-time').textContent));
  await page.keyboard.press('m');
  assert.ok(await page.locator('#map-overlay').isHidden());

  const sound = () => page.evaluate(() => window.__game.soundInfo());
  await page.waitForFunction(() => ['storm', 'exit', 'dive', 'glider', 'drink', 'heal']
    .every(name => window.__game.soundInfo().loaded.includes(name)));
  // Way down: Space opens the glider, folds it back into skydiving while high up, and not below GLIDER_CLOSE_HEIGHT.
  const air = () => page.evaluate(() => window.__game.airInfo());
  const settle = (key) => page.waitForFunction((k) => window.__game.airInfo()[k] > 0.45, key);
  await page.evaluate(() => window.__game.drop());
  await settle('skydiveTime');
  assert.equal((await sound()).loop, 'dive');
  await page.keyboard.press('Space');
  const opened = await air();
  assert.ok(!opened.skydive && opened.glider, 'Space opens the glider');
  assert.ok(opened.height > GLIDER_CLOSE_HEIGHT && /BACK TO SKYDIVING/.test(opened.banner), 'High up the banner offers skydiving');
  const quick = await air();
  await page.keyboard.press('Space');
  if (quick.gliderTime < 0.35) assert.ok(!(await air()).skydive, 'A second press right away keeps the glider');
  await settle('gliderTime');
  assert.equal((await sound()).loop, null);
  const g0 = await air();
  await page.waitForFunction((t) => window.__game.airInfo().time > t + 0.8, g0.time);
  const g1 = await air();
  const glideRate = (g0.y - g1.y) / (g1.time - g0.time);
  assert.ok(Math.abs(glideRate - GLIDER_FALL_SPEED) < 0.25, `Glider descent ${glideRate.toFixed(2)} m/s`);
  await page.keyboard.press('Space');
  const refolded = await air();
  assert.ok(refolded.skydive && !refolded.glider && /SPACE OPENS THE GLIDER/.test(refolded.banner), 'Space folds the glider high up');
  // Camera on the way down: centred behind the body (no shoulder offset), which stays on screen looking straight down.
  const camAt = async (pitch, up) => {
    await page.evaluate((p) => window.__game.look(0, p), pitch);
    const t = (await air()).time;
    await page.waitForFunction((t) => window.__game.airInfo().time > t + 0.6, t);
    return page.evaluate((u) => window.__game.camInfo(u), up);
  };
  const diveLevel = await camAt(-0.1, 1.9);
  const diveDown = await camAt(-1.2, 1.9);
  for (const c of [diveLevel, diveDown]) assert.ok(Math.abs(c.x) < 0.08 && c.y > -0.5 && c.y < 0.15, `Skydiving body near the centre ${JSON.stringify(c)}`);
  await settle('skydiveTime');
  await page.keyboard.press('Space');
  await page.evaluate((h) => window.__game.airHeight(h), (GLIDER_AUTO_HEIGHT + GLIDER_CLOSE_HEIGHT) / 2);
  await settle('gliderTime');
  await page.keyboard.press('Space');
  const low = await air();
  assert.ok(!low.skydive && low.glider && low.height < GLIDER_CLOSE_HEIGHT && /LAND ON ROOFS/.test(low.banner), 'Too low to fold the glider');
  console.log('Glider', { glideRate: +glideRate.toFixed(2), openedAt: Math.round(opened.height), lowAt: Math.round(low.height) });
  // Glider looking down: the camera climbs less, so the canopy stays above the body instead of hiding it.
  const glideDown = await camAt(-1.1, 1.8);
  const canopy = await page.evaluate((u) => window.__game.camInfo(u), GLIDER_Y + 0.4);
  assert.ok(Math.abs(glideDown.x) < 0.08 && Math.abs(glideDown.y) < 0.8 && canopy.y > glideDown.y && canopy.y < 1, `Glider and body on screen ${JSON.stringify([glideDown, canopy])}`);
  // Touching down eases back to the over-the-shoulder camera over a few frames instead of jumping.
  const landing = await page.evaluate(() => new Promise((resolve) => {
    const g = window.__game, samples = [];
    g.land();
    const tick = () => {
      const c = g.camInfo();
      samples.push(c);
      if (samples.length > 600 || (c.state === 'ground' && c.air < 0.02)) resolve(samples);
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }));
  const touchdown = landing.find((c) => c.state === 'ground');
  const easing = landing.filter((c) => c.state === 'ground' && c.air > 0.1 && c.air < 0.9).length;
  assert.ok(touchdown && touchdown.air > 0.5 && easing >= 2 && landing.at(-1).air < 0.02, `Camera eases after landing ${landing.map((c) => c.air.toFixed(2))}`);
  console.log('Camera', { diveDown: [+diveDown.x.toFixed(3), +diveDown.y.toFixed(3)], glideDown: [+glideDown.x.toFixed(3), +glideDown.y.toFixed(3)], canopy: +canopy.y.toFixed(3), landingFrames: landing.length });
  await page.waitForFunction(() => window.__game.state() === 'ground');
  console.log('Solo', solo);
  await page.evaluate(() => window.__game.item('SMALL SHIELD'));
  assert.ok(await page.evaluate(() => window.__game.useItem()));
  await page.waitForFunction(() => window.__game.soundInfo().loop === 'drink');
  await page.waitForFunction(() => window.__game.vsInfo().shield === 25 && !window.__game.soundInfo().loop);

  const play = await page.evaluate(({ cost, G, H }) => {
    const g = window.__game;
    g.chestAt(0);
    g.use();
    const tiers = ['common', 'legendary', 'rare'].map(rarity => g.weapon('RANGER AR', rarity));
    g.item('BANDAGES', 3);
    const check = (v, message) => { if (!v) throw new Error(message); };
    const tree = g.nearestPiece('TREE');
    const tx = tree.x + tree.r / 2;
    check(g.collide(tx, tree.z, tree.y)[0] > tx, 'Trunk must block movement at ground level');
    check(g.collide(tx, tree.z, tree.y + 40)[0] === tx, 'Trunk must not block builds above it');
    g.hitPiece(tree.id, 1000);
    g.placeAt(15, 5, 0);
    g.mats(2 * cost);
    g.buildMode('wall');
    g.build();
    const wall = g.buildList()[0];
    if (wall) g.editBuild(wall.id, 16);
    const details = {
      tiers, opened: g.chestOpened(0), slots: g.slotsNames(), broken: g.pieceInfo(tree.id).broken,
      remaining: g.mats(), mask: g.buildList()[0]?.mask,
    };
    check(!g.editBuild(wall.id, 1) && g.buildList()[0].mask === 16, 'Invalid wall edit must preserve window');
    for (const mask of [9, 18, 36, 27, 54, 200, 416, 0]) check(g.editBuild(wall.id, mask), 'Wall edit ' + mask);
    // Keep this test above the terrain and finish before the next simulation tick.
    const x = G * 8.5, z = G * 8.5, y = 120;
    g.mats(2 * cost);
    g.setPlayer(x, y, z, 0, -1);
    g.buildMode('floor');
    g.build();
    const floor = g.buildList().at(-1);
    check(floor.type === 'floor' && g.editBuild(floor.id, 1), 'Floor corner');
    check(g.ground(x - G/4, z - G/4) < y && g.ground(x + G/4, z - G/4) === y, 'Floor opening');
    check(!g.editBuild(floor.id, 6) && !g.editBuild(floor.id, 16), 'Reject diagonal and stale 3×3 floor');
    check(g.editBuild(floor.id, 0) && g.ground(x - G/4, z - G/4) === y, 'Restore floor');
    g.setPlayer(x, y, z + G/4, 0, 0);
    g.buildMode('ramp');
    g.build();
    const ramp = g.buildList().at(-1);
    check(ramp.type === 'ramp' && !g.editBuild(ramp.id, 16) && g.editBuild(ramp.id, 455), 'Center lane');
    check(g.ground(x, z) === y + H/2 && g.ground(x + G/3, z) === y, 'Ramp lanes');
    g.setPlayer(x, y + H/2, z, 0, 0);
    check(g.buildPlan('floor').y === y + H, 'Floor snaps to landing');
    g.buildMode('ramp');
    g.hurt(200);
    return { ...details, end: g.state() };
  }, { cost: BUILD_COST, G: BUILD_G, H: BUILD_H });
  console.log('Gameplay', play);
  assert.ok(play.opened && play.broken);
  assert.deepEqual(play.tiers, ['common', 'legendary', 'legendary']);
  assert.deepEqual(play.slots.slice(0, 2), ['RANGER AR', 'BANDAGES']);
  assert.equal(play.remaining, BUILD_COST);
  assert.equal(play.mask, 16);
  assert.equal(play.end, 'result');

  const squad = await page.evaluate(() => {
    const g = window.__game;
    for (const selector of ['#return-button', '#squad-mode', '.add-mate', '#play-button']) document.querySelector(selector).click();
    const start = { mates: g.mateInfo().length, mode: g.vsInfo().mode, reset: g.pieceCount(), chest: g.chestOpened(0) };
    g.hurt(200);
    const spectate = g.state();
    g.killMates();
    return { ...start, spectate };
  });
  console.log('Squad', squad);
  assert.equal(squad.mode, 'squad');
  assert.equal(squad.mates, 1);
  assert.equal(squad.spectate, 'spectate');
  assert.deepEqual(squad.reset, { pieces: solo.pieces, broken: 0, builds: 0 });
  assert.equal(squad.chest, false);
  await page.waitForFunction(() => window.__game.state() === 'result');

  const versus = await page.evaluate(() => {
    const g = window.__game;
    for (const selector of ['#return-button', '#versus-mode']) document.querySelector(selector).click();
    if (!document.querySelector('.squad-slot.mate')) document.querySelector('.add-mate').click();
    document.querySelector('#play-button').click();
    const info = g.vsInfo();
    g.killOtherBots(-1);
    return { mode: info.mode, island: info.island, van: info.van };
  });
  assert.deepEqual(versus, { mode: 'versus', island: 'SKIRMISH ISLE', van: true });
  await page.waitForFunction(() => window.__game.state() === 'result');
  assert.equal(await page.evaluate(() => window.__game.vsInfo().place), '#1');
  console.log('Versus', versus);

  // A phone held sideways (667 px, the smallest common one): one finger holds the forward arrow while another swipes
  // the view, and the hotbar with its hint stays clear of the arrows and of the INV/BUILD/RLD buttons.
  const phone = await browser.newPage({ viewport: { width: 667, height: 375 }, serviceWorkers: 'block', hasTouch: true, isMobile: true });
  phone.setDefaultTimeout(120000);
  phone.on('pageerror', (err) => { errors.push(err.message); console.error(err); });
  await phone.addInitScript(() => localStorage.setItem('skyfall-settings', JSON.stringify({ graphics: 'fast' })));
  await phone.goto(server.resolvedUrls.local[0] + '?debug&offline');
  await phone.waitForFunction(() => window.__game?.state() === 'menu');
  await phone.evaluate(() => { document.querySelector('#play-button').click(); window.__game.god(true); });
  await phone.waitForFunction(() => window.__game.state() === 'bus');
  await phone.evaluate(() => { window.__game.land(); });
  await phone.waitForFunction(() => window.__game.state() === 'ground');
  await phone.evaluate(() => { window.__game.item('BANDAGES'); });
  const cdp = await phone.context().newCDPSession(phone);
  const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y, id]) => ({ x, y, id, radiusX: 4, radiusY: 4, force: 1 })) });
  const arrow = await phone.evaluate(() => { const r = document.querySelector('[data-key="w"]').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
  const yawOf = () => phone.evaluate(() => { const c = window.__game.camInfo(); return Math.atan2(c.back[0], c.back[2]); });
  const yaw0 = await yawOf(), at0 = await phone.evaluate(() => window.__game.playerPos());
  await touch('touchStart', [[...arrow, 1]]);
  await touch('touchStart', [[...arrow, 1], [380, 140, 2]]);
  for (let k = 1; k <= 5; k++) { await touch('touchMove', [[...arrow, 1], [380 + k * 20, 140, 2]]); await phone.waitForTimeout(60); }
  await phone.waitForTimeout(300);
  const yaw1 = await yawOf(), at1 = await phone.evaluate(() => window.__game.playerPos());
  await touch('touchEnd', [[...arrow, 1]]);
  await touch('touchEnd', []);
  assert.ok(Math.abs(yaw1 - yaw0) > 0.1, 'The view turns while the other finger holds an arrow');
  assert.ok(Math.hypot(at1[0] - at0[0], at1[2] - at0[2]) > 1, 'and the player walks');
  const hud = await phone.evaluate(() => {
    const box = (q) => { const r = document.querySelector(q).getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; };
    return { hint: document.querySelector('#ammo-count').textContent, boxes: ['.hotbar', '#ammo-count', '.touch-move', '#touch-inv', '#touch-build', '#touch-reload'].map(box) };
  });
  const [hotbar, hint, ...buttons] = hud.boxes;
  for (const b of buttons) assert.ok(apart(hotbar, b) && apart(hint, b), `Hotbar and hint clear of the touch buttons ${JSON.stringify(hud)}`);
  assert.match(hud.hint, /FIRE TO USE/);
  console.log('Phone', { turned: +(yaw1 - yaw0).toFixed(2), walked: +Math.hypot(at1[0] - at0[0], at1[2] - at0[2]).toFixed(1), hint: hud.hint });
  await phone.close();
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
}
