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

/** Total wall-clock time one request may spend across all model attempts. The client gives up at 4.5 s. */
export const MODEL_BUDGET_MS = 3000;

class BudgetTimeout extends Error {}

/** Resolve with `p`, or reject once `ms` have passed (the model call itself cannot be cancelled, its result is dropped). */
function within<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new BudgetTimeout()), ms);
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Try each model in order until one produces an answer that `accept` approves. The whole loop shares one time
 * budget (default MODEL_BUDGET_MS): an attempt is raced against what is left, and once it is spent the remaining
 * models are skipped, so a slow first model cannot push the reply past the client's own timeout.
 */
export async function runWithFallback<T>(
  env: Env,
  prompt: Prompt,
  accept: (raw: unknown) => Checked<T>,
  budgetMs = MODEL_BUDGET_MS,
  now: () => number = Date.now,
): Promise<ModelOutcome<T>> {
  const started = now();
  for (const model of parseModels(env.MODELS)) {
    const left = budgetMs - (now() - started);
    if (left <= 0) break;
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
      const checked = accept(payloadOf(await within(Promise.resolve(env.AI.run(model, input)), left)));
      if (checked.ok) return { ok: true, value: checked.value, model };
    } catch (err) {
      if (err instanceof BudgetTimeout) break;
      if (isBudgetError(err)) return { ok: false, error: 'budget_spent' };
    }
  }
  return { ok: false, error: 'ai_unavailable' };
}
