import type { QualityLevel } from '../render/quality';

export type VoiceMode = 'auto' | 'kokoro' | 'browser' | 'off';
export type AiMode = 'online' | 'offline';

/** Player-facing options, persisted in localStorage. */
export interface Settings {
  voice: VoiceMode;
  ai: AiMode;
  quality: QualityLevel;
  /** 0..1 */
  musicVolume: number;
  musicMuted: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  voice: 'auto',
  ai: 'online',
  quality: 'high',
  musicVolume: 0.7,
  musicMuted: false,
};

const KEY = 'static-fm.settings.v1';

/** Load saved settings, falling back to defaults for anything missing or invalid. */
export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const data = JSON.parse(raw) as Partial<Settings>;
    return {
      voice: (['auto', 'kokoro', 'browser', 'off'] as const).includes(data.voice as VoiceMode) ? (data.voice as VoiceMode) : DEFAULT_SETTINGS.voice,
      ai: data.ai === 'offline' ? 'offline' : 'online',
      quality: (['low', 'medium', 'high'] as const).includes(data.quality as QualityLevel) ? (data.quality as QualityLevel) : DEFAULT_SETTINGS.quality,
      musicVolume: typeof data.musicVolume === 'number' ? Math.min(1, Math.max(0, data.musicVolume)) : DEFAULT_SETTINGS.musicVolume,
      musicMuted: data.musicMuted === true,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

/** Persist settings (silently ignores storage errors such as private mode). */
export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable: settings just will not persist */
  }
}
