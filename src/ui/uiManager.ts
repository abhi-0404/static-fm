import type { AIStats } from '../ai/types';
import type { RenderStats } from '../render/gameRenderer';
import type { SimApi, SimState, Vec2, WorldMap } from '../sim/types';
import { BookedOverlay } from './bookedOverlay';
import type { GigBoardView, NpcInfoView, NpcView, RadioView, ScreenProjector } from './contracts';
import { ContractBoard } from './contractBoard';
import { DebugOverlay } from './debugOverlay';
import { isTyping } from './dom';
import { Hud } from './hud';
import type { GameAction } from './input';
import { Minimap, type RouteFn } from './minimap';
import { NPC_CHARACTERS } from '../npc/personas';
import { NpcChat } from './npcChat';
import { ObjectiveTracker } from './objectives';
import { PauseMenu } from './pauseMenu';
import { RadioPanel } from './radioPanel';
import type { Settings } from './settings';
import { SpeedLines } from './speedLines';
import { Toasts } from './toasts';

export type Modal = 'none' | 'board' | 'chat' | 'pause';

/** Everything the UI needs from the rest of the game. */
export interface UiDeps {
  root: HTMLElement;
  sim: SimApi;
  world: WorldMap;
  routeFn: RouteFn;
  projector: ScreenProjector;
  radio: RadioView;
  npcs: NpcView;
  gigs: GigBoardView;
  getSettings(): Settings;
  onSettingsChange(s: Settings): void;
  onRestart(): void;
  /** Toggles music mute and returns the new muted state. */
  onToggleMute(): boolean;
  /** Show the first-minute objective tracker (off in ?test=1). */
  onboarding?: boolean;
}

/** Per-frame extras for the UI. */
export interface UiFrame {
  speedFactor: number;
  /** Called only while the F3 overlay is open. */
  render: () => RenderStats;
  ai: AIStats | null;
  debugExtra: string[];
  /** The mood of the music that is playing, for the radio strip. */
  musicMood?: string | null;
  musicMuted?: boolean;
}

const NPC_POLL_S = 0.2;

/**
 * Owns the in-game UI (HUD, minimap, radio, board, chat, pause, toasts, overlays) and the modal state machine.
 * While a modal is open the sim is paused and movement input is disabled.
 */
export class UiManager {
  readonly toasts: Toasts;
  readonly debug = new DebugOverlay();

  private readonly hud = new Hud();
  private readonly minimap: Minimap;
  private readonly radioPanel: RadioPanel;
  private readonly board: ContractBoard;
  private readonly chat: NpcChat;
  private readonly pause: PauseMenu;
  private readonly booked = new BookedOverlay();
  private readonly speedLines = new SpeedLines();
  private readonly objectives: ObjectiveTracker | null;

  private modalState: Modal = 'none';
  private playing = false;
  private target: Vec2 | null = null;
  private targetKey = '';
  private npc: NpcInfoView | null = null;
  private npcTimer = 0;
  private time = 0;

  constructor(private readonly deps: UiDeps) {
    const { sim } = deps;
    this.toasts = new Toasts(() => {
      const p = sim.state.player;
      const v = p.vehicleId !== null ? sim.state.vehicles.find((c) => c.id === p.vehicleId) : undefined;
      return v ? Math.hypot(v.vel.x, v.vel.z) : 0;
    });
    this.toasts.attach(sim.events);
    this.objectives = deps.onboarding ? new ObjectiveTracker(NPC_CHARACTERS.map((c) => c.landmarkId)) : null;
    if (this.objectives) {
      const tracker = this.objectives;
      sim.events.on('gig_started', () => tracker.note({ gigStarted: true }));
      sim.events.on('gig_completed', () => tracker.note({ gigEnded: true }));
      sim.events.on('gig_failed', () => tracker.note({ gigEnded: true }));
    }
    this.minimap = new Minimap(deps.world, deps.routeFn);
    this.radioPanel = new RadioPanel(deps.radio);
    this.board = new ContractBoard({
      onStart: (id) => {
        const ok = sim.startGig(id);
        if (ok) this.closeModal();
        return ok;
      },
      onRequestMore: () => deps.gigs.requestGig(),
      onAbandon: () => sim.abandonGig(),
    });
    this.chat = new NpcChat(deps.npcs, () => this.closeModal());
    this.pause = new PauseMenu(deps.getSettings(), {
      onResume: () => this.closeModal(),
      onRestart: () => deps.onRestart(),
      onSettings: (s) => deps.onSettingsChange(s),
      onToggleMute: () => deps.onToggleMute(),
      onAbandon: () => {
        sim.abandonGig();
        this.closeModal();
      },
    });

    deps.root.append(
      this.speedLines.element,
      this.hud.element,
      this.minimap.element,
      this.radioPanel.element,
      this.toasts.element,
      ...(this.objectives ? [this.objectives.element] : []),
      this.board.element,
      this.chat.element,
      this.pause.element,
      this.booked.element,
      this.debug.element,
    );
    window.addEventListener(
      'keydown',
      (e) => {
        if (this.modalState === 'board' && !isTyping(e.target) && this.board.handleKey(e)) e.preventDefault();
      },
      { capture: true },
    );
  }

  /** The open modal; the main loop pauses the sim whenever this is not 'none'. */
  get modal(): Modal {
    return this.modalState;
  }

  /** World position of the current gig step (for the beacon and minimap), or null. */
  get gigTarget(): Vec2 | null {
    return this.target;
  }

  /** Show the in-game HUD (after the title screen). */
  setPlaying(on: boolean): void {
    this.playing = on;
    this.hud.show(on);
    this.minimap.show(on);
    this.radioPanel.show(on);
  }

  /** Handle a one-shot input action. */
  handleAction(a: GameAction): void {
    if (a === 'debug') {
      this.debug.toggle();
      return;
    }
    if (!this.playing) return;
    switch (a) {
      case 'pause':
        if (this.modalState !== 'none') this.closeModal();
        else this.openPause();
        break;
      case 'board':
        if (this.modalState === 'board') this.closeModal();
        else if (this.modalState === 'none') this.openBoard();
        break;
      case 'talk':
        if (this.modalState === 'none' && this.npc) this.openChat(this.npc);
        break;
      case 'radioSkip':
        if (this.modalState === 'none') this.deps.radio.skip();
        break;
      case 'mute':
        if (this.modalState === 'none') this.deps.onToggleMute();
        break;
      default:
        break;
    }
  }

  closeModal(): void {
    this.board.close();
    this.chat.close();
    this.pause.close();
    this.modalState = 'none';
  }

  update(dt: number, state: SimState, frame: UiFrame): void {
    this.time += dt;
    this.refreshTarget(state);
    this.booked.set(state.player.busted);
    this.debug.update(dt, frame.render, frame.ai, frame.debugExtra);
    if (!this.playing) return;

    this.npcTimer -= dt;
    if (this.npcTimer <= 0) {
      this.npcTimer = NPC_POLL_S;
      this.npc = this.deps.npcs.nearby();
    }
    this.hud.update(state, { projector: this.deps.projector, target: this.target, npc: this.npc }, dt);
    this.objectives?.note({ car: state.player.mode === 'vehicle' });
    this.objectives?.update(this.modalState === 'none' && !state.player.busted);
    this.minimap.setHighlight(this.objectives?.minimapMarker(state.world, state.player.pos) ?? null);
    this.minimap.update(state, this.target, dt);
    this.radioPanel.update(dt, { mood: frame.musicMood ?? null, muted: frame.musicMuted ?? false });
    this.speedLines.update(frame.speedFactor, this.time);
    const active = state.gig?.status === 'active';
    if (this.modalState === 'board') this.board.refresh(state.offers, active ? (state.gig?.spec.title ?? '') : null);
    else if (this.modalState === 'pause') this.pause.setGigActive(active);
  }

  private refreshTarget(state: SimState): void {
    const g = state.gig;
    const key = g && g.status === 'active' ? `${g.spec.id}:${g.stepIndex}` : '';
    if (key === this.targetKey) return;
    this.targetKey = key;
    const step = g && g.status === 'active' ? g.spec.steps[g.stepIndex] : undefined;
    this.target = step ? this.deps.sim.resolveTarget(step.at) : null;
  }

  private openBoard(): void {
    this.modalState = 'board';
    const gig = this.deps.sim.state.gig;
    this.board.open(this.deps.sim.state.offers, gig?.status === 'active' ? gig.spec.title : null);
  }

  private openChat(npc: NpcInfoView): void {
    this.modalState = 'chat';
    this.objectives?.note({ talked: true });
    this.chat.open(npc);
  }

  private openPause(): void {
    this.modalState = 'pause';
    this.pause.open(this.deps.getSettings(), this.deps.sim.state.gig?.status === 'active');
  }
}
