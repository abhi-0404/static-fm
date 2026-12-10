/**
 * Tier B: in-browser small model. Stub for now, so the router and UI can already treat it as a tier.
 *
 * TODO(WebLLM): implement with @mlc-ai/web-llm (not installed; ask before adding the dependency).
 *  1. available(): navigator.gpu exists, the user opted in, and the model finished loading.
 *  2. Load a small instruct model (for example Qwen2.5-0.5B, about 945 MB VRAM) lazily with a progress callback.
 *  3. Reuse buildRadioPrompt / buildGigPrompt / buildNpcPrompt from ./prompts and parse with extractJson.
 *  4. Run engine.chat.completions.create({ messages, max_tokens, temperature }, signal) and return the parsed object;
 *     the router validates it exactly like a remote answer.
 */
import type { AIProvider, GigRequest, NpcRequest, RadioRequest, TierId } from './types';

export class BrowserProvider implements AIProvider {
  readonly tier: TierId = 'browser';

  available(): boolean {
    return false;
  }

  radio(_req: RadioRequest, _signal: AbortSignal): Promise<unknown> {
    return Promise.reject(new Error('browser tier is not implemented'));
  }

  gig(_req: GigRequest, _signal: AbortSignal): Promise<unknown> {
    return Promise.reject(new Error('browser tier is not implemented'));
  }

  npc(_req: NpcRequest, _signal: AbortSignal): Promise<unknown> {
    return Promise.reject(new Error('browser tier is not implemented'));
  }
}
