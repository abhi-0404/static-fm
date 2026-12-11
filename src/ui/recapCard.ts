import { FAME_TIERS } from '../game/fame';
import { recapText, type RecapData } from '../game/recap';
import { clear, h, setClass } from './dom';
import { saveRecapPng } from './recapCanvas';
import { clip, formatStats } from './recapFormat';

/** Copy text to the clipboard. Falls back to a hidden textarea; resolves false when neither works. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the textarea path
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
    document.body.append(area);
    area.select();
    const ok = typeof document.execCommand === 'function' && document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

/** The full-screen "YOUR NIGHT ON STATIC FM" card shown at sign-off. */
export class RecapCard {
  readonly element: HTMLElement;
  private readonly body = h('div', { class: 'recap-card' });
  private readonly status = h('div', { class: 'recap-status', 'data-testid': 'recap-status', role: 'status' });
  private data: RecapData | null = null;
  private statusTimer = 0;

  constructor(private readonly handlers: { onAnotherNight(): void }) {
    this.element = h('div', { class: 'overlay recap hidden', role: 'dialog', tabindex: '-1', 'aria-label': 'Your night on STATIC FM', 'data-testid': 'recap' }, this.body);
  }

  get isOpen(): boolean {
    return !this.element.classList.contains('hidden');
  }

  show(data: RecapData): void {
    this.data = data;
    this.render(data);
    setClass(this.element, 'hidden', false);
    // Focus the dialog, not ANOTHER NIGHT: a held Enter or Space (used to skip the monologue) would otherwise
    // auto-repeat onto the button and reload the page before the player has seen the card.
    this.element.focus();
  }

  hide(): void {
    setClass(this.element, 'hidden', true);
  }

  private render(d: RecapData): void {
    clear(this.body);
    const pips = FAME_TIERS.map((t) => h('i', { class: t.tier <= d.fameTier ? 'on' : '', title: t.name }));
    const tiles = formatStats(d).map((t) =>
      h(
        'div',
        { class: `recap-stat${t.accent ? ` ${t.accent}` : ''}` },
        h('div', { class: 'recap-stat-label', text: t.label }),
        h('div', { class: 'recap-stat-value', text: t.value }),
      ),
    );
    const quotes =
      d.quotes.length > 0
        ? d.quotes.map((q) =>
            h(
              'figure',
              { class: 'recap-quote', 'data-testid': 'recap-quote' },
              h('blockquote', { text: `"${clip(q.text, 190)}"` }),
              h('figcaption', { text: `- ${q.speaker}` }),
            ),
          )
        : [h('div', { class: 'recap-quote empty', text: 'The station kept quiet about you. Suspicious.' })];

    this.body.append(
      h('div', { class: 'recap-kicker', text: 'STATIC FM 88.8  |  PORT HALCYON' }),
      h('h1', { class: 'recap-title', 'data-testid': 'recap-title', text: d.title }),
      h(
        'div',
        { class: 'recap-who' },
        h('div', {}, h('div', { class: 'recap-label', text: 'THE STATION CALLED YOU' }), h('div', { class: 'recap-alias', 'data-testid': 'recap-alias', text: d.alias })),
        h(
          'div',
          { class: 'recap-fame' },
          h('div', { class: 'recap-label', text: `FAME TIER ${d.fameTier} OF ${FAME_TIERS.length - 1}` }),
          h('div', { class: 'recap-tier', 'data-testid': 'recap-tier', text: d.fameTierName.toUpperCase() }),
          h('div', { class: 'recap-pips' }, ...pips),
        ),
      ),
      h(
        'div',
        { class: 'recap-grid' },
        h('div', { class: 'recap-stats', 'data-testid': 'recap-stats' }, ...tiles),
        h(
          'div',
          { class: 'recap-right' },
          h('div', { class: 'recap-label pink', text: 'BEST OF THE BROADCAST' }),
          h('div', { class: 'recap-quotes' }, ...quotes),
          d.signOff
            ? h(
                'div',
                { class: 'recap-signoff', 'data-testid': 'recap-signoff' },
                h('div', { class: 'recap-label yellow', text: `${d.signOff.speaker.toUpperCase()} SIGNS OFF` }),
                h('p', { text: `"${clip(d.signOff.text, 170)}"` }),
              )
            : null,
        ),
      ),
      h(
        'div',
        { class: 'recap-actions' },
        h('button', { class: 'btn big pulse', type: 'button', 'data-testid': 'recap-another', text: 'ANOTHER NIGHT', onclick: () => this.handlers.onAnotherNight() }),
        h('button', { class: 'btn ghost', type: 'button', 'data-testid': 'recap-copy', text: 'COPY RECAP', onclick: () => void this.copy() }),
        h('button', { class: 'btn ghost', type: 'button', 'data-testid': 'recap-save', text: 'SAVE CARD', onclick: () => void this.save() }),
        this.status,
      ),
    );
  }

  private say(text: string): void {
    this.status.textContent = text;
    window.clearTimeout(this.statusTimer);
    this.statusTimer = window.setTimeout(() => (this.status.textContent = ''), 3500);
  }

  private async copy(): Promise<void> {
    if (!this.data) return;
    this.say((await copyText(recapText(this.data))) ? 'Copied to the clipboard.' : 'Copy is not available in this browser.');
  }

  private async save(): Promise<void> {
    if (!this.data) return;
    let ok = false;
    try {
      ok = await saveRecapPng(this.data);
    } catch {
      ok = false;
    }
    this.say(ok ? 'Card saved as a PNG.' : 'Could not save the card here.');
  }
}
