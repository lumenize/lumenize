import { accuracy, cpu, type Params } from './core';

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const key = (env as Env & { KEY?: string }).KEY;
    if (!key || request.headers.get('x-key') !== key) return new Response('no', { status: 403 });
    const s = new URL(request.url).searchParams;
    const seq = Number(s.get('seq'));
    // Logged before any work: Workers Logs drops a line written after ~400 ms of CPU
    // (experiments/do-read-cache), and this line is how an invocation is matched to its call.
    console.log({ probe: 'sketch', seq });
    const p: Params = {
      dist: s.get('dist') ?? 'lognormal', arm: s.get('arm') ?? 'dd-map',
      n: Number(s.get('n') ?? 2_000_000), parts: Number(s.get('parts') ?? 2000),
      arr: (s.get('arr') ?? 'iid') as Params['arr'], k: Number(s.get('k') ?? 5),
    };
    const phase = s.get('phase') ?? 'accuracy';
    const result = phase === 'accuracy' ? accuracy(p) : cpu(p, phase);
    return Response.json({ seq, phase, ...p, result });
  },
};
