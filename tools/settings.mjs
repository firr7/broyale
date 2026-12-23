import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

// The settings from the lobby and the key bindings, with real key presses and clicks on the production build.
const shots = process.env.SHOTS; // folder for screenshots (optional)
const server = await preview({ preview: { host: '127.0.0.1', port: 0, open: false } });
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' });
  page.setDefaultTimeout(120000);
  const errors = [];
  page.on('pageerror', (err) => { errors.push(err.message); console.error(err); });
  const url = server.resolvedUrls.local[0] + '?debug&offline';
  const open = async () => { await page.goto(url); await page.waitForFunction(() => window.__game?.state() === 'menu'); };
  const shot = async (name) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
  const shown = (selector) => page.locator(selector).isVisible();
  const key = (action, slot = 0) => page.locator(`[data-action="${action}"] .key-bind`).nth(slot);
  const rebind = async (action, code, slot = 0) => { await key(action, slot).click(); await page.keyboard.press(code); };
  const state = () => page.evaluate(() => window.__game.state());

  await open();
  await page.evaluate(() => localStorage.setItem('skyfall-settings', JSON.stringify({ graphics: 'fast' })));
  await open();
  await shot('lobby');

  // same options as in a match, saved, one step back with Esc
  await page.click('#settings-button');
  assert.ok(await shown('#pause-opts') && !(await shown('#pause-main')) && !(await shown('.pause-note')));
  assert.equal(await page.locator('#pause-title').textContent(), 'SETTINGS');
  await page.locator('#opt-fov').fill('80');
  await page.click('#opt-invert');
  await shot('settings');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('skyfall-settings')));
  assert.deepEqual([saved.fov, saved.invert], [80, true]);
  await page.click('#opt-invert');
  await page.click('#opt-keys');
  await shot('keys');
  assert.ok(await page.evaluate(() => { const l = document.querySelector('#keys-list'); return l.scrollWidth <= l.clientWidth && l.scrollHeight <= l.clientHeight; }), 'Every key fits at 1280×720');
  await page.keyboard.press('Escape');
  assert.ok(await shown('#pause-opts'));
  await page.keyboard.press('Escape');
  assert.ok(!(await shown('#pause-menu')) && await state() === 'menu');

  // bindings: a key, a swap, a cancel, mouse buttons, a clear
  await page.click('#settings-button');
  await page.click('#opt-keys');
  await rebind('forward', 'i');
  assert.equal(await key('forward').textContent(), 'I');
  await rebind('jump', 'e');
  assert.deepEqual([await key('jump').textContent(), await key('interact').textContent()], ['E', 'SPACE']);
  assert.match(await page.locator('#keys-note').textContent(), /SWAPPED/);
  await rebind('reload', 'Escape');
  assert.equal(await key('reload').textContent(), 'R');
  assert.ok(await shown('#pause-keys'), 'Esc only cancels the binding');
  await rebind('inventory', 'F5');
  assert.match(await page.locator('#keys-note').textContent(), /CAN'T BE USED/);
  await page.keyboard.press('b');
  assert.equal(await key('inventory').textContent(), 'B');
  await key('wall', 1).click();
  await page.mouse.click(700, 300, { button: 'middle' });
  assert.equal(await key('wall', 1).textContent(), 'MIDDLE CLICK');
  await key('aim').click();
  await page.mouse.click(1260, 700, { button: 'left' }); // (outside the panel: bound, and the page stays open)
  assert.deepEqual([await key('aim').textContent(), await key('fire').textContent()], ['CLICK', 'RIGHT CLICK']);
  assert.ok(await shown('#pause-keys'));
  await rebind('hints', 'Delete');
  assert.match(await page.locator('[data-action="hints"]').getAttribute('class'), /unbound/);
  await rebind('hints', 'h');
  await rebind('pickaxe', 'Space'); // (what "interact" had: Space on a focused button must not start another capture)
  assert.equal(await page.locator('.key-bind.listening').count(), 0);
  await shot('keys-changed');

  // still there after a reload, on the HUD and in the match
  await open();
  await page.evaluate(() => { document.querySelector('#play-button').click(); const g = window.__game; g.god(); g.land(); });
  await page.waitForFunction(() => window.__game.state() === 'ground');
  assert.equal(await page.locator('.pickaxe-slot kbd').textContent(), 'SPC');
  const pos = () => page.evaluate(() => window.__game.playerPos());
  const walk = async (code) => {
    const a = await pos();
    await page.keyboard.down(code);
    await page.waitForTimeout(700);
    await page.keyboard.up(code);
    await page.waitForTimeout(150);
    const b = await pos();
    return Math.hypot(b[0] - a[0], b[2] - a[2]);
  };
  await page.evaluate(() => window.__game.teleportNear(60, 160));
  assert.ok(await walk('w') < 0.01, 'The old key does nothing');
  assert.ok(await walk('i') > 1, 'The new key moves you');
  await page.keyboard.press('b');
  assert.ok(await shown('#inventory'));
  await page.keyboard.press('b');
  assert.ok(!(await shown('#inventory')));
  await page.keyboard.press('h');
  assert.ok(await shown('#control-hint'));
  await page.waitForTimeout(600);
  await shot('match');
  await page.keyboard.press('h');
  await page.evaluate(() => { window.__game.weapon('RANGER AR'); });
  await page.waitForTimeout(600);
  const ammo = () => page.evaluate(() => window.__game.netInfo().ammo);
  const full = await ammo();
  await page.mouse.move(640, 300);
  await page.mouse.down({ button: 'left' });
  await page.waitForTimeout(500);
  await page.mouse.up({ button: 'left' });
  assert.equal(await ammo(), full, 'The left button aims now');
  await page.mouse.down({ button: 'right' });
  await page.waitForTimeout(700);
  await page.mouse.up({ button: 'right' });
  await page.waitForTimeout(150);
  const after = await ammo();
  assert.ok(after < full - 1, 'The right button fires, and keeps firing while held');
  await page.waitForTimeout(500);
  assert.equal(await ammo(), after, 'Letting go stops');
  await page.mouse.click(640, 300, { button: 'middle' });
  assert.match(await page.locator('#weapon-name').textContent(), /BUILD · WALL/);

  // from the game menu too: changing keys while the match runs doesn't move the player
  if (!(await shown('#pause-menu'))) await page.evaluate(() => document.querySelector('#pause-button').click());
  await page.click('#pause-options');
  await page.click('#opt-keys');
  await rebind('forward', 'w');
  await page.click('#keys-reset');
  await page.click('#keys-reset');
  assert.deepEqual([await key('jump').textContent(), await key('fire').textContent(), await key('forward').textContent()], ['SPACE', 'CLICK', 'W']);
  await shot('keys-match');
  // closed from this page by a click outside, Esc opens the game menu again (not the keys)
  await page.mouse.click(1270, 710);
  assert.ok(!(await shown('#pause-menu')));
  await page.evaluate(() => document.exitPointerLock());
  await page.waitForTimeout(400);
  if (!(await shown('#pause-menu'))) await page.keyboard.press('Escape');
  assert.ok(await shown('#pause-main') && !(await shown('#pause-keys')));
  await page.click('#pause-exit');
  await page.click('#pause-exit');
  assert.equal(await state(), 'menu');
  await page.click('#settings-button');
  assert.ok(await shown('#pause-opts'));
  if (shots) {
    for (const [w, h] of [[1920, 1080], [1024, 600], [844, 390], [390, 844]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(400);
      await shot(`settings-${w}`);
      await page.click('#opt-keys');
      await shot(`keys-${w}`);
      await page.click('#keys-back');
    }
  }
  assert.deepEqual(errors, []);
  console.log('Settings and key bindings OK');
} finally {
  await browser?.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
}
