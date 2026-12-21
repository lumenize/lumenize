/**
 * One call to `claude-opus-5-5` over the Messages API, for the simulator and the judge.
 *
 * The brief names `ANTHROPIC_API_KEY` from `.dev.vars`. This cloud environment carries none, so the
 * call goes the way Studio's own Opus lane goes: AI Gateway's Messages endpoint with
 * `WORKERS_AI_TOKEN`, model `anthropic/claude-opus-5.5`, paid from the account's credits. The body is
 * the Messages API's own. `cf-aig-collect-log-payload: false` keeps the prompt out of the gateway's log.
 *
 * Every call appends its usage to `ledger.jsonl`, which `spend.mjs` prices. The token and the
 * headers are never logged.
 */
import { appendFileSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..', '..');
export const LEDGER = join(HERE, '..', 'ledger.jsonl');

function devVar(name: string): string {
  const line = readFileSync(join(ROOT, '.dev.vars'), 'utf8').split('\n').find((l) => l.startsWith(`${name}=`));
  if (!line) throw new Error(`.dev.vars has no ${name}`);
  return line.slice(name.length + 1).replace(/^"|"$/g, '');
}

export type Block = { type: 'text'; text: string } | { type: 'image'; source: { type: 'base64'; media_type: 'image/png'; data: string } };
export type Msg = { role: 'user' | 'assistant'; content: string | Block[] };
export type Usage = { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number };

export async function callOpus(opts: {
  purpose: string; run: string; system: string; messages: Msg[]; maxTokens: number; effort?: string;
}): Promise<{ text: string; usage: Usage }> {
  const url = `https://api.cloudflare.com/client/v4/accounts/${devVar('CLOUDFLARE_ACCOUNT_ID')}/ai/v1/messages`;
  const body = JSON.stringify({
    model: 'anthropic/claude-opus-5.5',
    max_tokens: opts.maxTokens,
    system: opts.system,
    messages: opts.messages,
    ...(opts.effort ? { thinking: { type: 'adaptive' }, output_config: { effort: opts.effort } } : {}),
  });
  let last = '';
  for (let attempt = 0; attempt < 5; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 5_000 * 2 ** attempt));
    let resp: Response;
    try {
      resp = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${devVar('WORKERS_AI_TOKEN')}`,
          'Content-Type': 'application/json',
          'anthropic-version': '2023-06-01',
          'cf-aig-collect-log-payload': 'false',
        },
        body,
      });
    } catch (e) {
      last = `fetch failed: ${(e as Error).message}`;
      continue;
    }
    const text = await resp.text();
    if (!resp.ok) {
      last = `status ${resp.status}: ${text.replace(/\s+/g, ' ').slice(0, 300)}`;
      if (resp.status === 429 || resp.status >= 500) continue;
      break;
    }
    const out = JSON.parse(text) as { content?: Array<{ type: string; text?: string }>; usage?: Usage; stop_reason?: string };
    const usage = out.usage ?? {};
    appendFileSync(LEDGER, JSON.stringify({ at: new Date().toISOString(), purpose: opts.purpose, run: opts.run, stop: out.stop_reason, ...usage }) + '\n');
    return { text: (out.content ?? []).filter((b) => b.type === 'text').map((b) => b.text ?? '').join('').trim(), usage };
  }
  throw new Error(`${opts.purpose}: the Messages call failed, ${last}`);
}
