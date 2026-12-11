import type { AIStats, RecapFacts } from '../ai/types';
import { FameTracker } from '../game/fame';
import { NightClock } from '../game/night';
import type { SimApi } from '../sim/types';
import type { AiredLineView, GigBoardView, NpcView, RadioView, SignOffView } from '../ui/contracts';
import type { AiMode, VoiceMode } from '../ui/settings';
import type { Params } from './params';

/** The AI-driven services the game loop and UI talk to, whether real or fake. */
export interface Services {
  radio: RadioView & { update(dt: number): void };
  npcs: NpcView;
  gigs: GigBoardView & { update?(dt: number): void };
  /** Live AI tier stats for the debug overlay and tests, or null in fake mode. */
  aiStats(): AIStats | null;
  /** Every line that has gone on air (for tests and the debug overlay). */
  airedLines(): AiredLineView[];
  /** The player's notoriety on STATIC FM: fed by the segments that go on air, read by the HUD and the gig director. */
  fame: FameTracker;
  /** Run the end of the night: cut the radio and air the closing monologue. Never rejects. */
  signOff(recap: RecapFacts): Promise<SignOffView>;
  /** The station's running name for the player, for the recap card. */
  alias(): string;
  /** Swap the voice engine (settings change). */
  setVoiceMode(mode: VoiceMode, audioCtx: AudioContext | null): void;
  /** Enable or disable the networked and in-browser AI tiers (the template tier is always on). */
  setAiMode(mode: AiMode): void;
}

/**
 * Build the real services (AI router, voice, radio station, gig director, NPC manager) or, in ?fake=1 mode,
 * the dev fakes. Real modules are imported lazily so the title screen appears fast and fake mode stays light.
 */
export async function createServices(sim: SimApi, params: Params, voice: VoiceMode, ai: AiMode, audioCtx: AudioContext | null): Promise<Services> {
  const lines: AiredLineView[] = [];
  const fame = new FameTracker();

  if (params.fake) {
    const { FakeRadio, FakeNpcs, FakeGigs } = await import('../dev/fakeSim');
    const radio = new FakeRadio(sim);
    radio.onLine((l) => lines.push(l));
    return {
      radio,
      npcs: new FakeNpcs(sim),
      gigs: new FakeGigs(sim),
      aiStats: () => null,
      airedLines: () => lines,
      fame,
      alias: () => 'the Mystery Motorist',
      signOff: async () => ({
        lines: [{ speaker: 'Dusty Velour', text: 'That is the night, Port Halcyon. This was STATIC FM. Goodnight.' }],
        done: Promise.resolve(),
      }),
      setVoiceMode: () => undefined,
      setAiMode: () => undefined,
    };
  }

  const [{ AIRouter }, { createVoiceEngine }, { RadioStation }, { GigDirector }, { NpcManager }] = await Promise.all([
    import('../ai/router'),
    import('../radio/voice'),
    import('../radio/station'),
    import('../game/gigDirector'),
    import('../npc/manager'),
  ]);

  const router = new AIRouter(params.aiUrl ? { remoteUrl: params.aiUrl } : {});
  const apply = (mode: AiMode): void => {
    router.setTierEnabled('remote', mode === 'online');
    router.setTierEnabled('browser', mode === 'online');
  };
  apply(ai);

  // The radio's clock string follows the same night progress as the sky (same ?night and ?clock).
  const night = new NightClock(params.night);
  const station = new RadioStation(sim, router, createVoiceEngine(voice, audioCtx ?? undefined), {
    clock: (t) => night.timeString(t, params.clock ?? 0),
  });
  station.onLine((l) => lines.push(l));

  const gigs = new GigDirector(sim, router, { fameTier: () => fame.tier });
  // Every segment that airs and is about the player earns fame; a new tier earns an urgent DJ reaction.
  station.onAired((a) => void fame.record(a));
  fame.onTierUp((s) => station.announceFameUp(s.tier, s.tierName));
  const npcs = new NpcManager(sim, router, gigs);

  return {
    radio: station,
    npcs,
    gigs,
    aiStats: () => router.stats,
    airedLines: () => lines,
    fame,
    alias: () => station.playerAlias,
    signOff: async (recap) => {
      const s = await station.signOff(recap);
      return { lines: s.segment.lines.map((l) => ({ speaker: l.speaker, text: l.text })), done: s.done };
    },
    setVoiceMode: (mode, ctx) => station.setVoice(createVoiceEngine(mode, ctx ?? undefined)),
    setAiMode: apply,
  };
}
