/** User-facing quality presets. */
export type QualityLevel = 'low' | 'medium' | 'high';

export interface QualitySettings {
  /** Upper bound for the device pixel ratio. */
  maxPixelRatio: number;
  /** Chunks and instances beyond this distance (metres) are not drawn. */
  drawDistance: number;
  /** Fog end distance; chosen so culled chunks are already hidden. */
  fogFar: number;
  maxPeds: number;
  particles: boolean;
}

export const QUALITY_PRESETS: Record<QualityLevel, QualitySettings> = {
  low: { maxPixelRatio: 1, drawDistance: 230, fogFar: 230, maxPeds: 40, particles: false },
  medium: { maxPixelRatio: 1.25, drawDistance: 340, fogFar: 330, maxPeds: 90, particles: true },
  high: { maxPixelRatio: 1.5, drawDistance: 480, fogFar: 450, maxPeds: 220, particles: true },
};

export const QUALITY_LEVELS: QualityLevel[] = ['low', 'medium', 'high'];

const SAMPLE_FRAMES = 90;
const WARMUP_FRAMES = 150;
const COOLDOWN_SECONDS = 3;
const SLOW_FRAME_MS = 20;
const MIN_SCALE = 0.6;

/**
 * Watches frame times and downscales rendering when the average exceeds 20 ms: first the pixel ratio
 * (resolution scale) in steps down to 60 percent, then the quality preset. It only ever goes down.
 */
export class QualityGovernor {
  private readonly samples = new Float32Array(SAMPLE_FRAMES);
  private index = 0;
  private filled = 0;
  private frames = 0;
  private sinceAdjust = 0;
  /** Resolution multiplier applied on top of the preset's pixel ratio. */
  scale = 1;

  constructor(
    public level: QualityLevel,
    private readonly onChange: (level: QualityLevel, scale: number) => void,
  ) {}

  /** Feed one frame time in milliseconds. */
  record(frameMs: number, dt: number): void {
    this.samples[this.index] = frameMs;
    this.index = (this.index + 1) % SAMPLE_FRAMES;
    this.filled = Math.min(SAMPLE_FRAMES, this.filled + 1);
    this.frames++;
    this.sinceAdjust += dt;
    if (this.frames < WARMUP_FRAMES || this.filled < SAMPLE_FRAMES || this.sinceAdjust < COOLDOWN_SECONDS) return;
    let sum = 0;
    for (let i = 0; i < SAMPLE_FRAMES; i++) sum += this.samples[i]!;
    if (sum / SAMPLE_FRAMES <= SLOW_FRAME_MS) return;
    this.sinceAdjust = 0;
    if (this.scale > MIN_SCALE + 0.01) {
      this.scale = Math.max(MIN_SCALE, this.scale - 0.15);
    } else if (this.level === 'high') {
      this.level = 'medium';
      this.scale = 0.85;
    } else if (this.level === 'medium') {
      this.level = 'low';
      this.scale = 0.85;
    } else return;
    this.filled = 0;
    this.onChange(this.level, this.scale);
  }

  /** Reset after a manual quality change. */
  reset(level: QualityLevel): void {
    this.level = level;
    this.scale = 1;
    this.filled = 0;
    this.frames = 0;
    this.sinceAdjust = 0;
  }
}
