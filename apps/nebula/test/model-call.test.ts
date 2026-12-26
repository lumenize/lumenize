/**
 * The call to the model (`src/model-call.ts`), against an endpoint of its own. The real model can't
 * be made to hang, so no running system can show what happens when it does, and the limit on a
 * silent model is what most of this file is about. Nor can it be made to refuse a call with a body of
 * our choosing. The `/live` scenario `studio-codegen-rest` calls the real endpoint.
 *
 * The clock is the test's, so "just inside the limit" is exact and no case waits.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearDebugSink, setDebugSink, type DebugLogOutput } from '@lumenize/debug';
import { modelLanes, runModel, unwrapWorkersAiRest, workersAiRestHeaders, type ModelCaller } from '../src/model-call';
import type { ModelPiece } from '../src/model-stream';

const LIMIT_MS = 60_000;
/** What the module waits before its second and third try, when the service names no delay. */
const BACKOFF_MS = [5_000, 15_000] as const;

const sse = (payload: unknown) => new TextEncoder().encode(`data: ${JSON.stringify(payload)}\n\n`);
const delta = (d: Record<string, unknown>, finish: string | null = null) => sse({ choices: [{ index: 0, delta: d, finish_reason: finish }] });
const DONE = new TextEncoder().encode('data: [DONE]\n\n');

/** An endpoint whose every request is answered by `answer`. It keeps the signal each one carried. */
function endpoint(answer: (request: number) => Promise<Response>) {
  const signals: Array<AbortSignal | undefined> = [];
  const caller = (more: Partial<ModelCaller> = {}): ModelCaller => ({
    env: { CLOUDFLARE_ACCOUNT_ID: 'account-for-test', WORKERS_AI_TOKEN: 'token-for-test' } as unknown as Env,
    log: 'nebula.test', about: {},
    lanes: {
      lane: 'rest', headers: {},
      ai: { run: () => { throw new Error('this endpoint is the REST lane'); } },
      restFetch: (_url, init) => { signals.push(init.signal ?? undefined); return answer(signals.length); },
    },
    ...more,
  });
  return { signals, caller };
}

/** A reply whose stream sends each chunk `afterMs` after the one before, then ends or stays open. */
function replyOf(chunks: Array<{ afterMs: number; bytes: Uint8Array }>, then: 'end' | 'stall', onCancel?: () => void): Response {
  return new Response(new ReadableStream<Uint8Array>({
    cancel: onCancel,
    async start(controller) {
      for (const { afterMs, bytes } of chunks) {
        if (afterMs > 0) await new Promise((r) => setTimeout(r, afterMs));
        controller.enqueue(bytes);
      }
      if (then === 'end') controller.close();
    },
  }));
}

const never = () => new Promise<Response>(() => { /* a request the model never answers */ });
const call = (caller: ModelCaller) => {
  const outcome: { settled: boolean; value?: unknown; error?: Error } = { settled: false };
  runModel(caller, '@cf/test/model', { messages: [] })
    .then((value) => { outcome.value = value; }, (error: Error) => { outcome.error = error; })
    .finally(() => { outcome.settled = true; });
  return outcome;
};

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('a limit on how long the model may send nothing', () => {
  it('tries a request that never answers again, as a 408 is, and then rejects', async () => {
    const { signals, caller } = endpoint(never);
    let tries = 0;
    const outcome = call(caller({ silentMs: LIMIT_MS, onTry: () => { tries++; } }));
    expect(tries, 'the caller hears of the first try').toBe(1);

    await vi.advanceTimersByTimeAsync(LIMIT_MS - 1);
    expect(signals[0]?.aborted, 'the first request is still waited for inside the limit').toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(signals[0]?.aborted, 'the first request is given up on at the limit').toBe(true);

    await vi.advanceTimersByTimeAsync(BACKOFF_MS[0]);
    expect(tries, 'the caller hears of the second try').toBe(2);
    await vi.advanceTimersByTimeAsync(LIMIT_MS + BACKOFF_MS[1]);
    expect(tries, 'the caller hears of the third try').toBe(3);
    expect(outcome.settled, 'nothing is settled while a try is left').toBe(false);

    await vi.advanceTimersByTimeAsync(LIMIT_MS);
    expect(outcome.error?.name, 'the last silent try rejects').toBe('ModelSilentError');
    expect(signals.length, 'no fourth request').toBe(3);
  });

  it('rejects a stream that stalls after its first piece, and does not try again', async () => {
    const freed = vi.fn();
    const { signals, caller } = endpoint(async () => replyOf([{ afterMs: 0, bytes: delta({ content: 'Tacos on' }) }], 'stall', freed));
    const pieces: ModelPiece[] = [];
    const outcome = call(caller({ silentMs: LIMIT_MS, onPiece: (p) => pieces.push(p) }));

    await vi.advanceTimersByTimeAsync(LIMIT_MS - 1);
    expect(pieces, 'the first piece arrived').toEqual([{ kind: 'text', text: 'Tacos on' }]);
    expect(outcome.settled, 'the stream is still waited for inside the limit').toBe(false);
    await vi.advanceTimersByTimeAsync(1 + BACKOFF_MS[0] + BACKOFF_MS[1]);
    expect(outcome.error?.name, 'a stalled stream rejects').toBe('ModelSilentError');
    expect(freed, 'its connection is freed').toHaveBeenCalledOnce();
    expect(signals.length, 'a reply whose first part was shown is not asked for again').toBe(1);
  });

  it('counts only what the model sends, so a stream of keep-alives is as silent as none', async () => {
    // Off the limit itself, where a wait of 0 ms would begin and the test's clock would call it 1.
    const keepAlive = { afterMs: LIMIT_MS / 4 - 1_000, bytes: new TextEncoder().encode(': keep-alive\n\n') };
    const opening = { afterMs: 0, bytes: delta({ role: 'assistant', content: '' }) };
    const { signals, caller } = endpoint(async () => replyOf([opening, keepAlive, keepAlive, keepAlive, keepAlive, keepAlive], 'stall'));
    call(caller({ silentMs: LIMIT_MS }));
    await vi.advanceTimersByTimeAsync(LIMIT_MS + BACKOFF_MS[0]);
    expect(signals.length, 'a try that sent no piece of a reply is tried again').toBe(2);
  });

  it('lets a stream that keeps sending just inside the limit run for three times as long', async () => {
    const slow = LIMIT_MS - 1;
    const { caller } = endpoint(async () => replyOf([
      { afterMs: slow, bytes: delta({ reasoning_content: 'Sally shops on Fridays.' }) },
      { afterMs: slow, bytes: delta({ tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: 'query', arguments: '{"typeName":' } }] }) },
      { afterMs: slow, bytes: delta({ tool_calls: [{ index: 0, function: { arguments: '"Meal"}' } }] }) },
      { afterMs: slow, bytes: delta({}, 'tool_calls') },
      { afterMs: 0, bytes: DONE },
    ], 'end'));
    const outcome = call(caller({ silentMs: LIMIT_MS }));
    // The fourth chunk holds no piece, so the wait since the last one is still inside the limit.
    await vi.advanceTimersByTimeAsync(4 * slow);
    expect(outcome.error, 'a slow, steady stream is not stopped').toBeUndefined();
    expect(outcome.value, 'the reply arrives whole').toMatchObject({
      choices: [{ message: { reasoning_content: 'Sally shops on Fridays.', tool_calls: [{ function: { arguments: '{"typeName":"Meal"}' } }] } }],
    });
  });

  it('waits as long as its caller does when there is no limit', async () => {
    const hung = endpoint(never);
    const stalled = endpoint(async () => replyOf([{ afterMs: 0, bytes: delta({ content: 'Tacos on' }) }], 'stall'));
    const outcomes = [call(hung.caller()), call(stalled.caller({ onPiece: () => { /* so it streams */ } }))];
    await vi.advanceTimersByTimeAsync(20 * LIMIT_MS);
    expect(outcomes.map((o) => o.settled), 'neither call was stopped').toEqual([false, false]);
    expect([hung.signals.length, stalled.signals.length], 'neither was tried again').toEqual([1, 1]);
  });
});

describe('a call the service gave up on', () => {
  // 499 names a client that closed its call. We had not, so it says nothing about the request.
  it('is tried again', async () => {
    const { signals, caller } = endpoint(async (request) => request === 1
      ? new Response('{"errors":[{"message":"AiError: Client Closed Request","code":6001}]}', { status: 499 })
      : replyOf([{ afterMs: 0, bytes: delta({ content: 'Hi.' }, 'stop') }, { afterMs: 0, bytes: DONE }], 'end'));
    const outcome = call(caller({ silentMs: LIMIT_MS }));
    await vi.advanceTimersByTimeAsync(BACKOFF_MS[0]);
    expect(outcome.error?.message, 'the call is not refused').toBeUndefined();
    expect(outcome.value, 'the second try is answered').toMatchObject({ choices: [{ message: { content: 'Hi.' } }] });
    expect(signals.length).toBe(2);
  });

  // MUTATION: read the refusal's body once the limit no longer counts, and the call never ends.
  it('is given up like a silent one when the refusal itself stops partway', async () => {
    const { caller } = endpoint(async () => {
      const { body } = replyOf([{ afterMs: 0, bytes: new TextEncoder().encode('{"errors":') }], 'stall');
      return new Response(body, { status: 400 });
    });
    const outcome = call(caller({ silentMs: LIMIT_MS, tries: 1 }));
    await vi.advanceTimersByTimeAsync(LIMIT_MS);
    expect(outcome.error?.name).toBe('ModelSilentError');
  });

  it('is refused at once when the request itself is wrong', async () => {
    const { signals, caller } = endpoint(async () => new Response('too large', { status: 413 }));
    const outcome = call(caller({ silentMs: LIMIT_MS }));
    await vi.advanceTimersByTimeAsync(BACKOFF_MS[0] + BACKOFF_MS[1]);
    expect(outcome.error?.name).toBe('ModelRefusedError');
    expect(signals.length, 'nothing is sent again').toBe(1);
  });
});

describe('what the caller hears', () => {
  // MUTATION: read a reply although its call was given up on before it came.
  it('is no piece of a try that was given up, and answered later', async () => {
    const { caller } = endpoint(async (request) => {
      if (request === 1) await new Promise((r) => setTimeout(r, LIMIT_MS + BACKOFF_MS[0] + 10));
      return request === 1
        ? replyOf([{ afterMs: 0, bytes: delta({ content: 'Late.' }) }, { afterMs: 0, bytes: DONE }], 'end')
        : replyOf([{ afterMs: 0, bytes: delta({ content: 'Hi.' }, 'stop') }, { afterMs: 20, bytes: DONE }], 'end');
    });
    const pieces: string[] = [];
    const outcome = call(caller({ silentMs: LIMIT_MS, onPiece: ({ text }) => pieces.push(text) }));
    await vi.advanceTimersByTimeAsync(LIMIT_MS + BACKOFF_MS[0] + 100);
    expect(outcome.settled).toBe(true);
    expect(pieces).toEqual(['Hi.']);
  });

  it('hears of each try of a call the service refused for now', async () => {
    const { signals, caller } = endpoint(async (request) => request < 3
      ? new Response('busy', { status: 429 })
      : replyOf([{ afterMs: 0, bytes: delta({ content: 'Hi.' }, 'stop') }, { afterMs: 0, bytes: DONE }], 'end'));
    let tries = 0;
    const outcome = call(caller({ silentMs: LIMIT_MS, onTry: () => { tries++; } }));
    await vi.advanceTimersByTimeAsync(BACKOFF_MS[0] + BACKOFF_MS[1]);
    expect({ tries, requests: signals.length }).toEqual({ tries: 3, requests: 3 });
    expect(outcome.value).toMatchObject({ choices: [{ message: { content: 'Hi.' } }] });
  });
});

// A deployed Worker calls the model through the binding and a local stack over REST, so each promise is
// asked of both.
describe.each([['rest', 'Workers AI REST'], ['binding', 'Workers AI']] as const)('a call on the %s lane', (lane, api) => {
  const sent: Array<{ headers?: HeadersInit; options?: unknown }> = [];
  const lanes = (answers: Array<number | { status: number; body: string }>): ModelCaller['lanes'] => {
    const answer = async (): Promise<Response> => {
      const next = answers.shift() ?? 200;
      const { status, body } = typeof next === 'number' ? { status: next, body: 'refused' } : next;
      if (status !== 200) return new Response(body, { status, headers: { 'retry-after': '0' } });
      // The binding answers the bare value, and REST the value in an envelope.
      return Response.json(lane === 'rest' ? { success: true, result: { response: 'stub' } } : { response: 'stub' });
    };
    return {
      ...modelLanes({} as Env, 'u.g:main'), lane,
      ai: { run: async (_model, _body, options) => { sent.push({ options }); return answer(); } },
      restFetch: async (_url, { headers }) => { sent.push({ headers }); return answer(); },
    };
  };
  const answered = async (answers: Parameters<typeof lanes>[0], token = 'token-for-test') => {
    sent.length = 0;
    const env = { CLOUDFLARE_ACCOUNT_ID: 'account-for-test', WORKERS_AI_TOKEN: token } as unknown as Env;
    const ran = runModel({ env, log: 'nebula.test', about: { step: 1 }, lanes: lanes(answers) }, '@cf/test/model', { messages: [{ role: 'user', content: 'hi' }] })
      .then((reply) => ({ reply }), (error: Error) => ({ error }));
    await vi.runAllTimersAsync();
    return { calls: sent.length, ...await ran as { reply?: unknown; error?: Error } };
  };

  // MUTATION: never try again → one call, and its 429 is thrown.
  it('is made three times at most where a refusal may pass', async () => {
    expect(await answered([429, 200])).toEqual({ calls: 2, reply: { response: 'stub' } });
    const { calls, error } = await answered([429, 503, 408, 200]);
    expect([calls, error?.name, error?.message]).toEqual([3, 'Error', `${api} 408: refused`]);
  });

  // MUTATION: throw a plain Error for it → the person is told to try again, and the same request fails again.
  it('is made once where the request itself was refused', async () => {
    const { calls, error } = await answered([400, 200]);
    expect([calls, error?.name, error?.message]).toEqual([1, 'ModelRefusedError', `${api} 400: refused`]);
  });

  // Two sweeps' turns ended on a 400 whose cause was cut at 300 characters (2026-10-12). MUTATIONS: bound the
  // body that is logged; log the request's headers.
  it('that was refused is logged with the whole of what the service said, and never the token', async () => {
    const token = `token-${crypto.randomUUID()}`;
    const inner = JSON.stringify({ error: { message: `${'x'.repeat(400)} — the cause is at the end`, code: 'invalid' } });
    const body = JSON.stringify({ errors: [{ message: `AiError: AiError: ${inner}`, code: 3030 }], success: false, result: {}, messages: [] });
    const entries: DebugLogOutput[] = [];
    setDebugSink((entry) => entries.push(entry));
    let error: Error | undefined;
    try { ({ error } = await answered([{ status: 400, body }], token)); } finally { clearDebugSink(); }
    expect(error?.message, 'an Error can reach a person, so it is bounded').not.toContain('the cause is at the end');
    expect(entries.filter(({ namespace, level }) => namespace === 'nebula.test.model' && level === 'warn').map(({ data }) => data)).toEqual([{
      step: 1, status: 400, ...(lane === 'rest' ? { path: '/client/v4/accounts/account-for-test/ai/run/@cf/test/model' } : {}),
      attempts: 1, requestBytes: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }] }).length, messages: 1, body,
    }]);
    expect(JSON.stringify(entries)).not.toContain(token);
  });

  // MUTATIONS: leave the lane's headers out of the call; ask the binding for its parsed answer, which has no
  // status to tell a refusal from an outage.
  it('carries the header that sends it where the model last ran for this agent', async () => {
    await answered([200]);
    const [{ headers, options }] = sent as [typeof sent[number]];
    if (lane === 'rest') expect(new Headers(headers).get('x-session-affinity')).toBe('u.g:main');
    else expect(options).toEqual({ extraHeaders: { 'x-session-affinity': 'u.g:main' }, returnRawResponse: true });
  });
});

describe('a call over REST', () => {
  it('names the gateway where one is set', () => {
    expect(workersAiRestHeaders({ token: 't', gateway: 'g1', extra: { a: 'b' } })).toMatchObject({ Authorization: 'Bearer t', 'cf-aig-gateway-id': 'g1', a: 'b' });
    expect(workersAiRestHeaders({ token: 't', extra: {} })).not.toHaveProperty('cf-aig-gateway-id');
  });

  // MUTATION: answer `result` whatever `success` says → the turn reads a reply with nothing in it.
  it('is answered in an envelope, or bare by a gateway, and an envelope that says it failed throws', () => {
    const reply = { choices: [{ message: { content: 'Hi.' } }] };
    expect(unwrapWorkersAiRest({ result: reply, success: true, errors: [], messages: [] })).toBe(reply);
    expect(unwrapWorkersAiRest(reply)).toBe(reply);
    expect(() => unwrapWorkersAiRest({ result: null, success: false, errors: [{ message: 'boom' }] })).toThrow(/success=false.*boom/);
  });
});
