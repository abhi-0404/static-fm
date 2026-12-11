// Capture review screenshots and run layout / camera checks against a running dev server.
// Usage: node scripts/shots.mjs <baseUrl> <outDir>
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

const base = process.argv[2] ?? 'http://localhost:5180';
const out = process.argv[3] ?? 'test-results/shots';
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const errors = [];
const report = { overlaps: [], cameraInside: 0, cameraSamples: 0, notes: [] };

/** Overlays that must never cover each other (selector, label). */
const OVERLAYS = ['.hud-top-left', '.hud-gig', '.toasts', '.minimap', '.hud-speed', '.radio', '.hud-prompt', '.objective'];

async function checkOverlaps(page, label) {
  const found = await page.evaluate((sels) => {
    const rects = [];
    for (const s of sels) {
      for (const el of document.querySelectorAll(s)) {
        if (el.classList.contains('hidden')) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 2 || r.height < 2) continue;
        if (s === '.toasts' && el.children.length === 0) continue;
        rects.push({ s, x0: r.left, y0: r.top, x1: r.right, y1: r.bottom });
      }
    }
    const hits = [];
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i];
        const b = rects[j];
        const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
        const h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
        if (w > 1 && h > 1) hits.push(`${a.s} x ${b.s} (${Math.round(w)}x${Math.round(h)})`);
      }
    }
    return { hits, visible: rects.map((r) => r.s) };
  }, OVERLAYS);
  for (const h of found.hits) report.overlaps.push(`${label}: ${h}`);
  return found;
}

async function runTestMode(width, height) {
  const tag = `${width}x${height}`;
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const shot = async (name) => {
    await page.waitForTimeout(700);
    await checkOverlaps(page, `${tag}/${name}`);
    await page.screenshot({ path: `${out}/${tag}-${name}.png` });
  };

  await page.goto(`${base}/?test=1&seed=42&quality=high`);
  await page.waitForFunction(() => window.__game?.ready === true, undefined, { timeout: 150000 }).catch(async (e) => {
    await page.screenshot({ path: `${out}/failed.png` });
    console.log(errors);
    throw e;
  });
  await shot('01-spawn-foot-prompt');
  await page.evaluate(() => window.__game.step(5, { interact: true }));
  await page.evaluate(() => window.__game.step(30));
  await shot('02-in-car');
  await page.evaluate(() => window.__game.step(150, { throttle: 1 }));
  await shot('03-driving');

  // Camera occlusion: stand next to building walls, then check the camera is never inside a building.
  const spots = await page.evaluate(() => {
    const w = window.__game.state().world;
    const out = [];
    for (const b of w.buildings.slice(0, 400)) {
      if (b.height < 14) continue;
      const cx = (b.rect.minX + b.rect.maxX) / 2;
      const cz = (b.rect.minZ + b.rect.maxZ) / 2;
      out.push({ x: b.rect.minX - 2.2, z: cz }, { x: cx, z: b.rect.minZ - 2.2 });
      if (out.length >= 12) break;
    }
    return out;
  });
  let n = 0;
  for (const s of spots) {
    await page.evaluate((p) => { window.__game.sim.teleport(p); window.__game.step(20); }, s);
    await page.waitForTimeout(250);
    for (let k = 0; k < 4; k++) {
      await page.evaluate(() => window.__game.step(25, { throttle: 0.6, steer: 0.3 }));
      await page.waitForTimeout(120);
      const inside = await page.evaluate(() => {
        const g = window.__game;
        const c = g.camera();
        return g.state().world.buildings.some((b) => c.x > b.rect.minX && c.x < b.rect.maxX && c.z > b.rect.minZ && c.z < b.rect.maxZ && c.y < b.height) || c.y < 0.3;
      });
      report.cameraSamples++;
      if (inside) report.cameraInside++;
    }
    if (n++ < 3) await shot(`05-camera-wall-${n}`);
  }

  const lm = await page.evaluate(() => window.__game.state().world.landmarks.map((l) => ({ id: l.id, x: l.pos.x, z: l.pos.z })));
  for (const id of ['neon_mall', 'pier']) {
    const l = lm.find((m) => m.id === id);
    if (!l) continue;
    await page.evaluate(({ x, z }) => { window.__game.sim.teleport({ x, z }); window.__game.step(60); }, l);
    await shot(`04-${id}`);
  }

  // Gig in progress, a toast and the radio airing a line.
  await page.evaluate(async () => {
    const g = window.__game;
    for (let i = 0; i < 400 && g.state().offers.length === 0; i++) {
      g.step(30);
      await new Promise((r) => setTimeout(r, 25));
    }
  });
  await page.keyboard.press('g');
  await page.waitForTimeout(500);
  await shot('06-board');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  await page.evaluate(() => window.__game.step(120, { throttle: 1 }));
  await page.evaluate(() => window.__game.sim.setHeat(2));
  await page.evaluate(() => window.__game.step(30));
  await shot('07-gig-active');
  await page.keyboard.press('g');
  await page.waitForTimeout(400);
  await shot('08-board-gig-active-abandon');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  await shot('09-pause');
  await page.close();
}

async function runTitleAndOnboarding(width, height) {
  const tag = `${width}x${height}`;
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.addInitScript(() => {
    localStorage.clear();
    localStorage.setItem('static-fm.settings.v1', JSON.stringify({ voice: 'off', ai: 'offline', quality: 'medium', musicVolume: 0.5, musicMuted: true }));
  });
  await page.goto(`${base}/?seed=42&quality=medium`);
  await page.waitForTimeout(6000);
  await page.screenshot({ path: `${out}/${tag}-10-title-a.png` });
  await page.waitForTimeout(9000);
  await page.screenshot({ path: `${out}/${tag}-11-title-b.png` });
  await page.keyboard.press('Enter');
  await page.waitForSelector('.objective:not(.hidden)', { timeout: 90000 }).catch(() => report.notes.push('objective tracker did not appear'));
  await page.waitForTimeout(1500);
  await checkOverlaps(page, `${tag}/12-onboarding`);
  await page.screenshot({ path: `${out}/${tag}-12-onboarding-car.png` });
  await page.close();
}

// ONLY=title runs just the title screen and onboarding part.
if (process.env.ONLY !== 'title') {
  await runTestMode(1280, 720);
  await runTestMode(1920, 1080);
}
await runTitleAndOnboarding(1280, 720);
console.log(JSON.stringify({ ...report, errors }, null, 1));
await browser.close();
