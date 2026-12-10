import { expect, test, type ConsoleMessage } from '@playwright/test';
import '../../src/app/testHooks';

test('boots, drives, opens the contract board and starts a gig', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m: ConsoleMessage) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));

  await page.goto('/?test=1&seed=42&quality=medium');
  await page.waitForFunction(() => window.__game?.ready === true, undefined, { timeout: 60_000 });

  // The player starts on foot next to a car: press E (interact), then drive.
  const start = await page.evaluate(() => window.__game!.state().player.mode);
  if (start === 'foot') await page.evaluate(() => window.__game!.step(5, { interact: true }));

  // Drive: full throttle for 600 ticks (10 simulated seconds).
  const before = await page.evaluate(() => {
    const s = window.__game!.state();
    return { x: s.player.pos.x, z: s.player.pos.z, mode: s.player.mode };
  });
  const after = await page.evaluate(() => {
    const g = window.__game!;
    g.step(600, { throttle: 1 });
    const s = g.state();
    const v = s.vehicles.find((c) => c.id === s.player.vehicleId);
    return { x: s.player.pos.x, z: s.player.pos.z, speed: v ? Math.hypot(v.vel.x, v.vel.z) : 0, mode: s.player.mode };
  });
  expect(before.mode).toBe('vehicle');
  expect(after.speed).toBeGreaterThan(0);
  expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeGreaterThan(1);

  // The gig director posts offers while the sim steps.
  await page.evaluate(async () => {
    const g = window.__game!;
    for (let i = 0; i < 400 && g.state().offers.length === 0; i++) {
      g.step(30);
      await new Promise((r) => setTimeout(r, 25));
    }
  });
  expect(await page.evaluate(() => window.__game!.state().offers.length)).toBeGreaterThan(0);

  // Contract board: open with G, start the first gig with Enter.
  await page.keyboard.press('g');
  const board = page.locator('.board:not(.hidden)');
  await expect(board).toBeVisible();
  await expect(board.locator('.card').first()).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(board).toBeHidden();
  expect(await page.evaluate(() => window.__game!.state().gig?.status)).toBe('active');
  await expect(page.locator('.hud-gig')).toBeVisible();

  await page.evaluate(() => window.__game!.step(120, { throttle: 1 }));
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'test-results/smoke.png' });

  expect(errors, errors.join('\n')).toEqual([]);
});
