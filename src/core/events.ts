/**
 * Game events: the facts the simulation reports. The radio, NPCs and mission system consume these.
 * The radio may only talk about facts that appear here, which keeps AI output grounded.
 *
 * Units: every `t` is sim time in seconds; every `speed` field is metres per second (m/s, not km/h: the radio
 * converts with toKmh); `airTime` and `duration` are seconds; `time` on gig_completed is seconds; cash and
 * payout are dollars.
 */

export type CrashTarget = 'building' | 'car' | 'cop' | 'prop' | 'wall';
export type PropKind = 'hydrant' | 'mailbox' | 'bench' | 'fruit_stand' | 'cone' | 'trash_can' | 'lamp';

export type GameEvent =
  /** `speed` is the impact speed in m/s. */
  | { type: 'crash'; t: number; speed: number; target: CrashTarget; street: string; district: string }
  /** `speed` is the player's speed in m/s. */
  | { type: 'near_miss'; t: number; speed: number; street: string }
  | { type: 'prop_smashed'; t: number; prop: PropKind; street: string }
  /** `speed` is the player's speed in m/s. */
  | { type: 'speeding'; t: number; speed: number; street: string }
  /** `airTime` is seconds off the ground. */
  | { type: 'big_air'; t: number; airTime: number; street: string }
  | { type: 'car_taken'; t: number; model: string; color: string; street: string; stolen: boolean }
  | { type: 'car_exited'; t: number; model: string; street: string }
  | { type: 'heat_changed'; t: number; from: number; to: number; reason: string }
  | { type: 'chase_started'; t: number; heat: number; street: string }
  /** `duration` is the chase length in seconds. */
  | { type: 'chase_ended'; t: number; outcome: 'escaped' | 'busted'; duration: number; street: string }
  | { type: 'landmark_visited'; t: number; landmarkId: string; landmarkName: string }
  | { type: 'district_entered'; t: number; district: string }
  | { type: 'gig_started'; t: number; gigId: string; title: string; giver: string }
  /**
   * Fired when a step is completed AND a next step exists. `step` is the 1-based index of the NEW current
   * step, `of` the total number of steps, `label` the NEW step's label. Not fired for the last step
   * (gig_completed follows instead).
   */
  | { type: 'gig_step'; t: number; gigId: string; step: number; of: number; label: string }
  /** `time` is the seconds the gig took. */
  | { type: 'gig_completed'; t: number; gigId: string; title: string; payout: number; bonus: number; time: number }
  | { type: 'gig_failed'; t: number; gigId: string; title: string; reason: string }
  | { type: 'cash_changed'; t: number; cash: number; delta: number; reason: string }
  /**
   * The player paid for a repaint at the Spritz & Shine Respray garage: heat cleared, damage repaired, car recoloured.
   * `cost` is dollars, `color` the NEW hex colour, `street` where the garage is. A chase_ended 'escaped' follows when one was active.
   */
  | { type: 'respray'; t: number; cost: number; color: string; street: string };

export type GameEventType = GameEvent['type'];
export type EventOf<K extends GameEventType> = Extract<GameEvent, { type: K }>;

type Listener = (e: GameEvent) => void;

/** Synchronous typed event bus. Listeners must not throw; errors are caught and reported so one bad consumer cannot stop the sim. */
export class EventBus {
  private listeners = new Set<Listener>();
  private typed = new Map<GameEventType, Set<Listener>>();
  /** Recent history, handy for tests and for the radio's "earlier tonight" callbacks. */
  readonly history: GameEvent[] = [];
  private readonly maxHistory: number;

  constructor(maxHistory = 500) {
    this.maxHistory = maxHistory;
  }

  emit(e: GameEvent): void {
    this.history.push(e);
    if (this.history.length > this.maxHistory) this.history.shift();
    for (const l of this.listeners) this.safeCall(l, e);
    const set = this.typed.get(e.type);
    if (set) for (const l of set) this.safeCall(l, e);
  }

  onAny(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  on<K extends GameEventType>(type: K, l: (e: EventOf<K>) => void): () => void {
    let set = this.typed.get(type);
    if (!set) this.typed.set(type, (set = new Set()));
    set.add(l as Listener);
    return () => set!.delete(l as Listener);
  }

  private safeCall(l: Listener, e: GameEvent): void {
    try {
      l(e);
    } catch (err) {
      console.error('[EventBus] listener failed for', e.type, err);
    }
  }
}
