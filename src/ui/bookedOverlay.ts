import { h, setClass } from './dom';

/** Full-screen "BOOKED" stamp shown while the player is busted. */
export class BookedOverlay {
  readonly element = h(
    'div',
    { class: 'overlay booked hidden' },
    h('div', { class: 'stamp' }, h('div', { class: 'stamp-main', text: 'BOOKED' }), h('div', { class: 'stamp-sub', text: 'CASE NO. 88-8 / STATIC FM TIP LINE' })),
    h('div', { class: 'booked-note', text: 'Processing... the station is already talking about it.' }),
  );
  private shown = false;

  /** Show or hide with the busted flag. */
  set(on: boolean): void {
    if (on === this.shown) return;
    this.shown = on;
    setClass(this.element, 'hidden', !on);
  }
}
