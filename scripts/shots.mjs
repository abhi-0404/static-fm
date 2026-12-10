// Capture review screenshots of the running game: node scripts/shots.mjs <baseUrl> <outDir>
import { chromium } from '@playwright/test';

const base = process.argv[2] ?? 'http://localhost:5180';
const out = process.argv[3] ?? 'test-results/shots';
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

async function shot(name) {
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${out}/${name}.png` });
}

await page.goto(`${base}/?test=1&seed=42&quality=high`);
await page.waitForFunction(() => window.__game?.ready === true, undefined, { timeout: 150000 }).catch(async (e) => { await page.screenshot({ path: out + '/failed.png' }); console.log(errors); throw e; });
await shot('01-spawn-foot');
await page.evaluate(() => window.__game.step(5, { interact: true }));
await page.evaluate(() => window.__game.step(30));
await shot('02-in-car');
await page.evaluate(() => window.__game.step(150, { throttle: 1 }));
await shot('03-driving');
const lm = await page.evaluate(() => window.__game.state().world.landmarks.map((l) => ({ id: l.id, x: l.pos.x, z: l.pos.z })));
for (const id of ['neon_mall', 'pier', 'old_church']) {
  const l = lm.find((m) => m.id === id);
  if (!l) continue;
  await page.evaluate(({ x, z }) => { window.__game.sim.teleport({ x, z }); window.__game.step(60); }, l);
  await shot(`04-${id}`);
}
await page.goto(`${base}/?seed=42&quality=high`);
await page.waitForTimeout(4000);
await shot('00-title');
console.log(JSON.stringify({ landmarks: lm.length, errors }, null, 1));
await browser.close();
