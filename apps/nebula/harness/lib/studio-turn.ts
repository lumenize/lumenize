/**
 * A turn of Studio's real agent, as a scenario asks for one and reads it: the post, the reply that
 * answers it, and the calls on the turn's rounds.
 *
 * It asks for the thread each time it looks, and holds no subscription. The Galaxy takes a Client
 * subscribed to the thread for one of that person's Studio tabs, and would send `run_in_tab` to it.
 */
import { messagesOf, DEFAULT_CHAT_ID, type StudioClient, type TurnCall } from '@lumenize/nebula/client';
import { writtenByAgent, type _File } from '@lumenize/resources/client';
import { checkedTurnCallsOf } from './turn-calls';
import { until } from './until';

/** The loop's own backstop is fourteen minutes, and the reply lands after it. */
const STUDIO_TURN_MS = 16 * 60_000;
/** A turn takes minutes, and each look reads the whole thread of the Galaxy that is running it. */
const LOOK_MS = 2_000;

export interface StudioTurn {
  content: string;
  calls: TurnCall[];
  /** The path of each file it wrote, edited or kept. */
  wrote: string[];
  /** The calls of one tool that were answered, in order. */
  answered(tool: string): TurnCall[];
}

/** Post `text` in Studio's chat as `client`, and answer the agent's turn for it. */
export async function studioTurn(client: StudioClient, text: string, files?: _File[]): Promise<StudioTurn> {
  const started = Date.now();
  console.error(`  to Studio: ${JSON.stringify(text)}${files ? ` with ${files.map(({ name }) => name).join(', ')}` : ''}`);
  const post = await client.postUserMessage(text, files);
  const [reply] = await until(
    async () => {
      await new Promise((resolve) => setTimeout(resolve, LOOK_MS));
      return (await client.resources.queryCurrent(messagesOf(DEFAULT_CHAT_ID))).snapshots
        .filter(({ meta, value }) => writtenByAgent(meta) && (value as { replyTo?: string }).replyTo === post);
    },
    (found) => found.length > 0, `Studio's answer to ${JSON.stringify(text.slice(0, 60))}`, STUDIO_TURN_MS);
  const { content = '', codegen } = reply!.value as { content?: string; codegen?: { appliedPaths: string[] } };
  const calls = await checkedTurnCallsOf(client, reply!.resourceId);
  console.error(`  Studio, after ${((Date.now() - started) / 1000).toFixed(0)} s: ${JSON.stringify(content.slice(0, 900))}`);
  console.error(`  its calls: ${JSON.stringify(calls.map(({ name, args, error }) => {
    const { path, tab, code } = (args ?? {}) as { path?: string; tab?: string; code?: string };
    return [name, path ?? tab, code?.replace(/\s+/g, ' ').slice(0, 160), error?.slice(0, 200)].filter((part) => part !== undefined).join(' ');
  }))}`);
  return { content, calls, wrote: codegen?.appliedPaths ?? [], answered: (tool) => calls.filter(({ name, error }) => name === tool && error === undefined) };
}

/**
 * Print whether the real model did what the guidance asks, and never fail on it: what it writes is
 * its own choice. A line ends the run with how many it did not.
 */
export function reported(scenario: string): { report(limb: string, did: boolean, seen: string): void; finish(): void } {
  const missed: string[] = [];
  let count = 0;
  return {
    report: (limb, did, seen) => {
      count++;
      if (!did) missed.push(limb);
      console.log(`  ${did ? '✓' : '⚠️ NOT'} (reported) — ${limb}: ${seen}`);
    },
    finish: () => { console.log(`[${scenario}] ${count - missed.length} of ${count} reported limbs held${missed.length ? `; not: ${missed.join(' · ')}` : ''}`); },
  };
}
