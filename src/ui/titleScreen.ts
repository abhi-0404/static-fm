import { h, setClass } from './dom';
import type { Settings } from './settings';
import { SettingsForm } from './settingsForm';

/**
 * Title screen over the orbiting city view. Resolves `waitForStart()` when the player presses Enter or clicks start.
 * The first key press or click is also the browser gesture that unlocks audio.
 */
export class TitleScreen {
  readonly element: HTMLElement;
  private resolveStart: ((s: Settings) => void) | null = null;
  private settings: Settings;
  private readonly form: SettingsForm;
  private readonly startBtn: HTMLButtonElement;
  private readonly status = h('div', { class: 'title-status' });

  constructor(initial: Settings, private readonly onSettings: (s: Settings) => void) {
    this.settings = initial;
    this.form = new SettingsForm(initial, (s) => {
      this.settings = s;
      this.onSettings(s);
    });
    this.startBtn = h('button', { class: 'btn big pulse', type: 'button', text: 'PRESS ENTER TO START', onclick: () => this.start() });
    this.element = h(
      'div',
      { class: 'overlay title' },
      h(
        'div',
        { class: 'title-card' },
        h('div', { class: 'title-kicker', text: 'THE CITY NEVER STOPS TALKING' }),
        h('h1', { class: 'title-logo' }, h('span', { text: 'STATIC' }), h('span', { class: 'fm', text: 'FM' })),
        h('div', { class: 'title-freq', text: '88.8  LIVE FROM THE COAST' }),
        h('p', { class: 'title-pitch', text: 'Take gigs, run the lights, outrun the law. The radio is listening, and it has opinions about what you just did.' }),
        this.startBtn,
        this.status,
        h('div', { class: 'title-settings' }, this.form.element),
        h(
          'div',
          { class: 'title-controls' },
          h('span', { text: 'WASD / ARROWS  drive' }),
          h('span', { text: 'SPACE  handbrake' }),
          h('span', { text: 'E  enter / exit' }),
          h('span', { text: 'G  contracts' }),
          h('span', { text: 'T  talk' }),
          h('span', { text: 'R  skip radio' }),
          h('span', { text: 'M  music' }),
          h('span', { text: 'F3  debug' }),
        ),
      ),
    );
    window.addEventListener('keydown', (e) => {
      if (!this.resolveStart) return;
      if (e.code === 'Enter' || e.code === 'NumpadEnter') {
        e.preventDefault();
        this.start();
      }
    });
  }

  /** Show a short message under the start button (for example while loading). */
  setStatus(text: string): void {
    this.status.textContent = text;
  }

  waitForStart(): Promise<Settings> {
    return new Promise((resolve) => (this.resolveStart = resolve));
  }

  hide(): void {
    setClass(this.element, 'hidden', true);
  }

  private start(): void {
    const r = this.resolveStart;
    if (!r) return;
    this.resolveStart = null;
    this.startBtn.disabled = true;
    r(this.settings);
  }
}
