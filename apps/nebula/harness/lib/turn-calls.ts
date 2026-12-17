/**
 * A turn's calls, as a scenario reads them: from the rounds the turn's agent message names, read
 * once through the Client's own `resources.queryCurrent`, as Studio reads them for its marks. An app's
 * admin reads them through dominion, and a collaborator through the `read` at `chat` their invite
 * names, which covers the `rounds` node.
 */
import assert from 'node:assert/strict';
import type { OrgNodes, QueryDescriptor, QueryReadResult } from '@lumenize/resources';
import { roundsOf, turnCalls, type TurnCall } from '@lumenize/nebula/client';

export async function turnCallsOf(
  client: { resources: { queryCurrent(query: QueryDescriptor): Promise<QueryReadResult> } },
  messageId: string,
): Promise<TurnCall[]> {
  return expandRunCalls(turnCalls((await client.resources.queryCurrent(roundsOf(messageId))).snapshots));
}

/** EXPERIMENT (`experiments/freehand-studio`, arm B): the handle method each A tool stands for. */
const RUN_AS_TOOL: Record<string, string> = {
  readSource: 'read_file', writeSource: 'write_file', buildForTurn: 'build', runInTab: 'run_in_tab', invite: 'invite', grep: 'grep',
};

/**
 * EXPERIMENT (`experiments/freehand-studio`, arm B). A `run` call keeps the handle calls its script
 * made, in order, on its result. Each is listed after the `run` call under the name of the A tool
 * it stands for, marked `via: 'run'`, so a scenario's findings read an arm-B turn unchanged and the
 * `run` calls themselves stay countable. An arm-A turn has no `run` call and passes through as is.
 */
export function expandRunCalls(calls: TurnCall[]): TurnCall[] {
  return calls.flatMap((c) => {
    if (c.name !== 'run') return [c];
    const inner = (c.result as { calls?: Array<{ fn: string; args?: Record<string, unknown>; result?: unknown; error?: string }> } | undefined)?.calls ?? [];
    return [c, ...inner.map((h) => ({
      round: c.round, call: c.call, name: RUN_AS_TOOL[h.fn] ?? h.fn, args: h.args ?? {}, via: 'run',
      ...(h.result !== undefined ? { result: h.result } : {}),
      ...(h.error !== undefined ? { error: h.error } : {}),
      // Every handle call ran under the claims the `run` call's record names.
      ...(c.messageSnapshot !== undefined ? { messageSnapshot: c.messageSnapshot } : {}),
      ...(c.claims !== undefined ? { claims: c.claims } : {}),
    } as TurnCall))];
  });
}

/**
 * A turn's calls, read as {@link turnCallsOf} reads them, once its first build is checked for a
 * type error about a query's shape: `nodeId`, which every query names, or `setRenderWindow` and
 * `more`, which a query's handle no longer has. The guidance teaches that shape, so a first build
 * names none. Whether the turn wrote a node's id as a constant is logged as an observation, since
 * the model chooses. Given `tree`, `.dev`'s tree read after the turn, whether each such id is a node
 * there is logged too: a page querying a fixed id that no hook created reads under no node. Pass it
 * only where the turn can build: a hook runs only when a build lands.
 */
export async function checkedTurnCallsOf(
  client: { resources: { queryCurrent(query: QueryDescriptor): Promise<QueryReadResult> } },
  messageId: string,
  tree?: () => Promise<OrgNodes>,
): Promise<TurnCall[]> {
  const calls = await turnCallsOf(client, messageId);
  const first = calls.find((c) => c.name === 'build');
  const findings = (first?.result as { typeCheck?: { findings?: unknown[] } } | undefined)?.typeCheck?.findings ?? [];
  const shape = findings.map((f) => JSON.stringify(f)).filter((f) => /'(nodeId|setRenderWindow|more)'/.test(f));
  assert.deepEqual(shape, [], `the turn's first build named a query's shape: ${shape.join('; ').slice(0, 600)}`);
  // `JSON.stringify` escapes a double quote, so the quote may follow a backslash.
  const ids = [...new Set(calls.filter((c) => c.name === 'write_file' || c.name === 'edit_file')
    .flatMap((c) => [...JSON.stringify(c.args).matchAll(/\b[A-Z][A-Z0-9_]*_NODE_ID\s*=\s*\\?['"`]([^'"`\\]+)/g)])
    .map((m) => m[1]!))];
  console.error(`  [observation] the turn wrote a node's id as a constant: ${ids.length > 0}`);
  if (tree && ids.length > 0) {
    // An observation gates nothing, so a tree that cannot be read is logged as one, and the
    // scenario's own limbs decide the run.
    let nodes: OrgNodes;
    try {
      nodes = await tree();
    } catch (err) {
      console.error(`  [observation] .dev's tree could not be read: ${err instanceof Error ? `${err.name}: ${err.message}` : String(err)}`);
      return calls;
    }
    const absent = ids.filter((id) => !Object.hasOwn(nodes, id));
    console.error(`  [observation] each node id the turn wrote as a constant is in .dev's tree: ${absent.length === 0}`
      + (absent.length > 0 ? ` (absent: ${absent.join(', ')})` : ''));
  }
  return calls;
}
