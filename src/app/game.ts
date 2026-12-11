import { AudioEngine } from '../audio/audioEngine';
import { GameRenderer } from '../render/gameRenderer';
import { NO_INPUT, SIM_DT, type InputState, type SimApi } from '../sim/types';
import { InputController } from '../ui/input';
import type { RouteFn } from '../ui/minimap';
import { saveSettings, type Settings } from '../ui/settings';
import { UiManager } from '../ui/uiManager';
import type { AttractMode } from './attract';
import { hideFatal, showFatal } from './fatal';
import { GameLoop } from './loop';
import type { Params } from './params';
import { createServices, type Services } from './services';
import { installTestHooks } from './testHooks';

/** Everything the game needs from the boot code. */
export interface GameInit {
  canvas: HTMLCanvasElement;
  uiRoot: HTMLElement;
  params: Params;
  sim: SimApi;
  routeFn: RouteFn;
  settings: Settings;
  /** Title-screen demo drive (a second sim driven by the autopilot). Absent in ?test=1 and ?fake=1: the title then orbits the city. */
  attract?: AttractMode;
}

/**
 * Wires the sim, renderer, input, audio, services and UI together and owns the fixed-step loop.
 * Phases: 'title' (the attract-mode car is followed by the chase camera, or an orbit camera when there is no demo) then 'play'.
 */
export class Game {
  readonly renderer: GameRenderer;
  private readonly audio = new AudioEngine();
  private readonly input: InputController;
  private readonly loop: GameLoop;
  private services: Services | null = null;
  private ui: UiManager | null = null;
  private settings: Settings;
  private phase: 'title' | 'play' = 'title';
  private lastInput: Readonly<InputState> = NO_INPUT;
  private consecutiveErrors = 0;
  private radioPaused = false;

  constructor(private readonly init: GameInit) {
    const { canvas, sim, params } = init;
    this.settings = init.settings;
    this.renderer = new GameRenderer(canvas, sim.state.world, {
      quality: params.quality ?? init.settings.quality,
      autoQuality: !params.test,
      onContextChange: (lost) => {
        if (lost) showFatal('Graphics paused', 'The browser reclaimed the graphics context. Waiting for it to come back...', false);
        else hideFatal();
      },
    });
    if (params.clock !== null) this.renderer.setClock(params.clock);
    // With a demo drive the chase camera follows its car; otherwise orbit the static city.
    this.renderer.setAttract(!init.attract);
    this.audio.setVolume(init.settings.musicVolume);
    this.audio.setMuted(init.settings.musicMuted);

    this.input = new InputController(() => this.renderer.cameraYaw);
    this.input.enabled = false;
    this.input.attachLook(canvas, (dx) => this.renderer.rig.nudgeYaw(dx));
    this.input.onAction((a) => {
      if (a === 'debug' && !this.ui) return;
      this.ui?.handleAction(a);
    });
    sim.events.onAny((e) => {
      this.renderer.handleEvent(e);
      this.audio.handleEvent(e);
    });

    const resize = (): void => this.renderer.resize(canvas.clientWidth, canvas.clientHeight);
    new ResizeObserver(resize).observe(canvas);
    resize();

    this.loop = new GameLoop({
      step: () => this.step(),
      frame: (alpha, dt) => this.frame(alpha, dt),
      simPaused: () => params.test || (this.phase === 'play' ? (this.ui?.modal ?? 'none') !== 'none' : !this.init.attract),
    });
    this.loop.start();
  }

  /** Leave the title screen: build services and UI, start audio (this runs inside the user's key press or click). */
  async startPlaying(settings: Settings): Promise<void> {
    const { sim, params, uiRoot } = this.init;
    this.applySettings(settings, true);
    if (!params.test) this.audio.start();
    const ctx = this.audio.context;

    this.services = await createServices(sim, params, params.test ? 'off' : settings.voice, settings.ai, ctx);
    const services = this.services;
    this.ui = new UiManager({
      root: uiRoot,
      sim,
      world: sim.state.world,
      routeFn: this.init.routeFn,
      projector: this.renderer,
      radio: services.radio,
      npcs: services.npcs,
      gigs: services.gigs,
      getSettings: () => this.settings,
      onSettingsChange: (s) => this.applySettings(s, false),
      onRestart: () => {
        const q = new URLSearchParams(window.location.search);
        q.set('seed', String(Math.floor(Math.random() * 1_000_000)));
        window.location.search = q.toString();
      },
      onToggleMute: () => this.toggleMute(),
      onboarding: !params.test,
    });
    this.ui.setPlaying(true);
    this.renderer.setAttract(false);
    this.renderer.capture(sim.state);
    this.phase = 'play';
    this.input.enabled = true;

    if (params.test) {
      installTestHooks({
        sim,
        stepOnce: (input) => this.stepOnce(input),
        radioLines: () => services.airedLines(),
        aiStats: () => services.aiStats(),
        cameraPosition: () => {
          const p = this.renderer.rig.camera.position;
          return { x: p.x, y: p.y, z: p.z };
        },
      });
    }
  }

  /** Apply and persist settings. `initial` skips side effects that were already done at construction. */
  applySettings(next: Settings, initial: boolean): void {
    const prev = this.settings;
    this.settings = next;
    this.persist();
    this.audio.setVolume(next.musicVolume);
    this.audio.setMuted(next.musicMuted);
    if (next.quality !== prev.quality || (initial && !this.init.params.quality)) this.renderer.setQuality(next.quality);
    if (!initial && this.services) {
      if (next.voice !== prev.voice) this.services.setVoiceMode(next.voice, this.audio.context);
      if (next.ai !== prev.ai) this.services.setAiMode(next.ai);
    }
  }

  private toggleMute(): boolean {
    const muted = this.audio.toggleMute();
    this.settings = { ...this.settings, musicMuted: muted };
    this.persist();
    return muted;
  }

  /** Test mode (?test=1) must never write the player's saved settings. */
  private persist(): void {
    if (!this.init.params.test) saveSettings(this.settings);
  }

  private step(): void {
    if (this.phase !== 'play') {
      const demo = this.init.attract;
      if (demo) {
        this.renderer.capture(demo.state);
        demo.step();
      }
      return;
    }
    const input = this.input.sample();
    this.lastInput = input;
    this.renderer.capture(this.init.sim.state);
    this.init.sim.step(input);
  }

  /** One test-driven step: capture, sim, and the per-step services (the live loop updates those per frame). */
  private stepOnce(input: InputState): void {
    this.lastInput = input;
    this.renderer.capture(this.init.sim.state);
    this.init.sim.step(input);
    this.services?.radio.update(SIM_DT);
    this.services?.gigs.update?.(SIM_DT);
  }

  private frame(alpha: number, dt: number): void {
    try {
      this.frameBody(alpha, dt);
      this.consecutiveErrors = 0;
    } catch (err) {
      console.error('[frame] failed', err);
      if (++this.consecutiveErrors === 30) showFatal('Something broke', 'The game hit repeated errors. Reloading usually fixes it.');
    }
  }

  private frameBody(alpha: number, dt: number): void {
    const { sim, params } = this.init;
    this.input.poll(dt);
    const state = this.phase !== 'play' && this.init.attract ? this.init.attract.state : sim.state;
    const ui = this.ui;
    const services = this.services;
    if (this.phase === 'play' && ui && services) {
      // Every modal (pause, contract board, NPC chat) silences the radio so it never talks over the menu or a conversation.
      const paused = ui.modal !== 'none';
      if (paused !== this.radioPaused) {
        this.radioPaused = paused;
        if (typeof services.radio.setPaused === 'function') services.radio.setPaused(paused);
      }
      if (!params.test && ui.modal !== 'pause') {
        services.radio.update(dt);
        services.gigs.update?.(dt);
      }
      this.input.enabled = ui.modal === 'none';
      this.renderer.setTarget(ui.gigTarget);
      ui.update(dt, state, {
        speedFactor: state.player.vehicleId !== null ? this.renderer.speedFactor : 0,
        render: () => this.renderer.stats(),
        musicMood: this.audio.musicMood,
        musicMuted: this.settings.musicMuted,
        ai: services.aiStats(),
        debugExtra: [
          `tick ${state.tick}  t ${state.time.toFixed(1)}s  vehicles ${state.vehicles.length}  peds ${state.peds.length}  props ${state.props.length}`,
          `radio lines ${services.airedLines().length}  heat ${state.player.heat.toFixed(2)}  cash ${state.player.cash}`,
        ],
      });
      this.audio.update(dt, state, { throttle: this.lastInput.throttle, ducking: services.radio.ducking });
    }
    if (params.render) this.renderer.update(state, alpha, dt);
  }
}
