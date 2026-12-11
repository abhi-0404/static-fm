/**
 * The narrow views of other modules that the UI depends on. The radio, NPC manager and gig director satisfy these
 * structurally, so the UI never imports their implementations (and can run against fakes in ?fake=1 mode).
 */
import type { NpcReply, SegmentKind, TierId } from '../ai/types';

/** A radio line that went on air (matches src/radio/station.ts AiredLine). */
export interface AiredLineView {
  speaker: string;
  voice: 'host' | 'caller' | 'news' | 'ad';
  text: string;
  segment: SegmentKind;
  source: TierId;
  at: number;
}

/** The part of RadioStation the UI uses. `ducking` is 0 (silent) to 1 (a voice line is playing). */
export interface RadioView {
  readonly ducking: number;
  onLine(cb: (line: AiredLineView) => void): () => void;
  skip(): void;
  /** Pause or resume the voice (RadioStation.setPaused). Optional: older stations do not have it. */
  setPaused?(paused: boolean): void;
}

/** One talkable character (matches NpcInfo in src/npc/manager.ts). */
export interface NpcInfoView {
  id: string;
  name: string;
  role: string;
  landmarkId: string;
  quickReplies: string[];
}

/** The part of NpcManager the UI uses. */
export interface NpcView {
  nearby(maxDist?: number): NpcInfoView | null;
  talk(npcId: string, says: string): Promise<NpcReply>;
}

/** The part of GigDirector the UI uses. */
export interface GigBoardView {
  requestGig(giver?: string): Promise<void>;
}

/** Projects world points to canvas pixels (implemented by GameRenderer). */
export interface ScreenProjector {
  worldToScreen(x: number, y: number, z: number): { x: number; y: number; behind: boolean };
}
