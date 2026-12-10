import type { AIStats } from '../ai/types';
import type { RenderStats } from '../render/gameRenderer';
import { h, setClass } from './dom';

/** F3 debug overlay: fps, draw calls, triangles, AI tier stats. Refreshes at 4 Hz. */
export class DebugOverlay {
  readonly element = h('pre', { class: 'debug hidden' });
  private acc = 0;

  toggle(): void {
    setClass(this.element, 'hidden', !this.element.classList.contains('hidden'));
  }

  get visible(): boolean {
    return !this.element.classList.contains('hidden');
  }

  update(dt: number, getRender: () => RenderStats, ai: AIStats | null, extra: string[]): void {
    if (!this.visible) return;
    this.acc += dt;
    if (this.acc < 0.25) return;
    this.acc = 0;
    const render = getRender();
    const lines = [
      `fps ${render.fps.toFixed(0)}  (${render.frameMs.toFixed(1)} ms)  quality ${render.quality}  dpr ${render.pixelRatio.toFixed(2)}`,
      `draw calls ${render.drawCalls}  triangles ${render.triangles.toLocaleString('en-US')}`,
      `geometries ${render.geometries}  textures ${render.textures}  time ${render.timeOfDay}`,
    ];
    if (ai) {
      lines.push(
        `AI calls  remote ${ai.calls.remote}  browser ${ai.calls.browser}  template ${ai.calls.template}`,
        `AI fails  remote ${ai.failures.remote}  browser ${ai.failures.browser}  template ${ai.failures.template}`,
        `AI last ${ai.lastTier ?? '-'}  ${ai.lastLatencyMs.toFixed(0)} ms${ai.budgetSpent ? '  BUDGET SPENT' : ''}${ai.lastError ? `  err: ${ai.lastError}` : ''}`,
      );
    }
    lines.push(...extra);
    this.element.textContent = lines.join('\n');
  }
}
