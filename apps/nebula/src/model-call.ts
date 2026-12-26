/**
 * The call to the language model, for the agent of any mesh node: which model it goes to and by
 * which lane, how it is tried again, how long the model may stay silent, and what is logged.
 * Studio's agent on a Galaxy and an app's agent on its Star both call it, on the one model
 * `studio-model.ts` names.
 *
 * The caller hands over a {@link ModelCaller}, which holds everything that differs between the two.
 */
import { debug } from '@lumenize/debug';
import { chatCompletionsMessages } from './attachments';
import type { SentMessage } from './codegen-loop';
import type { ModelParams } from './model-reply';
import { chatUsageOf, reduceMessagesEvent, toMessagesRequest, type DeclaredTool, type MessagesUsage } from './messages-api';
import { assembleStream, ModelRefusedError, type AssembledCompletion, type ModelPiece, type StreamReading } from './model-stream';
import { modelInUse, STUDIO_ALT_MODEL, STUDIO_MODEL, STUDIO_MODEL_OPTIONS } from './studio-model';

/** The `env.AI` binding, typed only as the binding lane calls it: the generated model catalog
 *  doesn't cover every `@cf` id. */
export interface AiBinding {
  run(model: string, body: unknown, options: { returnRawResponse: true; extraHeaders: Record<string, string>; signal?: AbortSignal }): Promise<Response>;
}

/** How a call leaves the Worker. A test's class overrides one to script an answer, or to read what was sent. */
export interface ModelLanes {
  /**
   * Which transport a call to `STUDIO_MODEL` takes:
   * - **a `WORKERS_AI_TOKEN` → Workers AI over REST**: a stack run with a `.dev.vars` that sets one.
   *   A lane with no Cloudflare login can only take this one, since the binding can't authenticate there.
   * - **none → the `env.AI` binding**: every deployed Worker, and a local stack without a token,
   *   whose binding `wrangler login` authenticates.
   */
  lane: 'rest' | 'binding';
  ai: AiBinding;
  /**
   * The headers both lanes send on every call: `x-session-affinity`. Workers AI caches the prompt's
   * prefix by default, but only when a request routes to the model instance that holds the cached
   * tensors, which is what this header asks for. Each agent orders its prompt stable-first for the
   * same reason.
   */
  headers: Record<string, string>;
  restFetch(url: string, init: RequestInit): Promise<Response>;
}

/** The lanes as the Worker's own `env` gives them. `cacheKey` names what shares one cached prefix,
 *  such as a Galaxy's chat, `acme.crm:main`. */
export function modelLanes(env: Env, cacheKey: string): ModelLanes {
  return {
    lane: env.WORKERS_AI_TOKEN ? 'rest' : 'binding',
    ai: env.AI as unknown as AiBinding,
    headers: { 'x-session-affinity': cacheKey },
    restFetch: (url, init) => fetch(url, init),
  };
}

export interface ModelCaller {
  env: Env;
  lanes: ModelLanes;
  /** The namespace the call's lines are logged beneath: `nebula.Galaxy` logs `nebula.Galaxy.model`. */
  log: string;
  /** What every line names beside the call itself: the mesh node, the step of the turn. */
  about: Record<string, unknown>;
  /**
   * How long the model may send nothing before the call has failed. A call that has heard nothing
   * at all is tried again, as one answered 408 is. A reply that stops partway is not, since the
   * caller may have shown the first part. Left out, a call waits as long as its caller does.
   */
  silentMs?: number;
  /** How many times a call that may pass on another try is made. Left out, 3. */
  tries?: number;
  /** Called with each piece of a reply as it arrives, a tool call's arguments included. */
  onPiece?: (piece: ModelPiece) => void;
  /** Called as each try begins, the first one too. */
  onTry?: () => void;
}

/** What a call rejects with when the model sent nothing for {@link ModelCaller.silentMs}. */
export class ModelSilentError extends Error {
  override name = 'ModelSilentError';
}

/**
 * What `run` answers, or a {@link ModelSilentError} once the model has been silent for `limitMs`.
 * `run` calls `hear` at each piece, which restarts the count, and bytes that hold none, such as a
 * keep-alive, do not. The signal it is handed aborts when the limit passes, so a try given up on
 * holds no connection. With no limit, `run` takes as long as it takes.
 */
async function untilSilent<T>(limitMs: number | undefined, run: (hear: () => void, signal?: AbortSignal) => Promise<T>): Promise<T> {
  if (limitMs === undefined) return run(() => { /* nothing counts the silence */ });
  const abort = new AbortController();
  let heardAt = Date.now();
  let timer: ReturnType<typeof setTimeout>;
  const silent = new Promise<never>((_, reject) => {
    const check = () => {
      const leftMs = limitMs - (Date.now() - heardAt);
      if (leftMs > 0) { timer = setTimeout(check, leftMs); return; }
      const error = new ModelSilentError(`the model sent nothing for ${limitMs} ms`);
      abort.abort(error);
      reject(error);
    };
    timer = setTimeout(check, limitMs);
  });
  try { return await Promise.race([run(() => { heardAt = Date.now(); }, abort.signal), silent]); } finally { clearTimeout(timer!); }
}

/**
 * One model call for an agent's turn: `messages` with their pictures read in, and the tools this
 * step offers. The reply is in the chat-completions shape `parseModelTurn` reads, whichever model
 * gave it. A boot that sets `STUDIO_ALT_MODEL_EFFORT` sends every call to `STUDIO_ALT_MODEL`
 * instead, to compare the two on the same scenarios.
 *
 * `run` is the seam for a script in place of the model: {@link runModel} unless a caller overrides it.
 */
export async function callModel(caller: ModelCaller, request: {
  messages: SentMessage[]; tools: ReadonlyArray<DeclaredTool>; params: ModelParams; onDelta?: (text: string) => void;
  run?: (model: string, body: Record<string, unknown>, onDelta?: (text: string) => void) => Promise<unknown>;
}): Promise<unknown> {
  const { messages, tools, params, onDelta } = request;
  // What this request offers the model: a decision and a closing step are offered no tool that acts.
  debug(`${caller.log}.turn`).debug('request', { ...caller.about, tools: tools.map((tool) => tool.function.name) });
  const altEffort = caller.env.STUDIO_ALT_MODEL_EFFORT;
  const run = request.run ?? ((model, body, delta) => runModel(caller, model, body, delta));
  const reply = altEffort
    ? await callMessagesModel(caller, messages, tools, params, altEffort, onDelta)
    : await run(STUDIO_MODEL, {
      ...STUDIO_MODEL_OPTIONS,
      messages: chatCompletionsMessages(messages),
      tools,
      temperature: params.temperature,
      max_tokens: params.max_tokens,
    }, onDelta);
  // How each call ended, which no other record keeps: a round with no tool call and no text is a
  // stop, and only its finish reason and token counts say whether the budget ran out.
  // `cachedTokens` of `promptTokens` were read from the provider's cache, and `cacheWriteTokens`
  // written to it, which is billed above the plain input price: a cost per turn needs the split.
  const r = reply as { choices?: Array<{ finish_reason?: string; message?: { content?: string | null; reasoning_content?: string; tool_calls?: unknown[] } }>; usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number }; cache_creation_input_tokens?: number } } | null;
  const choice = r?.choices?.[0];
  debug(`${caller.log}.model`).info('reply', {
    ...caller.about, finish: choice?.finish_reason ?? null,
    model: modelInUse(altEffort),
    toolCalls: choice?.message?.tool_calls?.length ?? 0, contentChars: choice?.message?.content?.length ?? 0,
    reasoningChars: choice?.message?.reasoning_content?.length ?? 0,
    promptTokens: r?.usage?.prompt_tokens ?? null, completionTokens: r?.usage?.completion_tokens ?? null,
    cachedTokens: r?.usage?.prompt_tokens_details?.cached_tokens ?? null,
    cacheWriteTokens: r?.usage?.cache_creation_input_tokens ?? null,
  });
  return reply;
}

/**
 * One call to a Workers AI model, by the lane {@link ModelLanes.lane} names. It streams when
 * someone listens to the pieces or limits the silence between them. `stream: true` on either lane
 * yields the same SSE bytes, and `assembleStream` rebuilds the whole-response shape the caller
 * parses. Otherwise the call is one whole response.
 */
export async function runModel(
  caller: ModelCaller, model: string, body: Record<string, unknown>, onDelta?: (text: string) => void,
): Promise<unknown> {
  const streams = !!onDelta || !!caller.onPiece || caller.silentMs !== undefined;
  if (streams) body = { ...body, stream: true };
  return onItsLane(caller, model, body, async (resp, reading) =>
    streams && resp.body ? assembleStream(resp.body, onDelta, undefined, reading) : unwrapWorkersAiRest(await resp.json()));
}

/**
 * One call to a Workers AI model that answers at once, such as a classifier: not streamed, tried
 * once, and given `limitMs` for the whole of it.
 *
 * @throws ModelSilentError past the limit, and an Error for any answer that is not a good one.
 */
export function askOnce(caller: ModelCaller, model: string, body: Record<string, unknown>, limitMs: number): Promise<unknown> {
  // A whole response has no pieces, so its silence is as long as the call.
  return onItsLane({ ...caller, silentMs: limitMs, tries: 1 }, model, body, async (resp) => unwrapWorkersAiRest(await resp.json()));
}

/** Send a Workers AI model's call by the lane {@link ModelLanes.lane} names. */
function onItsLane<T>(
  caller: ModelCaller, model: string, body: Record<string, unknown>, read: (resp: Response, reading: StreamReading) => Promise<T>,
): Promise<T> {
  const { lanes } = caller;
  if (lanes.lane === 'rest') {
    const { path, send } = overRest(caller, `run/${model}`, body, lanes.headers);
    return tryModel(caller, 'Workers AI REST', body, send, read, path);
  }
  // The raw response carries the HTTP status, which the Error the binding throws leaves out.
  return tryModel(caller, 'Workers AI', body, (signal) => lanes.ai.run(
    model, body, { extraHeaders: lanes.headers, returnRawResponse: true, ...(signal ? { signal } : {}) },
  ), read);
}

/**
 * How a call is sent over Cloudflare's REST API, to `path` beneath the account's `/ai/`, for a stack
 * whose `.dev.vars` sets a `WORKERS_AI_TOKEN`. **One URL for a Workers AI model, always**: gateway routing is a `cf-aig-gateway-id` header on the
 * ordinary `/ai/run` endpoint, not a different origin. `CF_AI_GATEWAY` therefore selects
 * *observability*, never the transport, so a gateway typo can no longer change which API answers.
 * The `/ai/run` response wraps the binding's result in `{ result, success, errors }`, which
 * {@link unwrapWorkersAiRest} unwraps.
 *
 * ⚠️ **An unset `CF_AI_GATEWAY` is a deliberate default, not an oversight.** Naming a gateway turns
 * on full request+response payload logging account-side (prompts and generated source); what we
 * *want* recorded lives in a turn's own rounds instead. Adding a gateway id here is a
 * data-handling decision: make it on purpose, and see `tasks/on-hold/tenant-ai-billing.md` first.
 *
 * **Never log the token or the `Authorization` header** (critical.md). The token rides the header
 * and never the URL, whose path a refusal logs.
 */
function overRest(caller: ModelCaller, path: string, body: unknown, extra: Record<string, string>): { path: string; send: Send } {
  // WORKERS_AI_TOKEN / CLOUDFLARE_ACCOUNT_ID / CF_AI_GATEWAY come from `.dev.vars`, and
  // `.dev.vars.example` types them on `Env` as strings; a deployed Worker sets none of them,
  // so a read treats missing and empty alike.
  const { WORKERS_AI_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: accountId, CF_AI_GATEWAY: gateway } = caller.env;
  if (!token || !accountId) throw new Error('a model call over REST needs WORKERS_AI_TOKEN and CLOUDFLARE_ACCOUNT_ID');
  const url = `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/${path}`;
  const headers = workersAiRestHeaders({ token, gateway, extra });
  // The body is text only while it is sent: a turn's pictures can make it 16 MB.
  return {
    path: new URL(url).pathname,
    send: (signal) => caller.lanes.restFetch(url, { method: 'POST', headers, body: JSON.stringify(body), ...(signal ? { signal } : {}) }),
  };
}

/** Sends one try of a call. */
type Send = (signal?: AbortSignal) => Promise<Response>;

/**
 * The Workers AI REST lane's header map — pure, so the affinity header's presence on that lane is
 * assertable without a token. `extra` is {@link ModelLanes.headers}, which both lanes send.
 */
export function workersAiRestHeaders(opts: { token: string; gateway?: string; extra: Record<string, string> }): Record<string, string> {
  return {
    Authorization: `Bearer ${opts.token}`,
    'Content-Type': 'application/json',
    ...opts.extra,
    ...(opts.gateway ? { 'cf-aig-gateway-id': opts.gateway } : {}),
  };
}

/**
 * Unwrap a Workers AI `/ai/run` REST envelope to the same value `env.AI.run` returns.
 *
 * The REST endpoint wraps the result in `{ result, success, errors }` (verified live) and
 * keeps doing so when the call is gateway-routed, since that is the same endpoint plus
 * a header. The bare-value branch is kept anyway: it costs one `in` check and it is what
 * absorbs a response shape changing under us rather than letting it reach
 * `parseModelTurn`. The binding's raw response takes that branch too, since its body is the bare
 * value. Throws on `success: false`. Exported so the cheap shape probe can assert the unwrap
 * feeds `parseModelTurn` unchanged.
 */
export function unwrapWorkersAiRest(json: unknown): unknown {
  if (json && typeof json === 'object' && 'success' in json) {
    const j = json as { result?: unknown; success?: boolean; errors?: unknown };
    if (!j.success) throw new Error(`Workers AI REST returned success=false: ${JSON.stringify(j.errors ?? [])}`);
    return j.result;
  }
  return json;
}

/** Whether a refusal with this status may pass on another try. */
const mayPass = (status: number): boolean => [408, 429, 499].includes(status) || status >= 500;

/**
 * Send one model call on any lane, and answer what `read` makes of the provider's response once it
 * is a good one. A failure that may pass is tried again, up to {@link ModelCaller.tries} times in
 * all, after what `Retry-After` says or else 5 s and then 15 s: Workers AI answers 429 when it is out
 * of capacity, and the Messages API 529. Workers AI answers 499, "Client Closed Request", when it gave
 * up inside itself on a call that we still had open, after a minute with no reply (2026-12-23). A try
 * that hears nothing within the caller's limit is such a failure too.
 *
 * A call that still failed is logged and thrown. The log holds the provider's whole body, beside
 * identifiers and nothing from the request's headers, because a nested `AiError` runs past any
 * bound an Error should carry (2026-10-12: two sweeps' build turns ended on a 400 whose cause
 * was cut at 300 characters, and nothing else recorded it).
 */
async function tryModel<T>(
  caller: ModelCaller, api: string, body: { messages?: unknown }, send: Send,
  read: (resp: Response, reading: StreamReading) => Promise<T>, path?: string,
): Promise<T> {
  const log = debug(`${caller.log}.model`);
  const last = (caller.tries ?? 3) - 1;
  for (let attempt = 0; ; attempt++) {
    const backOff = (retryAfter = NaN) => new Promise((r) => setTimeout(r,
      Number.isFinite(retryAfter) && retryAfter >= 0 ? Math.min(retryAfter, 30) * 1000 : [5_000, 15_000][attempt]!));
    caller.onTry?.();
    let heard = false;
    let answer: { read: T } | { refused: Response; text: string };
    try {
      answer = await untilSilent(caller.silentMs, async (hear, signal) => {
        const resp = await send(signal);
        if (!resp.ok) {
          // The body is read here, so one that stops partway is given up like any other silence.
          const triedAgain = mayPass(resp.status) && attempt < last;
          return { refused: resp, text: triedAgain ? '' : await resp.text().catch(() => '') };
        }
        return { read: await read(resp, { signal, onPiece: (piece) => { heard = true; hear(); caller.onPiece?.(piece); } }) };
      });
    } catch (error) {
      if (!(error instanceof ModelSilentError)) throw error;
      log.warn('the model went silent', { ...caller.about, attempts: attempt + 1, silentMs: caller.silentMs, partway: heard });
      if (heard || attempt >= last) throw error;
      await backOff();
      continue;
    }
    if ('read' in answer) return answer.read;
    const { refused: resp, text } = answer;
    if (mayPass(resp.status) && attempt < last) {
      await resp.body?.cancel().catch(() => { /* nothing to free */ });
      await backOff(Number(resp.headers.get('retry-after') ?? NaN));
      continue;
    }
    log.warn('model call refused', {
      ...caller.about,
      status: resp.status,
      ...(path ? { path } : {}),
      attempts: attempt + 1,
      requestBytes: JSON.stringify(body).length,
      messages: Array.isArray(body.messages) ? body.messages.length : undefined,
      body: text,
    });
    const detail = `${api} ${resp.status}: ${text.replace(/\s+/g, ' ').slice(0, 300)}`;
    throw mayPass(resp.status) ? new Error(detail) : new ModelRefusedError(detail);
  }
}

/**
 * One call to `STUDIO_ALT_MODEL` over the Messages API, at the effort the boot's
 * `STUDIO_ALT_MODEL_EFFORT` names. It always streams, so a long reply is held to no single
 * response's timeout, and `onDelta` hears the thinking summary and the text as they arrive. It
 * sends no temperature, which the model refuses, and asks the provider to cache the prefix, so a
 * round reads back what the round before it sent. The reply comes back in the chat-completions
 * shape `parseModelTurn` reads, its usage in the names the `reply` log reads.
 *
 * The call goes through AI Gateway's Messages endpoint with `WORKERS_AI_TOKEN`, and Cloudflare
 * bills it from the account's AI Gateway credits, so no Anthropic key is involved. That endpoint
 * routes through the account's gateway, `CF_AI_GATEWAY` when set and the `default` one
 * otherwise, and a gateway logs every call. `cf-aig-collect-log-payload: false` keeps the
 * prompt and the reply out of that log, as an unset `CF_AI_GATEWAY` keeps them off the Workers
 * AI lane ({@link overRest}). A 402 means the credits ran out. Measured 2026-12-17:
 * the body passes through unchanged, prompt caching and adaptive thinking included.
 *
 * **Never log the token or the request headers** (critical.md); a refusal logs its status and
 * the provider's body, beside identifiers.
 */
async function callMessagesModel(
  caller: ModelCaller, messages: SentMessage[], tools: ReadonlyArray<DeclaredTool>, params: ModelParams, effort: string,
  onDelta?: (text: string) => void,
): Promise<unknown> {
  const body = {
    model: STUDIO_ALT_MODEL,
    max_tokens: params.max_tokens,
    stream: true,
    thinking: { type: 'adaptive', display: 'summarized' },
    output_config: { effort },
    cache_control: { type: 'ephemeral' },
    ...toMessagesRequest(messages, tools),
  };
  const { path, send } = overRest(caller, 'v1/messages', body, { 'anthropic-version': '2023-06-01', 'cf-aig-collect-log-payload': 'false' });
  const out = await tryModel<AssembledCompletion>(caller, 'Messages API', body, send,
    async (resp, reading) => {
      if (!resp.body) throw new Error('Messages API answered with no body');
      return assembleStream(resp.body, onDelta, reduceMessagesEvent, reading);
    }, path);
  return { ...out, usage: chatUsageOf(out.usage as MessagesUsage | undefined) };
}
