import type { Vec2, WorldMap } from '../sim/types';
import { h, setClass, setText } from './dom';

/** What the new player is told to do next. */
export type ObjectiveId = 'car' | 'gig' | 'talk';

/** What the player has already done (persisted so returning players are not nagged). */
export interface OnboardingProgress {
  /** Has been in a car. */
  car: boolean;
  /** Has started a gig. */
  gigStarted: boolean;
  /** Has finished (completed, failed or abandoned) a gig. */
  gigEnded: boolean;
  /** Has opened a conversation. */
  talked: boolean;
  /** The player closed the tracker. */
  dismissed: boolean;
}

export const EMPTY_PROGRESS: OnboardingProgress = { car: false, gigStarted: false, gigEnded: false, talked: false, dismissed: false };

const KEY = 'static-fm.onboarding.v1';

/** The next objective to show, or null when there is nothing to say (dismissed, finished, or a gig is running). */
export function nextObjective(p: OnboardingProgress): ObjectiveId | null {
  if (p.dismissed) return null;
  if (!p.car) return 'car';
  if (!p.gigStarted) return 'gig';
  if (p.gigEnded && !p.talked) return 'talk';
  return null;
}

/** Text of an objective (the key names match the controls). */
export function objectiveText(id: ObjectiveId): { title: string; detail: string } {
  switch (id) {
    case 'car':
      return { title: 'Press E to take the red car', detail: 'Walk up to it and hop in.' };
    case 'gig':
      return { title: 'Press G to open the contract board', detail: 'Pick a gig and the radio will have something to say about it.' };
    case 'talk':
      return { title: 'Talk to locals with T near their landmark', detail: 'They remember what you do. The nearest one is marked on the minimap.' };
  }
}

/** The landmark closest to `from` among those that host a talkable character, or null. */
export function nearestNpcLandmark(world: WorldMap, from: Vec2, landmarkIds: readonly string[]): Vec2 | null {
  let best: Vec2 | null = null;
  let bestD = Infinity;
  for (const id of landmarkIds) {
    const lm = world.landmarks.find((l) => l.id === id);
    if (!lm) continue;
    const d = Math.hypot(lm.pos.x - from.x, lm.pos.z - from.z);
    if (d < bestD) {
      bestD = d;
      best = lm.pos;
    }
  }
  return best;
}

function load(): OnboardingProgress {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...EMPTY_PROGRESS };
    const d = JSON.parse(raw) as Partial<OnboardingProgress>;
    return {
      car: d.car === true,
      gigStarted: d.gigStarted === true,
      gigEnded: d.gigEnded === true,
      talked: d.talked === true,
      dismissed: d.dismissed === true,
    };
  } catch {
    return { ...EMPTY_PROGRESS };
  }
}

function save(p: OnboardingProgress): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* storage unavailable: the tracker just starts over next visit */
  }
}

/**
 * A small dismissable objective tracker for the first minute: take the car, open the contract board, then talk to
 * a local. Progress and the dismissed flag live in localStorage. It is never created in ?test=1.
 */
export class ObjectiveTracker {
  readonly element: HTMLElement;

  private readonly title = h('div', { class: 'objective-title' });
  private readonly detail = h('div', { class: 'objective-detail' });
  private progress: OnboardingProgress;
  private current: ObjectiveId | null = null;

  constructor(private readonly npcLandmarks: readonly string[]) {
    this.progress = load();
    this.element = h(
      'div',
      { class: 'objective hidden', 'data-testid': 'objective' },
      h('div', { class: 'objective-kicker', text: 'OBJECTIVE' }),
      this.title,
      this.detail,
      h('button', { class: 'objective-close', type: 'button', title: 'Hide tips', 'aria-label': 'Hide tips', text: 'X', onclick: () => this.dismiss() }),
    );
  }

  /** The objective currently on screen, or null. */
  get active(): ObjectiveId | null {
    return this.current;
  }

  /** The player has been in a car, started or ended a gig, or opened a chat. Idempotent. */
  note(change: Partial<Omit<OnboardingProgress, 'dismissed'>>): void {
    let dirty = false;
    for (const key of Object.keys(change) as (keyof typeof change)[]) {
      if (change[key] === true && !this.progress[key]) {
        this.progress[key] = true;
        dirty = true;
      }
    }
    if (dirty) save(this.progress);
  }

  /** Refresh visibility and text. `visible` is false while a modal is open or the HUD is hidden. */
  update(visible: boolean): void {
    const next = visible ? nextObjective(this.progress) : null;
    if (next !== this.current) {
      this.current = next;
      if (next) {
        const t = objectiveText(next);
        setText(this.title, t.title);
        setText(this.detail, t.detail);
      }
    }
    setClass(this.element, 'hidden', this.current === null);
  }

  /** Position to mark on the minimap, or null. Only the "talk" objective marks something. */
  minimapMarker(world: WorldMap, from: Vec2): Vec2 | null {
    return this.current === 'talk' ? nearestNpcLandmark(world, from, this.npcLandmarks) : null;
  }

  private dismiss(): void {
    this.progress.dismissed = true;
    save(this.progress);
    this.update(false);
  }
}
