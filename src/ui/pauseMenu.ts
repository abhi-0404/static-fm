import { h, setClass } from './dom';
import type { Settings } from './settings';
import { SettingsForm } from './settingsForm';

const CONFIRM_MS = 3000;

/** Pause menu: resume, settings, mute, abandon the running gig and restart. */
export class PauseMenu {
  readonly element: HTMLElement;
  private readonly form: SettingsForm;
  private readonly muteBtn: HTMLButtonElement;
  private readonly abandonBtn: HTMLButtonElement;
  private readonly signOffBtn: HTMLButtonElement;
  private confirmTimer = 0;
  private signOffTimer = 0;

  constructor(
    initial: Settings,
    private readonly handlers: {
      onResume(): void;
      onRestart(): void;
      onSettings(s: Settings): void;
      onToggleMute(): boolean;
      onAbandon(): void;
      /** End the night early: the radio signs off and the recap card appears. */
      onSignOff(): void;
    },
  ) {
    this.form = new SettingsForm(initial, (s) => handlers.onSettings(s));
    this.muteBtn = h('button', { class: 'btn ghost', type: 'button', text: 'MUSIC: ON', onclick: () => this.toggleMute() });
    this.abandonBtn = h('button', { class: 'btn danger hidden', type: 'button', 'data-testid': 'pause-abandon-gig', text: 'ABANDON GIG', onclick: () => this.abandon() });
    this.signOffBtn = h('button', { class: 'btn ghost', type: 'button', 'data-testid': 'pause-sign-off', text: 'SIGN OFF FOR THE NIGHT', onclick: () => this.signOff() });
    this.element = h(
      'div',
      { class: 'overlay pause hidden', role: 'dialog', 'aria-label': 'Paused' },
      h(
        'div',
        { class: 'panel pause-panel' },
        h('div', { class: 'panel-title' }, h('span', { text: 'PAUSED' }), h('span', { class: 'panel-sub', text: 'the city waits' })),
        this.form.element,
        h(
          'div',
          { class: 'panel-foot' },
          h('button', { class: 'btn', type: 'button', text: 'RESUME', onclick: () => handlers.onResume() }),
          this.muteBtn,
          this.abandonBtn,
          this.signOffBtn,
          h('button', { class: 'btn ghost', type: 'button', text: 'NEW CITY', onclick: () => handlers.onRestart() }),
        ),
      ),
    );
  }

  get isOpen(): boolean {
    return !this.element.classList.contains('hidden');
  }

  open(settings: Settings, gigActive = false): void {
    this.form.setValues(settings);
    this.setGigActive(gigActive);
    this.muteBtn.textContent = settings.musicMuted ? 'MUSIC: OFF' : 'MUSIC: ON';
    setClass(this.element, 'hidden', false);
  }

  close(): void {
    this.resetConfirm();
    this.resetSignOff();
    setClass(this.element, 'hidden', true);
  }

  /** Show the abandon button only while a gig is running. */
  setGigActive(active: boolean): void {
    if (!active) this.resetConfirm();
    setClass(this.abandonBtn, 'hidden', !active);
  }

  /** First click arms the button, a second one within a few seconds abandons the gig. */
  private abandon(): void {
    if (this.abandonBtn.dataset.armed !== '1') {
      this.abandonBtn.dataset.armed = '1';
      this.abandonBtn.textContent = 'SURE? CLICK AGAIN';
      window.clearTimeout(this.confirmTimer);
      this.confirmTimer = window.setTimeout(() => this.resetConfirm(), CONFIRM_MS);
      return;
    }
    this.resetConfirm();
    this.handlers.onAbandon();
  }

  /** First click arms the button, a second one within a few seconds ends the night. */
  private signOff(): void {
    if (this.signOffBtn.dataset.armed !== '1') {
      this.signOffBtn.dataset.armed = '1';
      this.signOffBtn.textContent = 'SURE? CLICK AGAIN';
      window.clearTimeout(this.signOffTimer);
      this.signOffTimer = window.setTimeout(() => this.resetSignOff(), CONFIRM_MS);
      return;
    }
    this.resetSignOff();
    this.handlers.onSignOff();
  }

  private resetSignOff(): void {
    window.clearTimeout(this.signOffTimer);
    delete this.signOffBtn.dataset.armed;
    this.signOffBtn.textContent = 'SIGN OFF FOR THE NIGHT';
  }

  private resetConfirm(): void {
    window.clearTimeout(this.confirmTimer);
    delete this.abandonBtn.dataset.armed;
    this.abandonBtn.textContent = 'ABANDON GIG';
  }

  private toggleMute(): void {
    const muted = this.handlers.onToggleMute();
    this.muteBtn.textContent = muted ? 'MUSIC: OFF' : 'MUSIC: ON';
  }
}
