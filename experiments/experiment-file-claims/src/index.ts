/**
 * C5: POST a PNG to `/ask` and the Worker sends it to Studio's default model as an OpenAI-style
 * `image_url` part, over the `env.AI` binding with `stream: true`, reassembled by
 * `assembleStream` from `apps/nebula/src/model-stream.ts` — the deployed Galaxy's transport.
 * It answers the model's reply text and the request's usage.
 */
import { assembleStream } from '../../../apps/nebula/src/model-stream';
import { STUDIO_MODEL, STUDIO_MODEL_OPTIONS } from '../../../apps/nebula/src/studio-model';

interface Env { AI: { run(model: string, body: unknown, options?: unknown): Promise<unknown> } }

function base64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (request.method !== 'POST' || url.pathname !== '/ask') return new Response('POST /ask', { status: 404 });
    const type = request.headers.get('content-type') ?? 'image/png';
    const bytes = new Uint8Array(await request.arrayBuffer());
    const messages = [{
      role: 'user',
      content: [
        { type: 'text', text: 'What word is drawn in this picture? Answer with the word only, or say NONE if there is no word.' },
        { type: 'image_url', image_url: { url: `data:${type};base64,${base64(bytes)}` } },
      ],
    }];
    const started = Date.now();
    const deltas: string[] = [];
    try {
      const out = await env.AI.run(STUDIO_MODEL, { ...STUDIO_MODEL_OPTIONS, messages, stream: true, max_tokens: 2000 });
      const reply = out instanceof ReadableStream ? await assembleStream(out, (d) => deltas.push(d)) : out;
      const r = reply as { choices?: Array<{ message?: { content?: string | null } }>; usage?: unknown };
      return Response.json({
        model: STUDIO_MODEL, ms: Date.now() - started, streamed: out instanceof ReadableStream,
        content: r.choices?.[0]?.message?.content ?? null, usage: r.usage ?? null, deltaCount: deltas.length,
      });
    } catch (e) {
      return Response.json({ error: String(e), ms: Date.now() - started }, { status: 500 });
    }
  },
};
