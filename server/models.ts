/** Running prompts on Workers AI with an ordered model fallback list. */
import type { Prompt } from '../src/ai/prompts';
import { extractJson } from '../src/ai/prompts';
import type { Checked } from '../src/ai/validate';
import type { Env } from './env';

export const DEFAULT_MODELS = '@cf/google/gemma-4-26b-a4b-it,@cf/ibm-granite/granite-4.0-h-micro,@cf/meta/llama-3.1-8b-instruct-fast';
const DEFAULT_JSON_MODE_MODELS = 'gemma,llama-3.1,llama-3.3,mistral,hermes';

/** The model list from MODELS (comma separated) or the default. */
export function parseModels(setting: string | undefined): string[] {
  const list = (setting?.trim() ? setting : DEFAULT_MODELS).split(',').map((m) => m.trim()).filter(Boolean);
  return list.length > 0 ? list : DEFAULT_MODELS.split(',');
}

/** Whether to ask this model for response_format json_object (heuristic by substring, overridable in env). */
export function supportsJsonMode(model: string, setting: string | undefined): boolean {
  const hints = (setting?.trim() ? setting : DEFAULT_JSON_MODE_MODELS).split(',').map((h) => h.trim()).filter(Boolean);
  return hints.some((h) => model.includes(h));
}

/**
 * 3036 means the account's daily allocation is spent: stop everything for today.
 * Anything else (5028 deprecated, 5035 needs paid plan, 404 unknown, 3040 capacity, bad output) just means "try the next model".
 */
export function isBudgetError(err: unknown): boolean {
  const e = err as { code?: unknown; message?: unknown; status?: unknown };
  const text = `${String(e?.code ?? '')} ${String(e?.message ?? err)}`;
  return /\b3036\b/.test(text) || /daily free allocation/i.test(text);
}

/** Workers AI answers in a few shapes; return the parsed JSON payload regardless. */
export function payloadOf(result: unknown): unknown {
  const r = result as { response?: unknown; result?: { response?: unknown }; choices?: { message?: { content?: unknown } }[] } | string | null;
  const payload = typeof r === 'object' && r !== null ? (r.response ?? r.result?.response ?? r.choices?.[0]?.message?.content ?? r) : r;
  return typeof payload === 'string' ? extractJson(payload) : payload;
}

export type ModelOutcome<T> = { ok: true; value: T; model: string } | { ok: false; error: 'budget_spent' | 'ai_unavailable' };

/** Try each model in order until one produces an answer that `accept` approves. */
export async function runWithFallback<T>(env: Env, prompt: Prompt, accept: (raw: unknown) => Checked<T>): Promise<ModelOutcome<T>> {
  for (const model of parseModels(env.MODELS)) {
    try {
      const input: Record<string, unknown> = {
        messages: [
          { role: 'system', content: prompt.system },
          { role: 'user', content: prompt.user },
        ],
        max_tokens: Math.min(prompt.maxTokens, 600),
        temperature: prompt.temperature,
      };
      if (supportsJsonMode(model, env.JSON_MODE_MODELS)) input.response_format = { type: 'json_object' };
      const checked = accept(payloadOf(await env.AI.run(model, input)));
      if (checked.ok) return { ok: true, value: checked.value, model };
    } catch (err) {
      if (isBudgetError(err)) return { ok: false, error: 'budget_spent' };
    }
  }
  return { ok: false, error: 'ai_unavailable' };
}
