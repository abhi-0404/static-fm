/** Tier C: the always-available, offline, deterministic provider. The game is fully playable on this alone. */
import type { AIProvider, GigRequest, NpcRequest, RadioRequest, TierId } from '../types';
import { GigGrammar } from './gigs';
import { NpcGrammar } from './npc';
import { RadioGrammar } from './radio';

export class TemplateProvider implements AIProvider {
  readonly tier: TierId = 'template';
  private readonly radioGrammar = new RadioGrammar();
  private readonly gigGrammar = new GigGrammar();
  private readonly npcGrammar = new NpcGrammar();

  available(): boolean {
    return true;
  }

  async radio(req: RadioRequest): Promise<unknown> {
    return this.radioGrammar.generate(req);
  }

  async gig(req: GigRequest): Promise<unknown> {
    return this.gigGrammar.generate(req);
  }

  async npc(req: NpcRequest): Promise<unknown> {
    return this.npcGrammar.generate(req);
  }
}
