/** Writes what a person who builds an app tells its agent: a file, and the settings. In `test/lib`
 *  since scenarios and the baseline lane both use them. `studio` is a Client on the app's Galaxy. */
import { AGENT_SETTINGS_ID, type NebulaClient } from '@lumenize/resources/client';
import { AGENTS_FILES_NODE_ID } from '../../src/chat-constants';

/**
 * Write the file at `path` as Studio's agent does: look the path up, then change the resource there,
 * or create one. The next turn of the agent has it.
 */
export async function writeAgentsFile(studio: NebulaClient, path: string, text: string): Promise<void> {
  const value = { path, text };
  const { snapshots: [there] } = await studio.resources.queryCurrent({ typeName: '_AgentsFile', nodeId: AGENTS_FILES_NODE_ID, filter: { 'value.path': path } });
  await studio.resources.transaction(there
    ? { [there.resourceId]: { op: 'update', typeName: '_AgentsFile', ifUnchangedSince: there.meta.validFrom, value } }
    : { [crypto.randomUUID()]: { op: 'create', typeName: '_AgentsFile', nodeId: AGENTS_FILES_NODE_ID, value } });
}

/** Set the agent's settings to `value`, whole: a field left out is one the app no longer sets. */
export async function writeAgentSettings(studio: NebulaClient, value: { openingLine?: string; tags?: string[] }): Promise<void> {
  const { meta } = (await studio.resources.read('_AgentSettings', AGENT_SETTINGS_ID))!;
  await studio.resources.transaction({ [AGENT_SETTINGS_ID]: { op: 'update', typeName: '_AgentSettings', ifUnchangedSince: meta.validFrom, value } });
}
