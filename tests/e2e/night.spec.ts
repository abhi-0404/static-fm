import { expect, test, type ConsoleMessage, type Page } from '@playwright/test';
import '../../src/app/testHooks';

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m: ConsoleMessage) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  return errors;
}

async function boot(page: Page, query: string): Promise<void> {
  await page.goto(`/?test=1&quality=low&${query}`);
  await page.waitForFunction(() => window.__game?.ready === true, undefined, { timeout: 60_000 });
  await page.evaluate(() => window.__game!.step(5, { interact: true }));
}

test('fame, respray and the night recap: play a bit, sign off, read the card, start another night', async ({ page, context }) => {
  test.setTimeout(240_000);
  const errors = watchErrors(page);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await boot(page, 'seed=42&night=900');
  await expect(page.getByTestId('fame-name')).toHaveText('Who?');
  await expect(page.getByTestId('hud-fame')).toBeVisible();

  // Respray: wanted, at the garage door, slowly, with cash and no cops around.
  await page.evaluate(() => {
    const g = window.__game!;
    const s = g.state();
    s.vehicles.splice(0, s.vehicles.length, ...s.vehicles.filter((v) => v.role !== 'police' && v.role !== 'traffic' && v.role !== 'parked'));
    g.sim.teleport(g.sim.resolveTarget('respray')!);
    g.sim.setHeat(2);
    s.player.cash = 2000;
    g.step(3);
  });
  await expect(page.locator('.toast-title', { hasText: 'FRESH PAINT' })).toBeVisible();
  const spray = await page.evaluate(() => {
    const g = window.__game!;
    return { events: g.events().filter((e) => e.type === 'respray').length, heat: g.state().player.heat, cash: g.state().player.cash };
  });
  expect(spray).toEqual({ events: 1, heat: 0, cash: 1700 });

  // Take a real gig: post an offer, start it, drive through its steps (teleport to each target).
  await page.evaluate(() => {
    const g = window.__game!;
    g.sim.addOffer({
      id: 'e2e-night',
      type: 'delivery',
      title: 'E2E Night Run',
      giver: 'Tester',
      brief: 'Go there, then there, for the recap.',
      steps: [
        { label: 'First stop', at: 'pier', timeLimit: 0 },
        { label: 'Second stop', at: 'burger_shack', timeLimit: 0 },
      ],
      payout: 300,
      rules: {},
      source: 'template',
    });
    g.sim.startGig('e2e-night');
    g.sim.teleport(g.sim.resolveTarget('pier')!);
    g.step(3);
    g.sim.teleport(g.sim.resolveTarget('burger_shack')!);
    g.step(3);
  });
  expect(await page.evaluate(() => window.__game!.state().stats.gigsDone)).toBe(1);

  // Things the station can talk about (real events on the sim bus), then let the radio air them.
  await page.evaluate(() => {
    const g = window.__game!;
    const t = g.state().time;
    for (let i = 0; i < 5; i++) g.sim.events.emit({ type: 'prop_smashed', t: t + i * 0.1, prop: 'hydrant', street: 'Gullwing Ave' });
    g.sim.events.emit({ type: 'big_air', t, airTime: 2.4, street: 'Halcyon Pier' });
    g.sim.events.emit({ type: 'chase_ended', t, outcome: 'busted', duration: 31, street: 'Noodle Street' });
  });
  // The first segment about the player earns fame; reaching a tier shows a toast (right away, they only last a few seconds).
  await page.evaluate(async () => {
    const g = window.__game!;
    for (let i = 0; i < 600 && g.fame().tier < 1; i++) {
      g.step(10);
      await new Promise((r) => setTimeout(r, 30));
    }
  });
  await expect(page.locator('.toast-title', { hasText: 'FAME:' })).toBeVisible();
  // ...and the station reacts to the tier-up with an urgent DJ segment of its own.
  await page.evaluate(async () => {
    const g = window.__game!;
    for (let i = 0; i < 600 && !g.radioLines().some((l) => l.special === 'fame_up'); i++) {
      g.step(10);
      await new Promise((r) => setTimeout(r, 40));
    }
  });
  const lines = await page.evaluate(() => window.__game!.radioLines());
  expect(lines.some((l) => l.about === true && (l.salience ?? 0) >= 7)).toBe(true);
  expect(lines.some((l) => l.special === 'fame_up')).toBe(true);
  const fame = await page.evaluate(() => window.__game!.fame());
  expect(fame.points).toBeGreaterThan(0);
  expect(fame.tier).toBeGreaterThanOrEqual(1);
  await expect(page.getByTestId('fame-name')).toHaveText(fame.tierName);

  // End the night from the hook: the sim stops, the card shows stats and at least one quote.
  const recap = await page.evaluate(() => window.__game!.endNight());
  expect(recap).not.toBeNull();
  const card = page.getByTestId('recap');
  await expect(card).toBeVisible();
  await expect(page.getByTestId('recap-title')).toHaveText('YOUR NIGHT ON STATIC FM');
  await expect(page.getByTestId('recap-alias')).not.toHaveText('');
  await expect(page.getByTestId('recap-tier')).toHaveText(fame.tierName.toUpperCase());
  await expect(page.getByTestId('recap-stats')).toContainText('GIGS DONE');
  await expect(page.getByTestId('recap-stats')).toContainText('CASH EARNED');
  expect(recap!.stats.gigsDone).toBe(1);
  expect(recap!.stats.cashEarned).toBeGreaterThanOrEqual(300);
  expect(recap!.stats.longestAirS).toBe(2.4);
  expect(await page.getByTestId('recap-quote').count()).toBeGreaterThanOrEqual(1);
  await expect(page.getByTestId('recap-signoff')).toBeVisible();
  expect(await page.evaluate(() => window.__game!.night().phase)).toBe('over');

  // The sim is paused: more steps change nothing.
  const t0 = await page.evaluate(() => window.__game!.state().time);
  await page.evaluate(() => window.__game!.step(120));
  expect(await page.evaluate(() => window.__game!.state().time)).toBe(t0);
  await page.screenshot({ path: 'test-results/recap-card.png' });

  // Copy puts a short text version on the clipboard; Save card downloads a PNG.
  await page.getByTestId('recap-copy').click();
  await expect(page.getByTestId('recap-status')).toContainText(/Copied|not available/);
  const copied = await page.evaluate(() => navigator.clipboard.readText().catch(() => ''));
  if (copied) expect(copied).toContain('YOUR NIGHT ON STATIC FM');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('recap-save').click()]);
  expect(download.suggestedFilename()).toBe('static-fm-night.png');

  // Another night (the button pulses, so skip Playwright's stability wait): a new seed and a fresh run, nothing carried over.
  await Promise.all([page.waitForURL((u) => !u.search.includes('seed=42')), page.getByTestId('recap-another').click({ force: true })]);
  await page.waitForFunction(() => window.__game?.ready === true, undefined, { timeout: 60_000 });
  const fresh = await page.evaluate(() => {
    const g = window.__game!;
    return { time: g.state().time, cash: g.state().player.cash, gigs: g.state().stats.gigsDone, fame: g.fame().points, phase: g.night().phase, lines: g.radioLines().length };
  });
  expect(fresh).toMatchObject({ time: 0, cash: 500, gigs: 0, fame: 0, phase: 'running' });
  await expect(page.getByTestId('recap')).toBeHidden();
  expect(errors, errors.join('\n')).toEqual([]);
});

test('the night ends by itself, and "Sign off for the night" in the pause menu ends it early', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = watchErrors(page);
  await boot(page, 'seed=7&night=6');
  expect(await page.evaluate(() => window.__game!.night())).toMatchObject({ phase: 'running', lengthS: 6 });

  // Pause menu: the button needs a confirming second click, then the card appears.
  await page.keyboard.press('Escape');
  const pause = page.locator('.pause:not(.hidden)');
  await expect(pause).toBeVisible();
  const signOff = page.getByTestId('pause-sign-off');
  // The confirmation window is short, so do both clicks in one page task (a slow machine can let it lapse between two Playwright clicks).
  const armed = await signOff.evaluate((el) => {
    const btn = el as HTMLButtonElement;
    btn.click();
    const text = btn.textContent ?? '';
    btn.click();
    return text;
  });
  expect(armed).toContain('SURE');
  await expect(page.getByTestId('recap')).toBeVisible({ timeout: 60_000 });
  await expect(pause).toBeHidden();
  expect(await page.evaluate(() => window.__game!.night().phase)).toBe('over');
  await expect(page.getByTestId('recap-signoff')).toBeVisible();

  // A second page: let the clock run out naturally (6 s of sim time).
  await page.goto('/?test=1&quality=low&seed=9&night=6');
  await page.waitForFunction(() => window.__game?.ready === true, undefined, { timeout: 60_000 });
  await page.evaluate(() => window.__game!.step(300));
  expect(await page.evaluate(() => window.__game!.night().progress)).toBeLessThan(1);
  await page.evaluate(() => window.__game!.step(80));
  await expect(page.getByTestId('recap')).toBeVisible();
  await expect(page.getByTestId('recap-title')).toHaveText('YOUR NIGHT ON STATIC FM');
  expect(errors, errors.join('\n')).toEqual([]);
});
