// Real-GPU frame-time check: node scripts/perf.mjs <baseUrl> [quality]
// Launches headed Chromium (uses the machine GPU), starts a game, drives for ~20 s and reports frame times.
import { chromium } from '@playwright/test';

const base = process.argv[2] ?? 'http://localhost:5180';
const quality = process.argv[3] ?? 'high';
const browser = await chromium.launch({ headless: false, args: ['--ignore-gpu-blocklist', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

await page.goto(`${base}/?seed=42&quality=${quality}`);
await page.waitForTimeout(5000);
const gpu = await page.evaluate(() => {
  const gl = document.createElement('canvas').getContext('webgl2');
  const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
  return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown';
});
await page.keyboard.press('Enter');
await page.waitForTimeout(3000);
await page.keyboard.press('e');
await page.waitForTimeout(800);
await page.evaluate(() => {
  window.__frames = [];
  let last = performance.now();
  const tick = (t) => { window.__frames.push(t - last); last = t; requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
});
const drive = async (key, ms) => { await page.keyboard.down(key); await page.waitForTimeout(ms); await page.keyboard.up(key); };
for (let i = 0; i < 4; i++) {
  await page.keyboard.down('w');
  await drive(i % 2 ? 'a' : 'd', 1200);
  await page.waitForTimeout(3000);
  await page.keyboard.up('w');
}
const stats = await page.evaluate(() => {
  const f = window.__frames.slice(Math.min(10, window.__frames.length - 1)).sort((a, b) => a - b);
  const avg = f.reduce((s, x) => s + x, 0) / f.length;
  return { frames: f.length, avgMs: +avg.toFixed(2), fps: +(1000 / avg).toFixed(1), p95Ms: +f[Math.floor(f.length * 0.95)].toFixed(2), maxMs: +f[f.length - 1].toFixed(2) };
});
await page.screenshot({ path: 'test-results/perf-' + quality + '.png' });
console.log(JSON.stringify({ gpu, quality, ...stats, errors }));
await browser.close();
