import { h } from './dom';

const LINES = 28;

/** Cheap screen-space speed streaks around the screen edge (a 2D canvas, drawn only above a threshold). */
export class SpeedLines {
  readonly element: HTMLCanvasElement = h('canvas', { class: 'speedlines' });
  private readonly ctx = this.element.getContext('2d')!;
  private readonly seeds: number[] = [];
  private drawn = false;

  constructor() {
    for (let i = 0; i < LINES; i++) this.seeds.push(Math.random());
    window.addEventListener('resize', () => this.fit());
    this.fit();
  }

  /** Draw streaks for `intensity` 0..1 at render time `t` seconds. */
  update(intensity: number, t: number): void {
    if (intensity < 0.08) {
      if (this.drawn) {
        this.ctx.clearRect(0, 0, this.element.width, this.element.height);
        this.drawn = false;
      }
      return;
    }
    const w = this.element.width;
    const hgt = this.element.height;
    const cx = w / 2;
    const cy = hgt / 2;
    const maxR = Math.hypot(cx, cy);
    const g = this.ctx;
    g.clearRect(0, 0, w, hgt);
    g.lineCap = 'round';
    for (let i = 0; i < LINES; i++) {
      const s = this.seeds[i]!;
      const angle = (i / LINES) * Math.PI * 2 + s * 0.2;
      const phase = (t * (1.6 + s * 1.4) + s * 7) % 1;
      const r0 = maxR * (0.5 + 0.35 * phase);
      const r1 = r0 + maxR * (0.12 + 0.2 * intensity) * (0.5 + s);
      g.strokeStyle = `rgba(255,255,255,${(0.08 + 0.22 * intensity) * (1 - phase * 0.5)})`;
      g.lineWidth = 1 + s * 2.2;
      g.beginPath();
      g.moveTo(cx + Math.cos(angle) * r0, cy + Math.sin(angle) * r0);
      g.lineTo(cx + Math.cos(angle) * r1, cy + Math.sin(angle) * r1);
      g.stroke();
    }
    this.drawn = true;
  }

  private fit(): void {
    this.element.width = Math.max(1, Math.floor(window.innerWidth / 2));
    this.element.height = Math.max(1, Math.floor(window.innerHeight / 2));
    this.drawn = false;
  }
}
