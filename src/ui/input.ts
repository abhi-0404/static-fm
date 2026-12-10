import { NO_INPUT, SIM_DT, type InputState } from '../sim/types';
import { isTyping } from './dom';

/** One-shot commands that are not part of the per-step InputState. */
export type GameAction = 'radioSkip' | 'talk' | 'board' | 'mute' | 'debug' | 'pause' | 'confirm';

const KEY_ACTIONS: Record<string, GameAction> = {
  KeyR: 'radioSkip',
  KeyT: 'talk',
  KeyG: 'board',
  KeyM: 'mute',
  F3: 'debug',
  Escape: 'pause',
  Enter: 'confirm',
};

const GAME_KEYS = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'ShiftLeft', 'ShiftRight', 'KeyE', 'KeyF',
  'KeyR', 'KeyT', 'KeyG', 'KeyM', 'F3', 'Escape',
]);

const STEER_RATE = 5.5;
const STEER_RETURN = 9;
const DEADZONE = 0.15;
const PAD_BUTTON_ACTIONS: [number, GameAction][] = [
  [4, 'radioSkip'],
  [5, 'board'],
  [2, 'talk'],
  [8, 'mute'],
  [9, 'pause'],
];

function dz(v: number): number {
  return Math.abs(v) < DEADZONE ? 0 : v;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/**
 * Keyboard and gamepad input. `sample()` returns the InputState for one fixed sim step (on-foot movement is
 * converted from camera-relative to world axes). One-shot commands are delivered through `onAction`.
 * Typing in any text field never drives the car: events from inputs are ignored and keys are released on blur.
 */
export class InputController {
  /** When false (title, menus, chat) movement input is neutral; actions still fire. */
  enabled = true;

  private readonly keys = new Set<string>();
  private interactPending = false;
  private steer = 0;
  private readonly actionListeners = new Set<(a: GameAction) => void>();
  private lookListener: ((dx: number) => void) | null = null;
  private readonly padEdge = new Map<number, boolean>();
  private padInteract = false;
  private dragging = false;
  private readonly cleanup: (() => void)[] = [];

  /**
   * @param getCameraYaw camera heading (sim convention) used to make on-foot movement camera-relative.
   */
  constructor(private readonly getCameraYaw: () => number) {
    const listen = <K extends keyof WindowEventMap>(type: K, fn: (e: WindowEventMap[K]) => void, opts?: AddEventListenerOptions) => {
      window.addEventListener(type, fn, opts);
      this.cleanup.push(() => window.removeEventListener(type, fn, opts));
    };
    listen('keydown', (e) => this.onKeyDown(e), { capture: true });
    listen('keyup', (e) => this.keys.delete(e.code), { capture: true });
    listen('blur', () => this.releaseAll());
    document.addEventListener('visibilitychange', () => this.releaseAll());
  }

  /** Subscribe to one-shot actions. Returns an unsubscribe function. */
  onAction(cb: (a: GameAction) => void): () => void {
    this.actionListeners.add(cb);
    return () => this.actionListeners.delete(cb);
  }

  /** Mouse-drag on the canvas orbits the camera while on foot. */
  attachLook(canvas: HTMLElement, cb: (dxRadians: number) => void): void {
    this.lookListener = cb;
    const down = (e: PointerEvent) => {
      this.dragging = true;
      canvas.setPointerCapture(e.pointerId);
    };
    const up = () => (this.dragging = false);
    const move = (e: PointerEvent) => {
      if (this.dragging) this.lookListener?.(e.movementX * 0.006);
    };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointermove', move);
    this.cleanup.push(() => {
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointermove', move);
    });
  }

  /** Poll the gamepad once per rendered frame for edge-triggered buttons and camera orbit. */
  poll(dt: number): void {
    const pad = this.pad();
    if (!pad) return;
    for (const [button, action] of PAD_BUTTON_ACTIONS) {
      const down = pad.buttons[button]?.pressed ?? false;
      if (down && !this.padEdge.get(button)) this.emit(action);
      this.padEdge.set(button, down);
    }
    const a = pad.buttons[0]?.pressed ?? false;
    if (a && !this.padEdge.get(100)) this.emit('confirm');
    this.padEdge.set(100, a);
    const y = pad.buttons[3]?.pressed ?? false;
    if (y && !this.padInteract && this.enabled) this.interactPending = true;
    this.padInteract = y;
    const rx = dz(pad.axes[2] ?? 0);
    if (rx !== 0) this.lookListener?.(rx * 2.2 * dt);
  }

  /** Input for one fixed sim step. The interact edge is consumed. */
  sample(): InputState {
    if (!this.enabled) {
      this.interactPending = false;
      this.steer = 0;
      return NO_INPUT;
    }
    const k = this.keys;
    const pad = this.pad();
    const up = k.has('KeyW') || k.has('ArrowUp');
    const down = k.has('KeyS') || k.has('ArrowDown');
    const left = k.has('KeyA') || k.has('ArrowLeft');
    const right = k.has('KeyD') || k.has('ArrowRight');
    const padX = pad ? dz(pad.axes[0] ?? 0) : 0;
    const padY = pad ? dz(pad.axes[1] ?? 0) : 0;
    const rt = pad ? (pad.buttons[7]?.value ?? 0) : 0;
    const lt = pad ? (pad.buttons[6]?.value ?? 0) : 0;

    const sideAxis = clamp((right ? 1 : 0) - (left ? 1 : 0) + padX, -1, 1);
    const fwdAxis = clamp((up ? 1 : 0) - (down ? 1 : 0) - padY, -1, 1);

    const target = sideAxis;
    const rate = target === 0 || Math.sign(target) !== Math.sign(this.steer) ? STEER_RETURN : STEER_RATE;
    const delta = target - this.steer;
    this.steer += clamp(delta, -rate * SIM_DT, rate * SIM_DT);

    const yaw = this.getCameraYaw();
    const fx = Math.cos(yaw);
    const fz = Math.sin(yaw);
    let mx = fx * fwdAxis + -fz * sideAxis;
    let mz = fz * fwdAxis + fx * sideAxis;
    const len = Math.hypot(mx, mz);
    if (len > 1) {
      mx /= len;
      mz /= len;
    }

    const padA = pad?.buttons[0]?.pressed ?? false;
    const input: InputState = {
      throttle: clamp((up ? 1 : 0) + rt + (padY < -0.3 ? -padY : 0), 0, 1),
      brake: clamp((down ? 1 : 0) + lt + (padY > 0.3 ? padY : 0), 0, 1),
      steer: this.steer,
      handbrake: k.has('Space') || padA,
      interact: this.interactPending,
      moveX: mx,
      moveZ: mz,
      sprint: k.has('ShiftLeft') || k.has('ShiftRight') || padA,
    };
    this.interactPending = false;
    return input;
  }

  dispose(): void {
    for (const c of this.cleanup) c();
    this.cleanup.length = 0;
  }

  private onKeyDown(e: KeyboardEvent): void {
    if (isTyping(e.target)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (GAME_KEYS.has(e.code)) e.preventDefault();
    if (e.repeat) return;
    this.keys.add(e.code);
    if ((e.code === 'KeyE' || e.code === 'KeyF') && this.enabled) this.interactPending = true;
    const action = KEY_ACTIONS[e.code];
    if (action) this.emit(action);
  }

  private emit(a: GameAction): void {
    for (const l of this.actionListeners) l(a);
  }

  private releaseAll(): void {
    this.keys.clear();
    this.dragging = false;
  }

  private pad(): Gamepad | null {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return null;
    for (const p of navigator.getGamepads()) if (p && p.connected && p.mapping === 'standard') return p;
    return null;
  }
}
