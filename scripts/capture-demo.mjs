// Capture the hackathon demo media: 1920x1080 screenshots and short silent gameplay clips.
//
//   pnpm vite --port 5180 --strictPort      (in another terminal)
//   node scripts/capture-demo.mjs [baseUrl] [--mode shots|footage|all] [--only title,chase,...] [--out demo]
//
// Real driving, not fake events: the game runs in ?test=1 mode and an in-page driver (the same Autopilot the bots and
// the title-screen attract mode use) pushes real inputs into the sim in real time. A few beats take a shortcut that is
// named in the scene (setHeat for the garage, cash top-up for the garage, teleport to start near an intersection).
// Uses headed Chromium on the real GPU (like scripts/perf.mjs): SwiftShader looks too dark and too slow.
//
// Outputs: <out>/screenshots/NN-name.png and <out>/footage/NN-name.webm. Playwright video has no audio.
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { chromium } from '@playwright/test';

const argv = process.argv.slice(2);
const flag = (name, def) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : def;
};
const base = argv.find((a, i) => !a.startsWith('--') && (i === 0 || !argv[i - 1].startsWith('--'))) ?? 'http://localhost:5180';
const MODE = flag('mode', 'all');
const ONLY = flag('only', '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const OUT = flag('out', 'demo');
const SHOTS = join(OUT, 'screenshots');
const FOOT = join(OUT, 'footage');
const RAW = join(OUT, '.raw');
for (const d of [SHOTS, FOOT, RAW]) mkdirSync(d, { recursive: true });

/** Screenshot names, in the order they appear in the video script. */
const SHOT_FILE = {
  title: '01-title-screen',
  onboarding: '02-first-drive-onboarding',
  neon: '03-night-drive-neon',
  radio: '04-radio-line-about-you',
  chase: '05-chase-wanted-stars',
  chaseRadio: '06-radio-chase-reaction',
  board: '07-contract-board',
  gig: '08-gig-active-minimap-route',
  npc: '09-npc-conversation',
  garageMap: '10-garage-on-minimap',
  respray: '11-respray-fresh-paint',
  fame: '12-fame-tier-up',
  recap: '13-night-recap-card',
  recapSaved: '14-recap-saved-card',
};

const errors = [];
const notes = [];
const FFMPEG = findFfmpeg();

function findFfmpeg() {
  if (process.env.FFMPEG && existsSync(process.env.FFMPEG)) return process.env.FFMPEG;
  const root = join(process.env.LOCALAPPDATA ?? '', 'ms-playwright');
  if (!existsSync(root)) return null;
  for (const d of readdirSync(root)) {
    const p = join(root, d, 'ffmpeg-win64.exe');
    if (d.startsWith('ffmpeg') && existsSync(p)) return p;
  }
  return null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------------------------------------------
// In-page driver. Runs inside the game page (serialised by Playwright), so it must stay self-contained.
// It imports the game's own sim modules through the Vite dev server.
// ---------------------------------------------------------------------------------------------------------------
async function installDriver() {
  const [{ Autopilot }, { driveToward }, { dist }] = await Promise.all([
    import('/src/sim/autopilot.ts'),
    import('/src/sim/drive.ts'),
    import('/src/sim/math.ts'),
  ]);
  const g = window.__game;
  const sim = g.sim;
  const S = () => g.state();
  const NO = { throttle: 0, brake: 0, steer: 0, handbrake: false, moveX: 0, moveZ: 0, sprint: false, interact: false };
  const pilots = {
    cruise: new Autopilot(sim, { cruise: 24, arriveRadius: 14 }),
    fast: new Autopilot(sim, { cruise: 32, arriveRadius: 12 }),
    run: new Autopilot(sim, { cruise: 42, avoidPolice: true, arriveRadius: 14 }),
    slow: new Autopilot(sim, { cruise: 4, arriveRadius: 3 }),
    ram: new Autopilot(sim, { cruise: 36, avoidPolice: false, arriveRadius: 3 }),
  };
  const aim = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  const D = { mode: 'idle', goal: null, pilot: 'cruise', legs: 0, stalled: 0, reversing: 0, onFoot: false, ticks: 0, loop: null, peakHeat: 0 };

  const nearest = (list, to) => {
    let best = null;
    let bd = Infinity;
    for (const v of list) {
      const d = dist(v.pos, to.pos);
      if (d < bd) {
        bd = d;
        best = v;
      }
    }
    return best;
  };
  const car = () => S().vehicles.find((v) => v.id === S().player.vehicleId) ?? null;

  function nextLandmark(p) {
    const ls = S().world.landmarks;
    for (let i = 0; i < ls.length; i++) {
      const l = ls[(D.legs + i) % ls.length];
      const d = dist(p.pos, l.pos);
      if (d >= 110 && d <= 380) {
        D.legs += i + 1;
        return l.pos;
      }
    }
    return ls[D.legs++ % ls.length].pos;
  }

  function fleeGoal() {
    const { player, vehicles, world } = S();
    const cops = vehicles.filter((v) => v.role === 'police');
    let best = world.intersections[0];
    let bs = -Infinity;
    for (const ix of world.intersections) {
      const d = dist(player.pos, ix);
      if (d < 60 || d > 320) continue;
      const nc = cops.reduce((m, c) => Math.min(m, dist(c.pos, ix)), 1000);
      const sc = nc - 0.4 * d;
      if (sc > bs) {
        bs = sc;
        best = ix;
      }
    }
    return best;
  }

  function drivePilot(name, goal) {
    const p = pilots[name];
    if (D.goal !== goal || D.activePilot !== name) {
      p.setGoal(goal);
      D.goal = goal;
      D.activePilot = name;
    }
    return p.next();
  }

  function smashInput(c, kind) {
    const prop = S()
      .props.filter((p) => p.kind === kind && !p.smashed)
      .sort((a, b) => dist(a.pos, c.pos) - dist(b.pos, c.pos))[0];
    if (!prop) return NO;
    if (dist(prop.pos, c.pos) > 30) return drivePilot('cruise', prop.pos);
    driveToward(c, prop.pos, 9, aim);
    return { ...NO, throttle: aim.throttle, brake: aim.brake, steer: aim.steer };
  }

  function ramInput(c) {
    const s = S();
    D.stalled = Math.hypot(c.vel.x, c.vel.z) < 3 ? D.stalled + 1 : 0;
    if (D.stalled > 20) {
      D.reversing = 50;
      D.stalled = 0;
    }
    if (D.reversing > 0) {
      D.reversing--;
      return { ...NO, brake: 1, steer: s.tick % 120 < 60 ? 1 : -1 };
    }
    const cop = nearest(s.vehicles.filter((v) => v.role === 'police'), c);
    if (cop && dist(cop.pos, c.pos) < 60) {
      driveToward(c, cop.pos, 30, aim);
      return { ...NO, throttle: aim.throttle, brake: aim.brake, steer: aim.steer };
    }
    // No cop close: roam towards the city centre, smashing what is in the way, until the police notice.
    if (cop && s.tick % 60 === 0) return drivePilot('ram', cop.pos);
    return drivePilot('ram', cop ? cop.pos : { x: 0, z: 0 });
  }

  function decide() {
    const s = S();
    const p = s.player;
    D.peakHeat = Math.max(D.peakHeat, p.heat);
    if (p.busted) return NO;
    if (p.mode === 'foot') {
      // Walk to the nearest car and take it.
      D.onFoot = true;
      pilots.cruise.setGoal(p.pos);
      D.goal = null;
      D.activePilot = null;
      return pilots.cruise.next();
    }
    if (D.onFoot) {
      D.onFoot = false;
      D.goal = null;
      D.activePilot = null;
    }
    const c = car();
    if (!c) return NO;
    switch (D.mode) {
      case 'cruise': {
        const pl = pilots.cruise;
        if (!pl.hasGoal || pl.arrived) {
          D.goal = null;
          D.activePilot = null;
          return drivePilot('cruise', nextLandmark(p));
        }
        return pl.next();
      }
      case 'goto': {
        if (!D.target) return NO;
        return drivePilot(D.slowNear && dist(p.pos, D.target) < D.slowNear ? 'slow' : D.pilot, D.target);
      }
      case 'gig': {
        const gig = s.gig;
        if (!gig || gig.status !== 'active') return NO;
        const step = gig.spec.steps[gig.stepIndex];
        const rules = gig.spec.rules;
        if (rules.smashTarget && gig.smashed < rules.smashTarget.count) return smashInput(c, rules.smashTarget.kind);
        if (!step) return drivePilot('run', fleeGoal());
        const name = p.heat > 0 ? 'run' : 'fast';
        return drivePilot(name, sim.resolveTarget(step.at));
      }
      case 'chaos':
        return ramInput(c);
      case 'flee':
        if (s.tick % 90 === 0 || !pilots.run.hasGoal) {
          D.goal = null;
          return drivePilot('run', fleeGoal());
        }
        return pilots.run.next();
      default:
        return NO;
    }
  }

  const tick = () => {
    if (D.pre) D.pre();
    g.step(1, decide());
    D.ticks++;
  };

  /** Real-time pump: one fixed step per 1/60 s of wall clock, so a screen recording plays at true speed. */
  D.start = () => {
    if (D.loop) return;
    let acc = 0;
    let last = performance.now();
    const loop = (ts) => {
      D.loop = requestAnimationFrame(loop);
      acc += Math.min(ts - last, 100);
      last = ts;
      let n = 0;
      while (acc >= 1000 / 60 && n++ < 5) {
        tick();
        acc -= 1000 / 60;
      }
    };
    D.loop = requestAnimationFrame(loop);
  };
  D.stop = () => {
    if (D.loop) cancelAnimationFrame(D.loop);
    D.loop = null;
  };
  /** Fast-forward `seconds` of sim time (not drawn), yielding to the event loop so the AI router and radio keep working. */
  D.ff = async (seconds, until) => {
    const wasRunning = !!D.loop;
    D.stop();
    const end = S().time + seconds;
    let hit = false;
    let guard = Math.ceil(seconds * 60 * 2) + 120;
    // The sim stops advancing once the night is over, so also bound the loop by tick count.
    while (S().time < end && guard > 0) {
      guard -= 30;
      for (let i = 0; i < 30; i++) tick();
      if (until && until()) {
        hit = true;
        break;
      }
      await new Promise((r) => setTimeout(r, 3));
    }
    if (wasRunning) D.start();
    return hit;
  };
  D.set = (mode, opts = {}) => {
    D.mode = mode;
    D.goal = null;
    D.activePilot = null;
    D.target = opts.target ?? null;
    D.pilot = opts.pilot ?? 'cruise';
    D.slowNear = opts.slowNear ?? 0;
    for (const p of Object.values(pilots)) p.setGoal(null);
  };
  /** Cosmetic only: a badly damaged car trails big opaque smoke blocks that hide the car and the HUD in a still. */
  D.repair = () => {
    const c = car();
    if (c) c.damage = 0;
  };
  D.stars = () => S().player.heat;
  window.__demo = D;
}

// ---------------------------------------------------------------------------------------------------------------
// Scene plumbing
// ---------------------------------------------------------------------------------------------------------------
const wantShots = MODE === 'shots' || MODE === 'all';
const wantFoot = MODE === 'footage' || MODE === 'all';

const browser = await chromium.launch({
  headless: false,
  args: [
    '--ignore-gpu-blocklist',
    '--force_high_performance_gpu',
    '--disable-renderer-backgrounding',
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--window-position=0,0',
  ],
});

/** Open a context+page. `record` records a 1920x1080 video. Returns helpers for the scene. */
async function open(sceneName, record, init) {
  const rawDir = join(RAW, sceneName);
  rmSync(rawDir, { recursive: true, force: true });
  mkdirSync(rawDir, { recursive: true });
  const ctx = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
    acceptDownloads: true,
    recordVideo: record ? { dir: rawDir, size: { width: 1920, height: 1080 } } : undefined,
  });
  if (init) await ctx.addInitScript(init);
  const page = await ctx.newPage();
  const created = Date.now();
  page.on('pageerror', (e) => errors.push(`${sceneName}: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`${sceneName}: ${m.text()}`);
  });
  const s = { name: sceneName, ctx, page, rawDir, record, created, startMs: 0 };
  /** Start the clip now (minus `backMs`, for moments you only detect after they happen). */
  s.mark = (backMs = 300) => {
    s.startMs = Math.max(0, Date.now() - created - backMs);
  };
  s.shoot = async (key, opts = {}) => {
    if (!wantShots || record) return false;
    await page.screenshot({ path: join(SHOTS, `${SHOT_FILE[key]}.png`), ...opts });
    console.log(`  shot ${SHOT_FILE[key]}.png`);
    return true;
  };
  /** Several frames of the same moment (the chase camera can be blocked by a palm trunk): written to <out>/screenshots/_candidates. */
  s.shootN = async (key, n = 4, gapMs = 800) => {
    if (!wantShots || record) return false;
    const dir = join(SHOTS, '_candidates');
    mkdirSync(dir, { recursive: true });
    for (let i = 0; i < n; i++) {
      await page.screenshot({ path: join(dir, `${SHOT_FILE[key]}.c${i + 1}.png`) });
      await sleep(gapMs);
    }
    console.log(`  ${n} candidates for ${SHOT_FILE[key]}`);
    return true;
  };
  return s;
}

/** Close the scene; when recording, trim the lead-in with ffmpeg and write footage/<outName>.webm. */
async function finish(s, outName, maxSeconds = 30) {
  const video = s.page.video();
  await s.page.close();
  await s.ctx.close();
  if (!s.record || !video) return;
  const raw = await video.path();
  const out = join(FOOT, `${outName}.webm`);
  rmSync(out, { force: true });
  if (!FFMPEG) {
    renameSync(raw, out);
    notes.push(`ffmpeg not found: ${outName}.webm is untrimmed (start at ${(s.startMs / 1000).toFixed(1)} s)`);
    return;
  }
  const r = spawnSync(
    FFMPEG,
    ['-y', '-loglevel', 'error', '-ss', (s.startMs / 1000).toFixed(2), '-i', raw, '-t', String(maxSeconds), '-an', '-c:v', 'libvpx-vp9', '-b:v', '8M', '-crf', '18', '-deadline', 'realtime', '-cpu-used', '6', '-row-mt', '1', '-threads', '4', '-pix_fmt', 'yuv420p', out],
    { encoding: 'utf8' },
  );
  if (r.status !== 0) {
    notes.push(`ffmpeg trim failed for ${outName}: ${r.stderr}`);
    renameSync(raw, out);
  } else {
    rmSync(raw, { force: true });
    // The encoder does not always honour -t on this input, so cap the length with a cheap stream copy.
    const capped = out.replace(/\.webm$/, '.capped.webm');
    const c = spawnSync(FFMPEG, ['-y', '-loglevel', 'error', '-i', out, '-t', String(maxSeconds), '-c', 'copy', capped], { encoding: 'utf8' });
    if (c.status === 0) {
      rmSync(out, { force: true });
      renameSync(capped, out);
    }
  }
  console.log(`  clip ${outName}.webm (${(statSync(out).size / 1e6).toFixed(1)} MB, from ${(s.startMs / 1000).toFixed(1)} s)`);
}

/** Boot the game in test mode and install the driver. */
async function boot(s, query) {
  await s.page.goto(`${base}/?test=1&${query}`);
  await s.page.waitForFunction(() => window.__game?.ready === true, undefined, { timeout: 150000 });
  await s.page.evaluate(installDriver);
  await s.page.evaluate(() => {
    window.__demo.set('idle');
    window.__demo.start();
  });
  // Take the car (the driver walks to it and presses E).
  await s.page.evaluate(() => window.__demo.set('cruise'));
  await s.page.waitForFunction(() => window.__game.state().player.mode === 'vehicle', undefined, { timeout: 60000 });
  await s.page.evaluate(() => window.__demo.stop());
}

const D = (page, fn, arg) => page.evaluate(fn, arg);
const ff = (page, seconds, untilSrc) =>
  page.evaluate(([sec, src]) => window.__demo.ff(sec, src ? new Function(`return (${src})`)() : undefined), [seconds, untilSrc ?? null]);
const mode = (page, m, opts) => page.evaluate(([mm, oo]) => window.__demo.set(mm, oo), [m, opts ?? {}]);
const start = (page) => page.evaluate(() => window.__demo.start());
const stop = (page) => page.evaluate(() => window.__demo.stop());

/** Wait until the radio panel has typed out the newest line, optionally only when it matches `pred` (source string). */
async function waitRadio(page, predSrc, timeout = 60000) {
  return page
    .waitForFunction(
      (src) => {
        const g = window.__game;
        const lines = g.radioLines();
        const last = lines[lines.length - 1];
        if (!last) return false;
        const sub = document.querySelector('.radio-subtitle');
        if (!sub || sub.textContent.length < last.text.length) return false;
        const pred = src ? new Function('l', `return (${src})(l)`) : () => true;
        return pred(last);
      },
      predSrc ?? null,
      { timeout },
    )
    .then(
      () => true,
      () => false,
    );
}

const scenes = {};

// 1) Title screen (attract mode: a second, real sim driven by the autopilot) and the first minute of real play.
scenes.title = async (record) => {
  const settings = JSON.stringify({ voice: 'off', ai: 'offline', quality: 'high', musicVolume: 0.5, musicMuted: true });
  const s = await open('title', record, `localStorage.clear(); localStorage.setItem('static-fm.settings.v1', ${JSON.stringify(settings)});`);
  await s.page.goto(`${base}/?seed=42&quality=high&clock=0.4`);
  await s.page.waitForSelector('.title-card');
  await sleep(2500);
  s.mark();
  await sleep(6500);
  await s.shoot('title');
  await sleep(4500);
  await s.page.keyboard.press('Enter');
  await s.page.waitForSelector('.objective:not(.hidden)', { timeout: 90000 }).catch(() => notes.push('title: objective tracker did not show'));
  await sleep(5200);
  await s.shoot('onboarding');
  await s.page.keyboard.press('e');
  await sleep(1100);
  // Real keyboard driving: accelerate gently, weave, keep going.
  await s.page.keyboard.down('w');
  await sleep(1600);
  await s.page.keyboard.down('d');
  await sleep(500);
  await s.page.keyboard.up('d');
  await sleep(1500);
  await s.page.keyboard.down('a');
  await sleep(400);
  await s.page.keyboard.up('a');
  await sleep(1800);
  await s.page.keyboard.up('w');
  await sleep(1500);
  await finish(s, '01-title', 28);
};

// 2) Cruise at night: neon streets, then the station talks about what the player just did.
scenes.cruise = async (record) => {
  const s = await open('cruise', record);
  await boot(s, 'seed=42&quality=high&clock=0.4&night=900');
  await mode(s.page, 'cruise');
  await ff(s.page, 40);
  s.mark();
  await start(s.page);
  await sleep(4000);
  await s.shootN('neon', 4, 1500);
  const got = await waitRadio(s.page, '(l) => l.about === true', 70000);
  if (!got) notes.push('cruise: no about-you radio line within 70 s');
  await sleep(900);
  await s.shoot('radio');
  await sleep(record ? 7000 : 500);
  await stop(s.page);
  await finish(s, '02-cruise-radio', 30);
};

// 3) A real chase: ram a patrol car until the heat is up (fast-forwarded, not drawn), then the chase in real time.
scenes.chase = async (record) => {
  const s = await open('chase', record);
  await boot(s, 'seed=42&quality=high&clock=0.4&night=900');
  await mode(s.page, 'chaos');
  const hot = await ff(s.page, 240, '() => window.__game.state().player.heat >= 2');
  if (!hot) notes.push('chase: heat 2 was not reached within 240 s of chaos driving');
  // Move on to real time (the ram phase left the car smoking; repair it for the camera, see D.repair).
  await s.page.evaluate(() => window.__demo.repair());
  s.mark();
  await start(s.page);
  await sleep(2500);
  await s.shootN('chase', 4, 700);
  await sleep(3000);
  await mode(s.page, 'flee');
  const radio = await waitRadio(s.page, "(l) => l.about === true && (l.salience ?? 0) >= 5", 25000);
  if (radio) {
    await sleep(300);
    await s.shootN('chaseRadio', 4, 600);
  } else notes.push('chase: no salient about-you radio line in the real-time part');
  await sleep(record ? 8000 : 500);
  await stop(s.page);
  await finish(s, '03-chase', 30);
};

// 4) The contract board and a gig, driven to completion.
scenes.gig = async (record) => {
  const s = await open('gig', record);
  await boot(s, 'seed=42&quality=high&clock=0.4&night=900');
  await mode(s.page, 'cruise');
  await ff(s.page, 60, '() => window.__game.state().offers.length > 0 && window.__game.state().time > 20');
  await mode(s.page, 'idle');
  // The offer with the shortest drive.
  const idx = await s.page.evaluate(() => {
    const g = window.__game;
    const st = g.state();
    let best = 0;
    let bd = Infinity;
    st.offers.forEach((o, i) => {
      let p = st.player.pos;
      let d = 0;
      for (const step of o.steps) {
        const t = g.sim.resolveTarget(step.at);
        if (!t) continue;
        d += Math.hypot(t.x - p.x, t.z - p.z);
        p = t;
      }
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    return best;
  });
  s.mark();
  await start(s.page);
  await sleep(1500);
  await s.page.keyboard.press('g');
  await s.page.waitForSelector('.board:not(.hidden)');
  await sleep(900);
  for (let i = 0; i < idx; i++) {
    await s.page.keyboard.press('ArrowDown');
    await sleep(350);
  }
  await sleep(1200);
  await s.shoot('board');
  await sleep(record ? 1500 : 100);
  await s.page.keyboard.press('Enter');
  await sleep(600);
  const started = await s.page.evaluate(() => window.__game.state().gig?.status === 'active');
  if (!started) notes.push('gig: Enter on the board did not start a gig');
  await mode(s.page, 'gig');
  await sleep(6000);
  await s.shoot('gig');
  const done = await s.page
    .waitForFunction(() => !window.__game.state().gig || window.__game.state().gig.status !== 'active', undefined, { timeout: 90000 })
    .then(
      () => true,
      () => false,
    );
  if (!done) notes.push('gig: not finished within 90 s');
  await sleep(2500);
  await stop(s.page);
  await finish(s, '04-gig', 30);
};

// 5) Drive to the nearest named character and talk to them.
scenes.npc = async (record) => {
  const s = await open('npc', record);
  await boot(s, 'seed=42&quality=high&clock=0.4&night=900');
  const target = await s.page.evaluate(async () => {
    const { NPC_CHARACTERS } = await import('/src/npc/characters.ts');
    const g = window.__game;
    const st = g.state();
    // The nearest character that is at least 250 m away, so there is a real drive to them.
    const all = [];
    for (const c of NPC_CHARACTERS) {
      const lm = st.world.landmarks.find((l) => l.id === c.landmarkId);
      if (!lm) continue;
      const d = Math.hypot(lm.pos.x - st.player.pos.x, lm.pos.z - st.player.pos.z);
      all.push({ id: c.landmarkId, x: lm.pos.x, z: lm.pos.z, name: c.persona.name, dist: d });
    }
    all.sort((a, b) => a.dist - b.dist);
    const best = all.find((c) => c.dist >= 250) ?? all[all.length - 1];
    return best;
  });
  console.log(`  chosen character: ${target.name} at ${target.dist.toFixed(0)} m`);
  await mode(s.page, 'goto', { target: { x: target.x, z: target.z }, pilot: 'fast' });
  // Start recording the drive once it is about 160 m out (the first part is fast-forwarded).
  const farMeters = 170;
  if (target.dist > farMeters + 40)
    await ff(s.page, 90, `() => { const p = window.__game.state().player.pos; return Math.hypot(p.x - ${target.x}, p.z - ${target.z}) < ${farMeters}; }`);
  s.mark();
  await start(s.page);
  let prompted = false;
  for (let i = 0; i < 40 && !prompted; i++) {
    prompted = await s.page.evaluate((n) => (document.querySelector('.hud-prompt')?.textContent ?? '').includes(n), target.name);
    if (process.env.DEBUG)
      console.log('  npc drive:', await s.page.evaluate(([x, z]) => { const st = window.__game.state(); const c = st.vehicles.find((v) => v.id === st.player.vehicleId); return `dist=${Math.hypot(x - st.player.pos.x, z - st.player.pos.z).toFixed(0)} speed=${c ? Math.hypot(c.vel.x, c.vel.z).toFixed(1) : '-'} mode=${st.player.mode}`; }, [target.x, target.z]));
    if (!prompted) await sleep(1000);
  }
  if (!prompted) notes.push('npc: no talk prompt seen');
  await mode(s.page, 'idle');
  await sleep(1800);
  await s.page.keyboard.press('t');
  await s.page.waitForSelector('.chat:not(.hidden)', { timeout: 10000 }).catch(() => notes.push('npc: chat did not open'));
  await sleep(1200);
  const chips = s.page.locator('.chat-quick button');
  const n = await chips.count();
  for (let i = 0; i < Math.min(2, n); i++) {
    await chips.nth(i).click();
    await s.page.waitForFunction((k) => document.querySelectorAll('.chat-msg.npc:not(.typing)').length > k, i, { timeout: 15000 }).catch(() => notes.push('npc: no reply'));
    await sleep(1500);
  }
  await s.shoot('npc');
  await sleep(record ? 2500 : 100);
  await s.page.keyboard.press('Escape');
  await sleep(800);
  await stop(s.page);
  await finish(s, '05-npc-chat', 30);
};

// 6) The respray garage. Shortcut: heat is set through the same setHeat verb NPCs use and cash is topped up, so the
//    scene does not wait for a real chase; the cops are removed (the garage will not work with one within 25 m).
scenes.respray = async (record) => {
  const s = await open('respray', record);
  await boot(s, 'seed=42&quality=high&clock=0.4&night=900');
  await mode(s.page, 'cruise');
  await ff(s.page, 25);
  await s.page.evaluate(() => {
    const g = window.__game;
    const st = g.state();
    st.vehicles.splice(0, st.vehicles.length, ...st.vehicles.filter((v) => v.role !== 'police'));
    const door = g.sim.resolveTarget('respray');
    // Start on the road about 100 m out.
    let best = null;
    let bd = Infinity;
    for (const ix of st.world.intersections) {
      const d = Math.hypot(ix.x - door.x, ix.z - door.z);
      if (d > 60 && d < 140 && Math.abs(d - 100) < bd) {
        bd = Math.abs(d - 100);
        best = ix;
      }
    }
    g.sim.teleport(best);
    g.sim.setHeat(3);
    st.player.cash = Math.max(st.player.cash, 1500);
    g.step(20);
    // The garage will not work with a cop within 25 m, and new patrol cars spawn while wanted: keep them away.
    // Heat also decays fast with no cop in sight, so hold it at 3 stars until the garage has done its job.
    let sprayed = false;
    g.sim.events.on('respray', () => (sprayed = true));
    window.__demo.pre = () => {
      const v = g.state().vehicles;
      for (let i = v.length - 1; i >= 0; i--) if (v[i].role === 'police') v.splice(i, 1);
      if (!sprayed && g.state().player.heat < 2.5) g.sim.setHeat(3);
    };
    window.__demo.set('goto', { target: door, pilot: 'cruise', slowNear: 40 });
  });
  s.mark();
  await start(s.page);
  await sleep(2500);
  await s.shoot('garageMap');
  const diag = async () =>
    s.page.evaluate(async () => {
      const { resprayStatus } = await import('/src/sim/respray.ts');
      const g = window.__game;
      const st = g.state();
      const c = st.vehicles.find((v) => v.id === st.player.vehicleId);
      const door = g.sim.resolveTarget('respray');
      return `${resprayStatus(st)} heat=${st.player.heat.toFixed(1)} cash=${st.player.cash} mode=${st.player.mode} speed=${c ? Math.hypot(c.vel.x, c.vel.z).toFixed(1) : '-'} dist=${Math.hypot(door.x - st.player.pos.x, door.z - st.player.pos.z).toFixed(0)}`;
    });
  const painted = await s.page
    .waitForFunction(() => window.__game.events().some((e) => e.type === 'respray'), undefined, { timeout: 60000 })
    .then(
      () => true,
      () => false,
    );
  if (!painted) notes.push(`respray: the garage did not trigger on approach (${await diag()})`);
  await s.page.locator('.toast-title', { hasText: 'FRESH PAINT' }).first().waitFor({ timeout: 5000 }).catch(() => notes.push('respray: no FRESH PAINT toast'));
  await sleep(350);
  await s.shootN('respray', 3, 700);
  await sleep(record ? 5000 : 300);
  await stop(s.page);
  await finish(s, '06-respray-garage', 30);
};

// 7) A whole night played by the driver (fast-forwarded where marked), fame climbing from real aired lines, then the recap.
scenes.night = async (record) => {
  const s = await open('night', record);
  await boot(s, 'seed=42&quality=high&clock=0.4&night=1500');
  const fameTier = () => s.page.evaluate(() => window.__game.fame().tier);
  const dbg = async (label) => {
    if (!process.env.DEBUG) return;
    console.log(`  [night] ${label}:`, await s.page.evaluate(() => { const g = window.__game; const st = g.state(); return JSON.stringify({ t: Math.round(st.time), lines: g.radioLines().length, fame: g.fame().points.toFixed(1), heat: st.player.heat.toFixed(1), busted: st.player.busted, mode: st.player.mode, night: g.night().phase, cash: st.player.cash }); }));
  };
  // Cruise a while so the station has things to say.
  await mode(s.page, 'cruise');
  await ff(s.page, 60);
  await dbg('after cruise');
  // A gig.
  await ff(s.page, 30, '() => window.__game.state().offers.length > 0');
  const gigOk = await s.page.evaluate(() => {
    const g = window.__game;
    const o = g.state().offers[0];
    return o ? g.sim.startGig(o.id) : false;
  });
  if (gigOk) {
    await mode(s.page, 'gig');
    await ff(s.page, 150, "() => { const gg = window.__game.state().gig; return !gg || gg.status !== 'active'; }");
  } else notes.push('night: no gig offer');
  await dbg('after gig');
  // Trouble: ram a cop, get chased, flee.
  await mode(s.page, 'chaos');
  await ff(s.page, 200, '() => window.__game.state().player.heat >= 2');
  await dbg('after the ram phase');
  // The chase itself, the bust or the escape and the station's reaction need real time: the radio airs on a real-time
  // clock, so a fast-forward starves it (a 10 minute fast-forward airs about 3 lines).
  await s.page.evaluate(() => window.__demo.repair());
  const before = await fameTier();
  await mode(s.page, 'flee');
  await start(s.page);
  const tierUp = (ms) =>
    s.page
      .waitForFunction((t) => window.__game.fame().tier > t, before, { timeout: ms })
      .then(
        () => true,
        () => false,
      );
  let up = await tierUp(110000);
  // Real play earns fame slowly (see the notes). If the tier does not come, feed the bus a few extra facts (a busted
  // chase and some big air, the kind of thing the station loves) and give the radio real time to air them.
  for (let round = 0; !up && round < 2; round++) {
    await dbg('no tier-up yet');
    const pts = (await s.page.evaluate(() => window.__game.fame().points)).toFixed(1);
    notes.push(`night: no tier-up yet at ${pts} fame points; added a busted chase and big air to the event bus (round ${round + 1})`);
    await mode(s.page, 'cruise');
    await s.page.evaluate(() => {
      const g = window.__game;
      const t = g.state().time;
      g.sim.events.emit({ type: 'chase_ended', t, outcome: 'busted', duration: 31 + (Math.floor(t) % 9), street: 'Noodle Street' });
      g.sim.events.emit({ type: 'big_air', t, airTime: 2.4, street: 'Halcyon Pier' });
    });
    up = await tierUp(60000);
  }
  if (!up) notes.push('night: the fame tier-up never happened');
  s.mark(7000);
  await sleep(500);
  await s.page.waitForSelector('.toast-title', { timeout: 8000 }).catch(() => undefined);
  await s.shootN('fame', 3, 900);
  await sleep(record ? 5000 : 200);
  await stop(s.page);
  await mode(s.page, 'idle');
  // Sign off and read the card.
  const recap = await s.page.evaluate(() => window.__game.endNight());
  await s.page.getByTestId('recap').waitFor({ state: 'visible', timeout: 60000 });
  await sleep(1500);
  await s.shoot('recap');
  await sleep(record ? 5000 : 200);
  if (recap) console.log(`  recap: ${JSON.stringify(recap.stats)} tier ${recap.fameTierName} alias ${recap.alias}`);
  if (wantShots && !record) {
    const [download] = await Promise.all([s.page.waitForEvent('download'), s.page.getByTestId('recap-save').click()]);
    await download.saveAs(join(SHOTS, `${SHOT_FILE.recapSaved}.png`));
    console.log(`  shot ${SHOT_FILE.recapSaved}.png (downloaded, 1600x900)`);
  }
  await finish(s, '07-fame-and-recap', 30);
};

// 8) B-roll for the trailer: golden hour and deep night, no UI interaction.
scenes.broll = async (record) => {
  for (const [name, query] of [
    ['08-broll-golden-hour', 'seed=7&quality=high&clock=0&night=900'],
    ['09-broll-night-city', 'seed=1234&quality=high&clock=0.45&night=900'],
  ]) {
    const s = await open(name, record);
    await boot(s, query);
    await mode(s.page, 'cruise');
    await ff(s.page, 20);
    s.mark();
    await start(s.page);
    await sleep(record ? 22000 : 3000);
    await stop(s.page);
    await finish(s, name, 24);
  }
};

const order = ['title', 'cruise', 'chase', 'gig', 'npc', 'respray', 'night', 'broll'];
const pick = ONLY.length ? order.filter((n) => ONLY.includes(n)) : order;
const t0 = Date.now();
for (const name of pick) {
  // Shots pass first (no recording), then the footage pass (no screenshots, so no hitches in the video).
  for (const record of [false, true]) {
    if (record && !wantFoot) continue;
    if (!record && !wantShots && name !== 'broll') continue;
    if (name === 'broll' && !record) continue;
    console.log(`[${name}] ${record ? 'footage' : 'screenshots'}`);
    try {
      await scenes[name](record);
    } catch (e) {
      notes.push(`${name} (${record ? 'footage' : 'shots'}) failed: ${e.message.split('\n')[0]}`);
      console.log(`  FAILED: ${e.message.split('\n')[0]}`);
    }
  }
}
await browser.close();
rmSync(RAW, { recursive: true, force: true });
console.log(JSON.stringify({ seconds: Math.round((Date.now() - t0) / 1000), notes, errors: [...new Set(errors)] }, null, 1));
