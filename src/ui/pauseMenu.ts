import { h, setClass } from './dom';
import type { Settings } from './settings';
import { SettingsForm } from './settingsForm';

/** Pause menu: resume, settings, mute and restart. */
export class PauseMenu {
  readonly element: HTMLElement;
  private readonly form: SettingsForm;
  private readonly muteBtn: HTMLButtonElement;

  constructor(
    initial: Settings,
    private readonly handlers: { onResume(): void; onRestart(): void; onSettings(s: Settings): void; onToggleMute(): boolean },
  ) {
    this.form = new SettingsForm(initial, (s) => handlers.onSettings(s));
    this.muteBtn = h('button', { class: 'btn ghost', type: 'button', text: 'MUSIC: ON', onclick: () => this.toggleMute() });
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
          h('button', { class: 'btn ghost', type: 'button', text: 'NEW CITY', onclick: () => handlers.onRestart() }),
        ),
      ),
    );
  }

  get isOpen(): boolean {
    return !this.element.classList.contains('hidden');
  }

  open(settings: Settings): void {
    this.form.setValues(settings);
    this.muteBtn.textContent = settings.musicMuted ? 'MUSIC: OFF' : 'MUSIC: ON';
    setClass(this.element, 'hidden', false);
  }

  close(): void {
    setClass(this.element, 'hidden', true);
  }

  private toggleMute(): void {
    const muted = this.handlers.onToggleMute();
    this.muteBtn.textContent = muted ? 'MUSIC: OFF' : 'MUSIC: ON';
  }
}
