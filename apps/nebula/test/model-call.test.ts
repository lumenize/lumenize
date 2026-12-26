/**
 * The call to the model (`src/model-call.ts`), against an endpoint of its own. The real model can't
 * be made to hang, so no running system can show what happens when it does, and the limit on a
 * silent model is what this file is about. The lanes' headers and their retries of a refused call
 * are covered where a Galaxy sends them (`test-apps/dev-studio/codegen-loop.test.ts`), and the
 * `/live` scenario `studio-codegen-rest` calls the real endpoint.
 *
 * The clock is the test's, so "just inside the limit" is exact and no case waits.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runModel, type ModelCaller } from '../src/model-call';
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
