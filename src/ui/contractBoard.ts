import type { GigSpec } from '../sim/types';
import { clear, h, money, setClass } from './dom';
import { GIG_TYPE_LABEL, gigIcon, tierBadge } from './icons';

/** Callbacks wired by the UI manager. */
export interface ContractBoardHandlers {
  onStart(id: string): boolean;
  onRequestMore(): Promise<void>;
  /** Give up the running gig. */
  onAbandon(): void;
}

/** How long the "abandon" button waits for a second click before it resets. */
const CONFIRM_MS = 3000;

/**
 * Contract board overlay: lists the gig offers (title, giver, brief, payout, type icon, AI-source badge).
 * Arrow keys select, Enter or a click starts (Esc and G close it via the UI manager).
 */
export class ContractBoard {
  readonly element: HTMLElement;

  private readonly list = h('div', { class: 'board-list' });
  private readonly status = h('div', { class: 'board-status' });
  private readonly moreBtn: HTMLButtonElement;
  private offers: GigSpec[] = [];
  private selected = 0;
  private signature = '';
  private busy = false;
  /** Title of the running gig, or null when none is active. */
  private activeTitle: string | null = null;
  private confirming = false;
  private confirmTimer = 0;

  constructor(private readonly handlers: ContractBoardHandlers) {
    this.moreBtn = h('button', { class: 'btn ghost', type: 'button', text: 'ASK FOR MORE WORK', onclick: () => this.requestMore() });
    this.element = h(
      'div',
      { class: 'overlay board hidden', role: 'dialog', 'aria-label': 'Contract board' },
      h(
        'div',
        { class: 'panel board-panel' },
        h('div', { class: 'panel-title' }, h('span', { text: 'CONTRACT BOARD' }), h('span', { class: 'panel-sub', text: 'pick a gig, then hit the street' })),
        this.list,
        this.status,
        h(
          'div',
          { class: 'panel-foot' },
          this.moreBtn,
          h('span', { class: 'keys', text: 'UP / DOWN select   ENTER start   ESC close' }),
        ),
      ),
    );
  }

  get isOpen(): boolean {
    return !this.element.classList.contains('hidden');
  }

  /** @param activeTitle title of the running gig, or null when no gig is active */
  open(offers: GigSpec[], activeTitle: string | null): void {
    this.selected = 0;
    this.signature = '';
    this.resetConfirm();
    setClass(this.element, 'hidden', false);
    this.status.textContent = '';
    this.refresh(offers, activeTitle);
  }

  close(): void {
    this.resetConfirm();
    setClass(this.element, 'hidden', true);
  }

  /** Keep the list in sync with the sim while open (offers can arrive asynchronously, the gig can end). */
  refresh(offers: GigSpec[], activeTitle: string | null): void {
    this.offers = offers;
    const sig = `${activeTitle ?? ''}#${offers.map((o) => o.id).join('|')}`;
    if (sig === this.signature) return;
    this.signature = sig;
    if (activeTitle !== this.activeTitle) this.resetConfirm();
    this.activeTitle = activeTitle;
    this.selected = Math.min(this.selected, Math.max(0, offers.length - 1));
    this.render();
  }

  /** Returns true when the key was consumed. */
  handleKey(e: KeyboardEvent): boolean {
    if (!this.isOpen) return false;
    switch (e.code) {
      case 'ArrowDown':
      case 'KeyS':
        this.move(1);
        return true;
      case 'ArrowUp':
      case 'KeyW':
        this.move(-1);
        return true;
      case 'Enter':
      case 'NumpadEnter':
        if (this.activeTitle === null) this.start(this.offers[this.selected]);
        else this.abandon();
        return true;
      default:
        return false;
    }
  }

  private move(delta: number): void {
    if (this.offers.length === 0) return;
    this.selected = (this.selected + delta + this.offers.length) % this.offers.length;
    this.render();
  }

  /** First click arms the button, a second one within a few seconds abandons the gig. */
  private abandon(): void {
    if (!this.confirming) {
      this.confirming = true;
      window.clearTimeout(this.confirmTimer);
      this.confirmTimer = window.setTimeout(() => {
        this.confirming = false;
        this.render();
      }, CONFIRM_MS);
      this.render();
      return;
    }
    this.resetConfirm();
    this.handlers.onAbandon();
  }

  private resetConfirm(): void {
    window.clearTimeout(this.confirmTimer);
    this.confirming = false;
  }

  private start(spec: GigSpec | undefined): void {
    if (!spec || this.activeTitle !== null) return;
    if (this.handlers.onStart(spec.id)) return;
    this.status.textContent = 'Could not start that gig (one may already be running).';
  }

  private async requestMore(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.moreBtn.disabled = true;
    this.moreBtn.textContent = 'CALLING AROUND...';
    try {
      await this.handlers.onRequestMore();
    } finally {
      this.busy = false;
      this.moreBtn.disabled = false;
      this.moreBtn.textContent = 'ASK FOR MORE WORK';
    }
  }

  private render(): void {
    clear(this.list);
    if (this.activeTitle !== null) {
      this.list.append(
        h(
          'div',
          { class: 'board-active' },
          h('div', { class: 'board-active-label', text: 'GIG IN PROGRESS' }),
          h('div', { class: 'board-active-title', text: this.activeTitle }),
          h('div', { class: 'board-active-note', text: 'Finish it, or walk away from the job and take a different one.' }),
          h('button', { class: 'btn danger', type: 'button', 'data-testid': 'abandon-gig', text: this.confirming ? 'SURE? CLICK AGAIN TO ABANDON' : 'ABANDON GIG', onclick: () => this.abandon() }),
        ),
      );
      return;
    }
    if (this.offers.length === 0) {
      this.list.append(h('div', { class: 'board-empty', text: 'No gigs posted right now. Ask around for more work.' }));
      return;
    }
    this.offers.forEach((spec, i) => {
      const badge = tierBadge(spec.source);
      const card = h(
        'div',
        { class: `card${i === this.selected ? ' selected' : ''}`, role: 'button', tabindex: '-1', onclick: () => this.pick(i), ondblclick: () => this.start(spec) },
        h('div', { class: 'card-icon' }),
        h(
          'div',
          { class: 'card-main' },
          h('div', { class: 'card-top' }, h('span', { class: 'card-type', text: GIG_TYPE_LABEL[spec.type] }), h('span', { class: `radio-badge ${badge.cls}`, title: badge.title, text: badge.label })),
          h('div', { class: 'card-title', text: spec.title }),
          h('div', { class: 'card-giver', text: `from ${spec.giver}` }),
          h('div', { class: 'card-brief', text: spec.brief }),
          h('div', { class: 'card-steps', text: spec.steps.map((s) => s.label).join('  >  ') }),
        ),
        h('div', { class: 'card-pay' }, h('div', { class: 'card-pay-value', text: money(spec.payout) }), h('button', { class: 'btn', type: 'button', text: 'TAKE IT', onclick: (ev: Event) => { ev.stopPropagation(); this.start(spec); } })),
      );
      card.querySelector('.card-icon')!.innerHTML = gigIcon(spec.type, 34);
      this.list.append(card);
    });
  }

  private pick(i: number): void {
    this.selected = i;
    this.render();
  }
}
