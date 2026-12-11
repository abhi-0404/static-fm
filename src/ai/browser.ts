/**
 * Tier B placeholder: the opt-in in-browser WebLLM tier (planned, NOT implemented).
 *
 * This is a deliberate stub so the router and the UI already treat "browser" as a real tier. `available()` is
 * always false, and the router skips any provider that is not available (see AIRouter.run), so none of the
 * call methods below is ever reached in production; they only exist to satisfy AIProvider.
 *
 * To implement it with @mlc-ai/web-llm (not installed; ask before adding the dependency):
 *  1. available(): navigator.gpu exists, the user opted in, and the model finished loading.
 *  2. Load a small instruct model (for example Qwen2.5-0.5B, about 945 MB VRAM) lazily with a progress callback.
 *  3. Reuse buildRadioPrompt / buildGigPrompt / buildNpcPrompt from ./prompts and parse with extractJson.
 *  4. Run engine.chat.completions.create({ messages, max_tokens, temperature }, signal) and return the parsed
 *     object; the router validates it exactly like a remote answer.
 */
import type { AIProvider, GigRequest, NpcRequest, RadioRequest, TierId } from './types';

const NOT_IMPLEMENTED = 'WebLLM tier is planned and not implemented';

export class WebLlmProvider implements AIProvider {
  readonly tier: TierId = 'browser';

  /** False until the opt-in WebLLM tier exists; the router then skips this provider. */
  available(): boolean {
    return false;
  }

  radio(_req: RadioRequest, _signal: AbortSignal): Promise<unknown> {
    return Promise.reject(new Error(NOT_IMPLEMENTED));
  }

  gig(_req: GigRequest, _signal: AbortSignal): Promise<unknown> {
    return Promise.reject(new Error(NOT_IMPLEMENTED));
  }

  npc(_req: NpcRequest, _signal: AbortSignal): Promise<unknown> {
    return Promise.reject(new Error(NOT_IMPLEMENTED));
  }
}
