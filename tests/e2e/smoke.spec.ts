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

  // Test mode never writes the saved settings (it must not leave voice 'off' behind).
  expect(await page.evaluate(() => localStorage.getItem('static-fm.settings.v1'))).toBeNull();

  // Teleporting while the camera is running must not put the camera inside a building.
  const insideBuilding = await page.evaluate(async () => {
    const g = window.__game!;
    const w = g.state().world;
    const b = w.buildings.find((x) => x.height > 14)!;
    g.sim.teleport({ x: b.rect.minX - 2.2, z: (b.rect.minZ + b.rect.maxZ) / 2 });
    g.step(20);
    await new Promise((r) => setTimeout(r, 400));
    const c = g.camera();
    return w.buildings.some((x) => c.x > x.rect.minX && c.x < x.rect.maxX && c.z > x.rect.minZ && c.z < x.rect.maxZ && c.y < x.height);
  });
  expect(insideBuilding).toBe(false);

  // The gig step toasts never read like "STEP 3/2": the step number never exceeds the total.
  const stepToasts = await page.locator('.toast-title').allTextContents();
  for (const t of stepToasts) {
    const m = /^STEP (\d+)\/(\d+)$/.exec(t.trim());
    if (m) expect(Number(m[1])).toBeLessThanOrEqual(Number(m[2]));
  }

  // Pause menu offers "abandon gig" while a gig runs; abandoning fails the gig with reason 'abandoned' and clears the HUD.
  await page.keyboard.press('Escape');
  const pause = page.locator('.pause:not(.hidden)');
  await expect(pause).toBeVisible();
  const abandon = page.getByTestId('pause-abandon-gig');
  await expect(abandon).toBeVisible();
  await abandon.click();
  await abandon.click();
  await expect(pause).toBeHidden();
  expect(await page.evaluate(() => window.__game!.state().gig?.status)).toBe('failed');
  expect(await page.evaluate(() => window.__game!.events().filter((e) => e.type === 'gig_failed').map((e) => (e as { reason: string }).reason))).toContain('abandoned');
  await expect(page.locator('.hud-gig')).toBeHidden();

  expect(errors, errors.join('\n')).toEqual([]);
});

test('contract board offers abandon while a gig is active, and gig_step is only emitted for the next step', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  await page.goto('/?test=1&seed=42&quality=low');
  await page.waitForFunction(() => window.__game?.ready === true, undefined, { timeout: 60_000 });
  await page.evaluate(() => window.__game!.step(5, { interact: true }));

  // Post a two-step gig and walk through it.
  await page.evaluate(() => {
    const g = window.__game!;
    g.sim.addOffer({
      id: 'e2e-two-step',
      type: 'delivery',
      title: 'E2E Two Step',
      giver: 'Tester',
      brief: 'Go there, then there.',
      steps: [
        { label: 'First stop', at: 'pier', timeLimit: 0 },
        { label: 'Second stop', at: 'burger_shack', timeLimit: 0 },
      ],
      payout: 100,
      rules: {},
      source: 'template',
    });
  });
  await page.keyboard.press('g');
  const board = page.locator('.board:not(.hidden)');
  await expect(board).toBeVisible();
  await board.locator('.card', { hasText: 'E2E Two Step' }).click();
  await page.keyboard.press('Enter');
  await expect(board).toBeHidden();
  await page.evaluate(() => {
    const g = window.__game!;
    g.sim.teleport(g.sim.resolveTarget('pier')!);
    g.step(3);
  });
  await expect(page.locator('.toast-title', { hasText: 'STEP 2/2' })).toBeVisible();
  await expect(page.locator('.hud-gig')).toContainText('2/2');

  // Finishing the last step shows no further step toast, only completion.
  await page.evaluate(() => {
    const g = window.__game!;
    g.sim.teleport(g.sim.resolveTarget('burger_shack')!);
    g.step(3);
  });
  await expect(page.locator('.toast-title', { hasText: 'GIG COMPLETE' })).toBeVisible();
  await expect(page.locator('.toast-title', { hasText: /STEP 3\/2/ })).toHaveCount(0);

  // A second gig, abandoned from the contract board with the confirm click.
  await page.evaluate(() => {
    const g = window.__game!;
    g.step(60 * 5);
    g.sim.addOffer({ id: 'e2e-quit', type: 'delivery', title: 'E2E Quit', giver: 'Tester', brief: 'x', steps: [{ label: 'Go', at: 'pier', timeLimit: 0 }], payout: 50, rules: {}, source: 'template' });
    g.sim.startGig('e2e-quit');
  });
  await page.keyboard.press('g');
  await expect(board).toBeVisible();
  await expect(board.getByTestId('abandon-gig')).toBeVisible();
  await board.getByTestId('abandon-gig').click();
  await board.getByTestId('abandon-gig').click();
  await expect(page.locator('.hud-gig')).toBeHidden();
  expect(await page.evaluate(() => window.__game!.events().filter((e) => e.type === 'gig_failed').map((e) => (e as { reason: string }).reason))).toContain('abandoned');
  expect(errors, errors.join('\n')).toEqual([]);
});
