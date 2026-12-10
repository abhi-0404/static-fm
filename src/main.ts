import { hideFatal, showFatal } from './app/fatal';
import { Game } from './app/game';
import { parseParams } from './app/params';
import { loadSettings } from './ui/settings';
import { TitleScreen } from './ui/titleScreen';
import './style.css';

/** Boot: create the sim, the renderer and the title screen; start the game when the player presses Enter. */
async function boot(): Promise<void> {
  const params = parseParams();
  const canvas = document.getElementById('game') as HTMLCanvasElement | null;
  const uiRoot = document.getElementById('ui');
  if (!canvas || !uiRoot) throw new Error('index.html is missing #game or #ui');

  window.addEventListener('unhandledrejection', (e) => console.error('[unhandled rejection]', e.reason));

  const settings = loadSettings();
  if (params.test) settings.voice = 'off';

  let sim;
  let routeFn;
  if (params.fake) {
    const { createFakeSim } = await import('./dev/fakeSim');
    sim = createFakeSim(params.seed);
    routeFn = (_w: unknown, from: { x: number; z: number }, to: { x: number; z: number }) => [from, { x: from.x, z: to.z }, to];
  } else {
    const [{ createSim }, nav] = await Promise.all([import('./sim/sim'), import('./sim/nav')]);
    sim = createSim(params.seed);
    routeFn = nav.findRoute;
  }

  let game: Game;
  try {
    game = new Game({ canvas, uiRoot, params, sim, routeFn, settings });
  } catch (err) {
    console.error(err);
    showFatal('Cannot start graphics', 'This browser could not create a WebGL context. Try a recent Chrome, Edge or Firefox with hardware acceleration turned on.');
    return;
  }
  hideFatal();

  if (params.test) {
    await game.startPlaying(settings);
    return;
  }

  const title = new TitleScreen(settings, (s) => game.applySettings(s, false));
  uiRoot.append(title.element);
  const chosen = await title.waitForStart();
  title.setStatus('Tuning the radio...');
  await game.startPlaying(chosen);
  title.hide();
}

boot().catch((err) => {
  console.error('[boot] failed', err);
  showFatal('STATIC FM could not start', err instanceof Error ? err.message : String(err));
});
