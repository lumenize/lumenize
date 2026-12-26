/**
 * An app's turns, read back into local JSON for Claude Code to read: each of the agent's posts, the
 * post it answers, its `TurnSummary`, and its `_ChatRound`s with the calls they hold. Every read is the Client's own
 * `resources.queryCurrent`, as Studio's page makes it, so a superuser reads any app's turns
 * through dominion on its host and no server code exists for this.
 *
 * The files stay on this machine, under the gitignored `harness/.turns/`: a turn holds what a
 * user-developer wrote and the source the model wrote for them.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { QueryReadResult } from '@lumenize/resources';
import { deriveKind, roundsOf, turnCalls, MESSAGES_NODE_ID, TURN_SUMMARIES, type TurnCall, type TurnSummary } from '@lumenize/nebula/client';
import { postsOf } from '@lumenize/resources/client';
import type { Reader } from './turn-calls';

type Snapshot = QueryReadResult['snapshots'][number];

/** One turn as stored: the agent's message, the post it answers when the thread still holds it, and its rounds. */
export interface StoredTurn {
  /** The app's scope, `acme.crm`. */
  galaxy: string;
  /** The agent's `_ChatMessage`. */
  message: Snapshot;
  post?: Snapshot;
  /** What the turn came to, its `stop` among it; absent for a post of the agent's that no turn wrote. */
  summary?: TurnSummary;
  rounds: Snapshot[];
  /** The rounds' calls in order, each with its result or error, as Studio's thought process reads them. */
  calls: TurnCall[];
}

/** `harness/.turns`, where {@link writeTurns} puts a Galaxy's turns. */
export const TURNS_DIR = resolve(dirname(dirname(fileURLToPath(import.meta.url))), '.turns');

/**
 * The turns of `galaxy`'s chat whose agent message was written at or after `since`, oldest first.
 * `client` is connected on the Galaxy's own host, on the platform's chat version.
 */
export async function readTurns(client: Reader, galaxy: string, opts: { since?: string } = {}): Promise<StoredTurn[]> {
  const thread = (await client.resources.queryCurrent(postsOf(MESSAGES_NODE_ID))).snapshots;
  const summaries = new Map((await client.resources.queryCurrent(TURN_SUMMARIES)).snapshots
    .map(({ value }) => value as TurnSummary).map((summary) => [summary.message, summary]));
  const byId = new Map(thread.map((s) => [s.resourceId, s]));
  const agents = thread
    .filter((s) => deriveKind(s.meta.recordedClaims) === 'agent' && (opts.since === undefined || s.meta.validFrom >= opts.since))
    .sort((a, b) => (a.meta.validFrom < b.meta.validFrom ? -1 : a.meta.validFrom > b.meta.validFrom ? 1 : 0));
  const turns: StoredTurn[] = [];
  for (const message of agents) {
    const rounds = (await client.resources.queryCurrent(roundsOf(message.resourceId))).snapshots;
    const tookUp = (message.value as { answers?: string[] }).answers?.[0];
    const post = tookUp === undefined ? undefined : byId.get(tookUp);
    const summary = summaries.get(message.resourceId);
    turns.push({ galaxy, message, ...(post ? { post } : {}), summary, rounds, calls: turnCalls(rounds) });
  }
  return turns;
}

/**
 * JSON keeps no Map, Set, Error or bigint, and a call's result can hold any of them, so each is
 * written as a tagged object a reader can tell from a plain one.
 */
function readable(_key: string, value: unknown): unknown {
  if (value instanceof Map) return { $map: [...value.entries()] };
  if (value instanceof Set) return { $set: [...value.values()] };
  if (value instanceof Error) return { $error: { name: value.name, message: value.message, stack: value.stack } };
  if (typeof value === 'bigint') return { $bigint: value.toString() };
  return value;
}

/** Write each turn to `<dir>/<galaxy>/<validFrom>-<messageId>.json`, and return the paths written. */
export function writeTurns(turns: readonly StoredTurn[], dir: string = TURNS_DIR): string[] {
  return turns.map((turn) => {
    const folder = resolve(dir, turn.galaxy);
    mkdirSync(folder, { recursive: true });
    const path = resolve(folder, `${turn.message.meta.validFrom.replace(/[:.]/g, '-')}-${turn.message.resourceId}.json`);
    writeFileSync(path, JSON.stringify(turn, readable, 2));
    return path;
  });
}

/** One line per turn: when it ended, how, how many rounds and calls, and the first words of its post. */
export function turnLine(turn: StoredTurn): string {
  const asked = String((turn.post?.value as { content?: string } | undefined)?.content ?? '').replace(/\s+/g, ' ').slice(0, 60);
  return `${turn.message.meta.validFrom}  ${(turn.summary?.stop ?? '?').padEnd(18)} rounds=${turn.rounds.length} calls=${turn.calls.length}  ${asked}`;
}
