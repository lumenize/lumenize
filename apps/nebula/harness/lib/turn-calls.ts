/**
 * A turn's calls, as a scenario reads them: from the rounds the turn's agent message names, read
 * once through the Client's own `resources.queryCurrent`, as Studio reads them for its marks. An app's
 * admin reads them through dominion, and a collaborator through the `read` at `chat` their invite
 * names, which covers the `rounds` node.
 */
import assert from 'node:assert/strict';
import type { OrgNodes, QueryDescriptor, QueryReadResult } from '@lumenize/resources';
import { roundsOf, turnCalls, type TurnCall } from '@lumenize/nebula/client';
import { CODEGEN_TOOLS } from '../../src/codegen-loop';
import { gitSubcommand } from '../../src/git-tool';

/** The tools whose calls run under the post's claims: each one a turn is offered but `mark_complete`,
 *  which ends the turn and calls nothing. */
export const LOOP_TOOLS: readonly string[] = CODEGEN_TOOLS.map((tool) => tool.function.name).filter((name) => name !== 'mark_complete');

/** The `git` calls among `calls` whose subcommand is `command`. */
export const gitCalls = (calls: TurnCall[], command: string): TurnCall[] =>
  calls.filter((c) => c.name === 'git' && gitSubcommand(gitArgs(c)) === command);

/** The arguments a `git` call was given, `[]` when the model wrote none. */
export const gitArgs = (call: TurnCall): string[] => (call.args as { args?: string[] } | undefined)?.args ?? [];

/** What a `git` call's command exited with, `undefined` when none ran. */
export const exitCode = (call: TurnCall): number | undefined => (call.result as { exitCode?: number } | undefined)?.exitCode;

export async function turnCallsOf(
  client: { resources: { queryCurrent(query: QueryDescriptor): Promise<QueryReadResult> } },
  messageId: string,
): Promise<TurnCall[]> {
  return turnCalls((await client.resources.queryCurrent(roundsOf(messageId))).snapshots);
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
