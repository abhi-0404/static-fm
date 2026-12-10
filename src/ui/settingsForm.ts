import type { QualityLevel } from '../render/quality';
import { h } from './dom';
import type { AiMode, Settings, VoiceMode } from './settings';

interface Option<T extends string> {
  value: T;
  label: string;
}

const VOICE: Option<VoiceMode>[] = [
  { value: 'auto', label: 'AUTO' },
  { value: 'kokoro', label: 'KOKORO' },
  { value: 'browser', label: 'BROWSER' },
  { value: 'off', label: 'OFF' },
];
const AI: Option<AiMode>[] = [
  { value: 'online', label: 'ONLINE' },
  { value: 'offline', label: 'OFFLINE' },
];
const QUALITY: Option<QualityLevel>[] = [
  { value: 'low', label: 'LOW' },
  { value: 'medium', label: 'MEDIUM' },
  { value: 'high', label: 'HIGH' },
];

/** Settings controls shared by the title screen and the pause menu. Calls `onChange` with the full new settings. */
export class SettingsForm {
  readonly element: HTMLElement;
  private settings: Settings;
  private readonly groups: { key: 'voice' | 'ai' | 'quality'; buttons: HTMLButtonElement[] }[] = [];
  private readonly volume: HTMLInputElement;

  constructor(initial: Settings, private readonly onChange: (s: Settings) => void) {
    this.settings = { ...initial };
    this.volume = h('input', { type: 'range', min: '0', max: '100', value: String(Math.round(initial.musicVolume * 100)), 'aria-label': 'Music volume' });
    this.volume.addEventListener('input', () => this.set({ musicVolume: Number(this.volume.value) / 100 }));
    this.element = h(
      'div',
      { class: 'settings' },
      this.row('VOICE', 'voice', VOICE, 'How the radio talks: auto picks the best voice engine available'),
      this.row('AI', 'ai', AI, 'Online uses the cloud / browser models; offline uses only built-in templates'),
      this.row('QUALITY', 'quality', QUALITY, 'Graphics preset (auto-downscales if the game runs slow)'),
      h('div', { class: 'setting-row' }, h('div', { class: 'setting-label', text: 'MUSIC' }), this.volume),
    );
    this.paint();
  }

  /** Replace the displayed values without firing onChange. */
  setValues(s: Settings): void {
    this.settings = { ...s };
    this.volume.value = String(Math.round(s.musicVolume * 100));
    this.paint();
  }

  private row<T extends string>(label: string, key: 'voice' | 'ai' | 'quality', options: Option<T>[], title: string): HTMLElement {
    const buttons = options.map((o) =>
      h('button', { class: 'seg', type: 'button', text: o.label, 'data-value': o.value, onclick: () => this.set({ [key]: o.value } as Partial<Settings>) }),
    );
    this.groups.push({ key, buttons });
    return h('div', { class: 'setting-row', title }, h('div', { class: 'setting-label', text: label }), h('div', { class: 'segmented' }, ...buttons));
  }

  private set(patch: Partial<Settings>): void {
    this.settings = { ...this.settings, ...patch };
    this.paint();
    this.onChange({ ...this.settings });
  }

  private paint(): void {
    for (const g of this.groups) {
      const current = this.settings[g.key];
      for (const b of g.buttons) b.classList.toggle('active', b.dataset.value === current);
    }
  }
}
