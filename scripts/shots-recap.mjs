// Screenshots of the fame HUD, the respray garage hint and the night recap card, at 1280x720 and 1920x1080.
// Usage: node scripts/shots-recap.mjs <baseUrl> <outDir>   (needs a dev server, e.g. pnpm vite --port 5180)
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

const base = process.argv[2] ?? 'http://localhost:5180';
const out = process.argv[3] ?? 'test-results/shots-recap';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errors = [];

async function run(width, height) {
  const tag = `${width}x${height}`;
  const context = await browser.newContext({ viewport: { width, height }, acceptDownloads: true });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(`${base}/?test=1&seed=42&quality=medium&night=900`);
  await page.waitForFunction(() => window.__game?.ready === true, undefined, { timeout: 150000 });
  await page.evaluate(() => window.__game.step(5, { interact: true }));

  // Wanted, just outside the garage: the minimap marker is on.
  await page.evaluate(() => {
    const g = window.__game;
    const s = g.state();
    s.vehicles.splice(0, s.vehicles.length, ...s.vehicles.filter((v) => v.role === 'player' || v.role === 'abandoned'));
    const door = g.sim.resolveTarget('respray');
    g.sim.teleport({ x: door.x, z: door.z + 40 });
    g.sim.setHeat(3);
    g.step(30);
  });
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${out}/${tag}-01-garage-minimap.png` });

  // Drive in: fresh paint toast.
  await page.evaluate(() => {
    const g = window.__game;
    const door = g.sim.resolveTarget('respray');
    g.state().player.cash = 3000;
    g.sim.teleport(door);
    g.step(4);
  });
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${out}/${tag}-02-respray-toast.png` });

  // A night worth talking about, so fame climbs.
  await page.evaluate(() => {
    const g = window.__game;
    const t = g.state().time;
    for (let i = 0; i < 7; i++) g.sim.events.emit({ type: 'prop_smashed', t: t + i * 0.1, prop: 'hydrant', street: 'Gullwing Ave' });
    g.sim.events.emit({ type: 'big_air', t, airTime: 2.4, street: 'Halcyon Pier' });
    g.sim.events.emit({ type: 'chase_ended', t, outcome: 'busted', duration: 31, street: 'Noodle Street' });
  });
  await page.evaluate(async () => {
    const g = window.__game;
    for (let i = 0; i < 800 && g.fame().tier < 2; i++) {
      g.step(10);
      if (i % 40 === 0) {
        const t = g.state().time;
        g.sim.events.emit({ type: 'chase_ended', t, outcome: 'escaped', duration: 20 + i / 40, street: 'Gravy Boulevard' });
        g.sim.events.emit({ type: 'gig_completed', t, gigId: `x${i}`, title: 'Hot Take Delivery', payout: 240, bonus: 40, time: 80 });
      }
      await new Promise((r) => setTimeout(r, 30));
    }
  });
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${out}/${tag}-03-hud-fame.png` });
  await page.screenshot({ path: `${out}/${tag}-03b-hud-fame-crop.png`, clip: { x: 0, y: 0, width: Math.min(width, 520), height: 260 } });

  await page.evaluate(() => window.__game.endNight());
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${out}/${tag}-04-recap.png` });
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('recap-save').click()]);
  await download.saveAs(`${out}/${tag}-05-saved-card.png`);
  await context.close();
}

// SIZES=1280 runs only the small viewport.
if (process.env.SIZES !== '1920') await run(1280, 720);
if (process.env.SIZES !== '1280') await run(1920, 1080);
console.log(JSON.stringify({ errors }, null, 1));
await browser.close();
