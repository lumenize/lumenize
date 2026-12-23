/** Writes a file of what an app's agent is told. In `test/lib` since a scenario and the baseline
 *  lane both use it. */
import type { NebulaClient } from '@lumenize/resources/client';
import { AGENTS_FILES_NODE_ID } from '../../src/chat-constants';

/**
 * Write the file at `path` as Studio's agent does: look the path up, then change the resource there,
 * or create one. `studio` is a Client on the app's Galaxy. The next turn of the agent has it.
 */
export async function writeAgentsFile(studio: NebulaClient, path: string, text: string): Promise<void> {
  const value = { path, text };
  const { snapshots: [there] } = await studio.resources.queryCurrent({ typeName: '_AgentsFile', nodeId: AGENTS_FILES_NODE_ID, filter: { 'value.path': path } });
  await studio.resources.transaction(there
    ? { [there.resourceId]: { op: 'update', typeName: '_AgentsFile', ifUnchangedSince: there.meta.validFrom, value } }
    : { [crypto.randomUUID()]: { op: 'create', typeName: '_AgentsFile', nodeId: AGENTS_FILES_NODE_ID, value } });
}
