/**
 * An app's turns, read back into local JSON for Claude Code to read: each agent `Message`, the
 * post it answers, and its `Round`s with the calls they hold. Every read is the Client's own
 * `resources.queryCurrent`, as Studio's page makes it, so a superuser reads any app's turns
 * through dominion on its host and no server code exists for this.
 *
 * The files stay on this machine, under the gitignored `harness/.turns/`: a turn holds what a
 * user-developer wrote and the source the model wrote for them.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { QueryDescriptor, QueryReadResult } from '@lumenize/resources';
import { DEFAULT_CHAT_ID, deriveKind, messagesOf, roundsOf, turnCalls, type TurnCall } from '@lumenize/nebula/client';

type Snapshot = QueryReadResult['snapshots'][number];
type Reader = { resources: { queryCurrent(query: QueryDescriptor): Promise<QueryReadResult> } };

/** One turn as stored: the agent's message, the post it answers when the thread still holds it, and its rounds. */
export interface StoredTurn {
  /** The app's scope, `acme.crm`. */
  galaxy: string;
  /** The agent `Message`. Its `value.codegen.stop` says how the turn ended. */
  message: Snapshot;
  post?: Snapshot;
  rounds: Snapshot[];
  /** The rounds' calls in order, each with its result or error, as Studio's thought panel reads them. */
  calls: TurnCall[];
}

/** `harness/.turns`, where {@link writeTurns} puts a Galaxy's turns. */
export const TURNS_DIR = resolve(dirname(dirname(fileURLToPath(import.meta.url))), '.turns');

/**
 * The turns of `galaxy`'s chat whose agent message was written at or after `since`, oldest first.
 * `client` is connected on the Galaxy's own host, on the platform's chat version.
 */
export async function readTurns(client: Reader, galaxy: string, opts: { since?: string } = {}): Promise<StoredTurn[]> {
  const thread = (await client.resources.queryCurrent(messagesOf(DEFAULT_CHAT_ID))).snapshots;
  const byId = new Map(thread.map((s) => [s.resourceId, s]));
  const agents = thread
    .filter((s) => deriveKind(s.meta.recordedClaims) === 'agent' && (opts.since === undefined || s.meta.validFrom >= opts.since))
    .sort((a, b) => (a.meta.validFrom < b.meta.validFrom ? -1 : a.meta.validFrom > b.meta.validFrom ? 1 : 0));
  const turns: StoredTurn[] = [];
  for (const message of agents) {
    const rounds = (await client.resources.queryCurrent(roundsOf(message.resourceId))).snapshots;
    const replyTo = (message.value as { replyTo?: string }).replyTo;
    const post = replyTo === undefined ? undefined : byId.get(replyTo);
    turns.push({ galaxy, message, ...(post ? { post } : {}), rounds, calls: turnCalls(rounds) });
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
  const codegen = (turn.message.value as { codegen?: { stop?: string } }).codegen;
  const asked = String((turn.post?.value as { content?: string } | undefined)?.content ?? '').replace(/\s+/g, ' ').slice(0, 60);
  return `${turn.message.meta.validFrom}  ${(codegen?.stop ?? '?').padEnd(18)} rounds=${turn.rounds.length} calls=${turn.calls.length}  ${asked}`;
}
