/**
 * What `env.AI.run` throws, deployed, for a request the model service refuses. Each case answers
 * the thrown value's name, constructor, message and own properties, so a caller can tell a refusal
 * from an outage. A picture is a one-pixel PNG padded after its end, which costs few tokens.
 */
const MODEL = '@cf/deepseek-ai/deepseek-v4.1-flash-1214';
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const ask = (content: unknown, over: object = {}) => ({ max_tokens: 1, reasoning_effort: 'low', messages: [{ role: 'user', content }], ...over });
/** A request whose one picture is padded with zero bytes until its base64 is `chars` long. */
const padded = (chars: number) => ask([
  { type: 'text', text: 'Say ok.' },
  { type: 'image_url', image_url: { url: `data:image/png;base64,${PNG.replace(/=+$/, '')}${'A'.repeat(Math.max(0, Math.floor((chars - PNG.length) / 4) * 4))}==` } },
]);

const CASES: Record<string, (n: number) => [string, unknown]> = {
  ok: () => [MODEL, ask('Say ok.')],
  size: (n) => [MODEL, padded(n)],
  'no-such-model': () => ['@cf/none/none', ask('Say ok.')],
  'bad-arguments': () => [MODEL, { max_tokens: 1, messages: [
    { role: 'user', content: 'Say ok.' },
    { role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'f', arguments: '{ not json' } }] },
    { role: 'tool', tool_call_id: 'c1', content: 'ok' },
  ] }],
  'too-many-tokens': (n) => [MODEL, ask('word '.repeat(n))],
};

export default {
  async fetch(request: Request, env: { AI: { run(model: string, body: unknown, options?: object): Promise<unknown> }; PROBE_KEY?: string }): Promise<Response> {
    if (!env.PROBE_KEY || request.headers.get('x-probe-key') !== env.PROBE_KEY) return new Response(null, { status: 404 });
    const url = new URL(request.url);
    const make = CASES[url.searchParams.get('case') ?? ''];
    if (!make) return new Response('no such case', { status: 400 });
    const [model, body] = make(Number(url.searchParams.get('n') ?? 0));
    const stream = url.searchParams.has('stream');
    const requestBytes = JSON.stringify(body).length;
    const started = Date.now();
    try {
      if (url.searchParams.has('raw')) {
        const resp = await env.AI.run(model, stream ? { ...(body as object), stream: true } : body, { returnRawResponse: true }) as Response;
        return Response.json({ requestBytes, status: resp.status, type: resp.headers.get('content-type'), retryAfter: resp.headers.get('retry-after'), body: (await resp.text()).slice(0, 500), ms: Date.now() - started });
      }
      const out = await env.AI.run(model, stream ? { ...(body as object), stream: true } : body);
      if (out instanceof ReadableStream) {
        const text = await new Response(out).text();
        return Response.json({ requestBytes, ok: true, stream: text.slice(0, 200), ms: Date.now() - started });
      }
      return Response.json({ requestBytes, ok: true, ms: Date.now() - started });
    } catch (e) {
      const error = e as Error;
      return Response.json({
        requestBytes, ok: false, ms: Date.now() - started, name: error?.name, constructor: error?.constructor?.name,
        message: String(error?.message).slice(0, 600), own: Object.getOwnPropertyNames(error ?? {}).filter((k) => k !== 'stack'),
      });
    }
  },
};
