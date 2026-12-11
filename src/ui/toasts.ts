import type { EventBus, GameEvent } from '../core/events';
import { colorName } from '../sim/vehicleModels';
import { h, money } from './dom';

export type ToastKind = 'info' | 'good' | 'bad' | 'big';

const MAX_VISIBLE = 4;
const LIFETIME_MS = 3600;

/** Stacked event toasts (gig steps, busted, escaped, big air). */
export class Toasts {
  readonly element = h('div', { class: 'toasts' });
  private smashCombo = 0;
  private smashTimer = 0;

  /**
   * @param speedMs returns the player vehicle speed in m/s, used to turn big-air time into metres
   */
  constructor(private readonly speedMs: () => number) {}

  /** Show a toast. */
  push(title: string, detail = '', kind: ToastKind = 'info'): void {
    const el = h('div', { class: `toast ${kind}` }, h('div', { class: 'toast-title', text: title }), detail ? h('div', { class: 'toast-detail', text: detail }) : null);
    this.element.append(el);
    while (this.element.children.length > MAX_VISIBLE) this.element.firstElementChild?.remove();
    window.setTimeout(() => {
      el.classList.add('out');
      window.setTimeout(() => el.remove(), 400);
    }, LIFETIME_MS);
  }

  /** Subscribe to sim events. Returns the unsubscribe function. */
  attach(events: EventBus): () => void {
    return events.onAny((e) => this.onEvent(e));
  }

  private onEvent(e: GameEvent): void {
    switch (e.type) {
      case 'gig_started':
        this.push('GIG STARTED', `${e.title}  (from ${e.giver})`, 'info');
        break;
      case 'gig_step':
        this.push(`STEP ${e.step}/${e.of}`, e.label, 'info');
        break;
      case 'gig_completed':
        this.push('GIG COMPLETE', `${e.title}  +${money(e.payout + e.bonus)}`, 'good');
        break;
      case 'gig_failed':
        this.push('GIG FAILED', e.reason, 'bad');
        break;
      case 'chase_started':
        this.push('WANTED', `Heat ${Math.ceil(e.heat)} on ${e.street}`, 'bad');
        break;
      case 'chase_ended':
        if (e.outcome === 'escaped') this.push('LOST THEM', `Escaped after ${Math.round(e.duration)} s`, 'good');
        else this.push('BOOKED', 'The cops got you this time', 'bad');
        break;
      case 'big_air': {
        const metres = Math.round(this.speedMs() * e.airTime);
        this.push('BIG AIR', metres > 2 ? `${metres} m in ${e.airTime.toFixed(1)} s` : `${e.airTime.toFixed(1)} s airborne`, 'big');
        break;
      }
      case 'respray':
        this.push('FRESH PAINT', `${colorName(e.color)} now, heat cleared  -${money(e.cost)}`, 'good');
        break;
      case 'car_taken':
        if (e.stolen) this.push('NEW RIDE', `${e.color} ${e.model}`, 'info');
        break;
      case 'landmark_visited':
        this.push('LANDMARK', e.landmarkName, 'info');
        break;
      case 'prop_smashed':
        this.smashCombo++;
        window.clearTimeout(this.smashTimer);
        this.smashTimer = window.setTimeout(() => {
          if (this.smashCombo >= 3) this.push('SMASH COMBO', `${this.smashCombo} props`, 'big');
          this.smashCombo = 0;
        }, 1500);
        break;
      default:
        break;
    }
  }
}
