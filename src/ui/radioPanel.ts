import type { SegmentKind } from '../ai/types';
import type { AiredLineView, RadioView } from './contracts';
import { h, setClass, setText } from './dom';
import { tierBadge } from './icons';

const TYPE_SPEED_CPS = 42;
const HOLD_AFTER_TYPED_S = 4.5;

/** Friendly names for the music moods shown on the idle strip. */
const MOOD_NAME: Record<string, string> = { calm: 'Neon Lo-fi', chase: 'Pursuit Beat' };

const SEGMENT_TAG: Record<SegmentKind, string> = {
  dj: 'DJ',
  caller: 'CALL-IN',
  news: 'NEWS FLASH',
  ad: 'SPONSORED',
  traffic: 'TRAFFIC',
};

/**
 * The radio panel, the star of the HUD: station logo, a pulsing on-air light, the current speaker, a segment tag,
 * a badge showing which AI tier wrote the line (cloud / local / template) and live subtitles typed out letter by letter.
 * When nothing is airing it collapses to a compact strip: logo, 88.8 and the music that is playing.
 * It publishes its own height as the CSS variable --radio-h so other overlays (key hints) can sit above it.
 */
export class RadioPanel {
  readonly element: HTMLElement;

  private readonly onAir = h('span', { class: 'onair-light' });
  private readonly speaker = h('div', { class: 'radio-speaker', text: 'STATIC FM' });
  private readonly tag = h('span', { class: 'radio-tag', text: '' });
  private readonly nowPlaying = h('span', { class: 'radio-now-name', text: 'Neon Lo-fi' });
  private readonly badge = h('span', { class: 'radio-badge hidden' });
  private readonly subtitle = h('div', { class: 'radio-subtitle' });
  private readonly bars: HTMLElement[] = [];
  private readonly unsubscribe: () => void;

  private full = '';
  private typed = 0;
  private holdLeft = 0;
  private active = false;
  private readonly resizeObserver: ResizeObserver | null;

  constructor(private readonly radio: RadioView) {
    for (let i = 0; i < 5; i++) this.bars.push(h('i'));
    this.element = h(
      'div',
      { class: 'radio idle hidden', 'data-testid': 'radio-panel' },
      h(
        'div',
        { class: 'radio-logo' },
        h('div', { class: 'radio-logo-name', text: 'STATIC FM' }),
        h('div', { class: 'radio-logo-freq' }, this.onAir, '88.8'),
        h('div', { class: 'radio-eq' }, ...this.bars),
      ),
      h('div', { class: 'radio-now' }, h('span', { class: 'radio-now-label', text: 'NOW PLAYING' }), this.nowPlaying),
      h('div', { class: 'radio-body' }, h('div', { class: 'radio-head' }, this.speaker, this.tag, this.badge), this.subtitle),
      h('div', { class: 'radio-hint', text: 'R skip' }),
    );
    this.unsubscribe = radio.onLine((line) => this.onLine(line));
    this.resizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(() => this.publishHeight()) : null;
    this.resizeObserver?.observe(this.element);
  }

  /** Expose the panel height so the key-hint prompt can float above it. */
  private publishHeight(): void {
    const hgt = this.element.offsetHeight;
    if (hgt > 0) document.documentElement.style.setProperty('--radio-h', `${hgt}px`);
  }

  show(on: boolean): void {
    setClass(this.element, 'hidden', !on);
  }

  /** Advance the typewriter and the on-air animation. */
  update(dt: number, music: { mood: string | null; muted: boolean } = { mood: null, muted: false }): void {
    setText(this.nowPlaying, music.muted ? 'music off' : (music.mood ? MOOD_NAME[music.mood] : null) ?? 'Neon Lo-fi');
    if (this.active && this.typed < this.full.length) {
      this.typed = Math.min(this.full.length, this.typed + TYPE_SPEED_CPS * dt);
      setText(this.subtitle, this.full.slice(0, Math.floor(this.typed)));
    } else if (this.active) {
      this.holdLeft -= dt;
      if (this.holdLeft <= 0 && this.radio.ducking < 0.1) this.idle();
    }
    const talking = this.radio.ducking > 0.15 || (this.active && this.typed < this.full.length);
    setClass(this.element, 'talking', talking);
    setClass(this.onAir, 'live', talking);
    if (talking) {
      const t = performance.now() / 1000;
      for (let i = 0; i < this.bars.length; i++) {
        this.bars[i]!.style.transform = `scaleY(${(0.25 + 0.75 * Math.abs(Math.sin(t * (7 + i * 2.3) + i))).toFixed(2)})`;
      }
    }
  }

  private onLine(line: AiredLineView): void {
    this.active = true;
    setClass(this.element, 'idle', false);
    this.full = line.text;
    this.typed = 0;
    this.holdLeft = HOLD_AFTER_TYPED_S + line.text.length * 0.025;
    setText(this.speaker, line.speaker);
    setText(this.tag, SEGMENT_TAG[line.segment] ?? line.segment.toUpperCase());
    this.element.dataset.segment = line.segment;
    this.element.dataset.voice = line.voice;
    const b = tierBadge(line.source);
    this.badge.className = `radio-badge ${b.cls}`;
    this.badge.title = b.title;
    setText(this.badge, b.label);
    setText(this.subtitle, '');
  }

  private idle(): void {
    this.active = false;
    setClass(this.element, 'idle', true);
    setText(this.speaker, 'STATIC FM');
    setText(this.tag, '');
    setClass(this.badge, 'hidden', true);
    delete this.element.dataset.segment;
    setText(this.subtitle, '');
  }

  dispose(): void {
    this.resizeObserver?.disconnect();
    this.unsubscribe();
    this.element.remove();
  }
}
