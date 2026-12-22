import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

/*
 * Whole matches played by the bots, fast: every frame is the game's longest step (0.1 s) and nothing is drawn.
 * Solo, Squad (3 AI teammates), Versus (5 AI opponents) and a second Solo without reloading. The player can't be
 * hurt and stays where it landed. Fails on page errors, positions that are not numbers, bots under the ground or a
 * match that doesn't end; prints match length, memory and bots that stood still for long.
 * Usage: CHROME_PATH=... npm run test:matches
 */
const server = await createServer({
  server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
  cacheDir: 'node_modules/.vite-matches',
  logLevel: 'error',
});
await server.listen();
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    args: ['--enable-unsafe-swiftshader', '--disable-dev-shm-usage'],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' });
  page.setDefaultTimeout(180000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => localStorage.setItem('skyfall-settings', JSON.stringify({ graphics: 'fast' })));
  await page.goto(server.resolvedUrls.local[0] + '?debug&offline');
  await page.waitForFunction(() => window.__game?.state() === 'menu');
  await page.evaluate(async () => {
    const paths = ['match/session', 'match/player', 'match/actors', 'match/storm', 'world/terrain', 'engine/scene'];
    window.m = Object.assign({}, ...await Promise.all(paths.map((p) => import('/src/' + p + '.js'))));
    m.clock.getDelta = () => 0.1;
    m.renderer.render = () => {};
  });

  const play = async (mode) => {
    await page.evaluate((mode) => {
      const q = (s) => document.querySelector(s);
      if (q('#return-button')?.offsetParent) q('#return-button').click();
      q(`#${mode}-mode`).click();
      if (mode !== 'solo') {
        while (q('.squad-slot .remove')) q('.squad-slot .remove').click();
        for (let k = 0; k < (mode === 'squad' ? 3 : 5); k++) q('.add-mate')?.click();
      }
      q('#play-button').click();
      window.__game.god(true);
    }, mode);
    await page.waitForFunction(() => window.__game.state() === 'bus');
    await page.evaluate(() => window.__game.land());
    const still = new Map();
    const problems = [];
    let last;
    const started = Date.now();
    while (Date.now() - started < 300000) {
      await page.waitForTimeout(1000);
      last = await page.evaluate(() => {
        const { match, bots, terrainY, player } = m;
        return {
          state: match.state, time: match.time, phase: m.storm.index,
          bots: bots.map((b) => (b.status === 'dead' ? null : [b.status, b.pos.x, b.pos.y, b.pos.z, terrainY(b.pos.x, b.pos.z)])),
          player: [player.pos.x, player.pos.y, player.pos.z],
          heap: window.__game.heapInfo(),
        };
      });
      if (!last.player.every(Number.isFinite)) problems.push(`player position ${last.player}`);
      last.bots.forEach((b, i) => {
        if (!b) return still.delete(i);
        const [status, x, y, z, ground] = b;
        if (![x, y, z].every(Number.isFinite)) problems.push(`bot ${i} position ${[x, y, z]}`);
        else if (status === 'alive' && y < ground - 1.5) problems.push(`bot ${i} under the ground at ${x.toFixed(0)}, ${z.toFixed(0)}`);
        const s = still.get(i);
        if (!s || Math.hypot(s.x - x, s.z - z) > 2) still.set(i, { x, z, since: last.time });
      });
      if (last.state === 'result') break;
    }
    const stood = [...still.entries()].filter(([, s]) => last.time - s.since > 60).map(([i]) => i);
    const report = { mode, end: last.state, minutes: +(last.time / 60).toFixed(1), stormPhase: last.phase, heap: last.heap, stoodStillOver60s: stood };
    console.log('Match', report);
    assert.deepEqual([...new Set(problems)].slice(0, 5), [], `${mode}: odd positions`);
    assert.equal(last.state, 'result', `${mode}: the match ended`);
    return report;
  };

  const rounds = [await play('solo'), await play('squad'), await play('versus'), await play('solo')];
  const objects = rounds.map((r) => r.heap.objects);
  // a second Solo match should not leave more objects in the scene than the first one
  assert.ok(objects[3] <= objects[0] * 1.05, `Scene objects grow between matches: ${objects}`);
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await server.close();
}
