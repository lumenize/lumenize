/**
 * A turn of Studio's real agent, as a scenario asks for one and reads it: the post, the reply that
 * answers it, and the calls on the turn's rounds.
 *
 * It asks for the thread each time it looks, and holds no subscription. The Galaxy takes a Client
 * subscribed to the thread for one of that person's Studio tabs, and would send `run_in_tab` to it.
 */
import { MESSAGES_NODE_ID, type StudioClient, type TurnCall, type TurnSummary } from '@lumenize/nebula/client';
import { writtenByAgent, postsOf, type _File } from '@lumenize/resources/client';
import type { StopReason } from '../../src/agent-turn';
import { summaryOf } from './replies';
import { checkedTurnCallsOf } from './turn-calls';
import { until } from './until';

/** A turn's own time limit is fourteen minutes, and its reply lands after it. */
const STUDIO_TURN_MS = 16 * 60_000;
/** How a turn ends when it said what it had to say. */
const FINISHED: ReadonlySet<string | undefined> = new Set<StopReason>(['complete', 'no-tool-calls']);
/** A turn takes minutes, and each look reads the whole thread of the Galaxy that is running it. */
const LOOK_MS = 2_000;

export interface StudioTurn {
  content: string;
  calls: TurnCall[];
  /** The path of each file it wrote, edited or kept. */
  wrote: string[];
  /** The calls of one tool that were answered, in order. */
  answered(tool: string): TurnCall[];
  summary?: TurnSummary;
}

/**
 * Post `text` in Studio's chat as `client`, and answer the agent's turn for it.
 *
 * A turn that stops with its work undone fails the run, so no limb passes on what it never did, and
 * the run then keeps the stack's log, where the model service's own refusal is.
 */
export async function studioTurn(client: StudioClient, text: string, files?: _File[]): Promise<StudioTurn> {
  const turn = await anyStudioTurn(client, text, files);
  if (!FINISHED.has(turn.summary?.stop)) throw new Error(`Studio's turn on ${JSON.stringify(text.slice(0, 60))} stopped with its work undone (${turn.summary?.stop}): ${turn.content.slice(0, 300)}`);
  return turn;
}

/** As {@link studioTurn}, for a scenario that reports how a turn ended and gates on nothing it did. */
export async function anyStudioTurn(client: StudioClient, text: string, files?: _File[]): Promise<StudioTurn> {
  const started = Date.now();
  console.error(`  to Studio: ${JSON.stringify(text)}${files ? ` with ${files.map(({ name }) => name).join(', ')}` : ''}`);
  const post = await client.postUserMessage(text, files);
  const [reply] = await until(
    async () => {
      await new Promise((resolve) => setTimeout(resolve, LOOK_MS));
      return (await client.resources.queryCurrent(postsOf(MESSAGES_NODE_ID))).snapshots
        .filter(({ meta, value }) => writtenByAgent(meta) && (value as { answers?: string[] }).answers?.includes(post));
    },
    (found) => found.length > 0, `Studio's answer to ${JSON.stringify(text.slice(0, 60))}`, STUDIO_TURN_MS);
  const { content = '' } = reply!.value as { content?: string };
  const summary = await summaryOf(client, { id: reply!.resourceId, meta: reply!.meta });
  const calls = await checkedTurnCallsOf(client, reply!.resourceId);
  console.error(`  Studio, after ${((Date.now() - started) / 1000).toFixed(0)} s (stop=${summary?.stop}, rounds=${summary?.rounds}): ${JSON.stringify(content.length > 1_800 ? `${content.slice(0, 900)} … ${content.slice(-900)}` : content)}`);
  console.error(`  its calls: ${JSON.stringify(calls.map(({ name, args, error }) => {
    const { path, tab, code } = (args ?? {}) as { path?: string; tab?: string; code?: string };
    return [name, path ?? tab, code?.replace(/\s+/g, ' ').slice(0, 160), error?.slice(0, 200)].filter((part) => part !== undefined).join(' ');
  }))}`);
  return { content, summary, calls, wrote: summary?.appliedPaths ?? [], answered: (tool) => calls.filter(({ name, error }) => name === tool && error === undefined) };
}
