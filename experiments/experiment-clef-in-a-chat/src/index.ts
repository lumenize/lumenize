/**
 * Sends one body to Clef 2 through the deployed `AI` binding, and answers what it said and how long
 * the call took. The time is the wait on the call alone, since the Worker does no work of its own.
 */
const MODEL = '@cf/cloudflare/clef-2';

export default {
  async fetch(request: Request, env: { AI: { run(model: string, body: unknown): Promise<unknown> }; PROBE_KEY?: string }): Promise<Response> {
    if (!env.PROBE_KEY || request.headers.get('x-probe-key') !== env.PROBE_KEY) return new Response(null, { status: 404 });
    const body = await request.json() as object;
    const started = Date.now();
    try {
      const out = await env.AI.run(MODEL, { model: 'clef-2', ...body });
      return Response.json({ ok: true, ms: Date.now() - started, out });
    } catch (e) {
      return Response.json({ ok: false, ms: Date.now() - started, name: (e as Error)?.name, message: String((e as Error)?.message).slice(0, 600) });
    }
  },
};
