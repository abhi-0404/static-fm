/**
 * Minimal Cloudflare typings, declared by hand so the repo needs no @cloudflare/workers-types.
 * Only the parts this Worker uses.
 */

export interface AiBinding {
  run(model: string, input: unknown): Promise<unknown>;
}

export interface KvNamespace {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
}

export interface SqlCursor {
  toArray(): Record<string, unknown>[];
}

export interface SqlStorage {
  exec(query: string, ...bindings: unknown[]): SqlCursor;
}

export interface DurableObjectState {
  storage: { sql: SqlStorage };
}

export interface DurableObjectStub {
  fetch(input: string, init?: RequestInit): Promise<Response>;
}

export interface DurableObjectNamespace {
  idFromName(name: string): unknown;
  get(id: unknown): DurableObjectStub;
}

export interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}

/** Worker bindings and variables (see wrangler.toml). Every variable is optional and has a default. */
export interface Env {
  AI: AiBinding;
  BUDGET: DurableObjectNamespace;
  /** Optional KV namespace for the response cache. Falls back to the Cache API when absent. */
  CACHE?: KvNamespace;
  /** Comma list of models, tried in order. */
  MODELS?: string;
  /** Substrings of model ids that accept response_format json_object. */
  JSON_MODE_MODELS?: string;
  /** Global model calls per UTC day. */
  DAILY_CALL_CAP?: string;
  SESSION_PER_MINUTE?: string;
  SESSION_PER_DAY?: string;
  IP_PER_DAY?: string;
  /** Comma list of allowed browser origins, or "*" for any. */
  ALLOWED_ORIGIN?: string;
}
